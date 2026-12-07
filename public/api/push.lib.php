<?php
// Web Push without libraries: VAPID signing (RFC 8292) and payload encryption
// (RFC 8291, aes128gcm) with PHP's own openssl. The push service (Apple, Google…)
// only carries the encrypted message; only the phone can read it.
// The key pair is created on first use in private/vapid.pem.
declare(strict_types=1);

/**
 * Is this a push service address we may POST to? Any public https host name: browsers
 * use many (Apple, Google, Mozilla, Microsoft, Samsung, Huawei…). Refused: IP addresses,
 * localhost and internal names, other ports — the server must never be made to call
 * something on its own network.
 */
function push_endpoint_ok($endpoint): bool
{
    if (!is_string($endpoint) || strlen($endpoint) > 1000) return false;
    $p = parse_url($endpoint);
    if (($p['scheme'] ?? '') !== 'https' || isset($p['user']) || (isset($p['port']) && $p['port'] !== 443)) return false;
    $host = strtolower($p['host'] ?? '');
    if (filter_var(trim($host, '[]'), FILTER_VALIDATE_IP)) return false;
    if (!preg_match('/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/', $host)) return false;
    return !preg_match('/(?:^|\.)(?:localhost|local|internal|lan|home|intranet|corp)$/', $host);
}
const PUSH_TTL = 2 * 86400; // a phone without signal still gets it within two days

function b64u(string $s): string
{
    return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
}

function b64u_decode($s): ?string
{
    if (!is_string($s) || !preg_match('/^[A-Za-z0-9_-]*={0,2}$/', $s)) return null;
    $r = base64_decode(strtr(rtrim($s, '='), '-_', '+/'), true);
    return $r === false ? null : $r;
}

function push_table(PDO $pdo): void
{
    $pdo->exec('CREATE TABLE IF NOT EXISTS push_subs (
        endpoint TEXT PRIMARY KEY,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
    )');
}

function ec_new_key()
{
    return openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
}

/** Uncompressed P-256 point: 0x04 || X || Y (65 bytes). */
function ec_raw_public($key): string
{
    $d = openssl_pkey_get_details($key)['ec'];
    return "\x04" . str_pad($d['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['y'], 32, "\0", STR_PAD_LEFT);
}

function ec_public_from_raw(string $raw)
{
    $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $raw;
    return openssl_pkey_get_public("-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n");
}

/** [private key, raw public key], or null with the reason in $why. */
function vapid_keys(?string &$why = null): ?array
{
    if (!function_exists('openssl_pkey_derive')) {
        $why = 'PHP openssl extension missing';
        return null;
    }
    $file = dirname(__DIR__, 2) . '/private/vapid.pem';
    if (!is_file($file)) {
        $k = ec_new_key();
        if (!$k || !openssl_pkey_export($k, $pem)) {
            $why = 'cannot create key: ' . openssl_error_string();
            return null;
        }
        if (@file_put_contents($file, $pem, LOCK_EX) === false) {
            $why = 'cannot write private/vapid.pem';
            return null;
        }
        @chmod($file, 0600);
    }
    $key = openssl_pkey_get_private((string) file_get_contents($file));
    if (!$key) {
        $why = 'private/vapid.pem is unreadable';
        return null;
    }
    return [$key, ec_raw_public($key)];
}

/** openssl gives ECDSA signatures as DER; JWT wants raw r || s. */
function der_to_raw_signature(string $der): string
{
    $pos = 2;
    $out = '';
    for ($i = 0; $i < 2; $i++) {
        $len = ord($der[$pos + 1]);
        $int = ltrim(substr($der, $pos + 2, $len), "\0");
        $out .= str_pad($int, 32, "\0", STR_PAD_LEFT);
        $pos += 2 + $len;
    }
    return $out;
}

function vapid_authorization(string $endpoint, array $vapid): string
{
    $p = parse_url($endpoint);
    $aud = $p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
    $claims = ['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => 'https://' . ($_SERVER['HTTP_HOST'] ?? 'localhost')];
    $jwt = b64u('{"typ":"JWT","alg":"ES256"}') . '.' . b64u(json_encode($claims, JSON_UNESCAPED_SLASHES));
    openssl_sign($jwt, $der, $vapid[0], OPENSSL_ALGO_SHA256);
    return 'vapid t=' . $jwt . '.' . b64u(der_to_raw_signature($der)) . ', k=' . b64u($vapid[1]);
}

/** RFC 8291 aes128gcm body for one subscription. */
function push_encrypt(string $plain, string $uaPublic, string $authSecret): ?string
{
    $eph = ec_new_key();
    $peer = ec_public_from_raw($uaPublic);
    if (!$eph || !$peer) return null;
    $asPublic = ec_raw_public($eph);
    $ecdh = openssl_pkey_derive($peer, $eph, 32);
    if ($ecdh === false) return null;
    $ikm = hash_hkdf('sha256', $ecdh, 32, "WebPush: info\0" . $uaPublic . $asPublic, $authSecret);
    $salt = random_bytes(16);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);
    $ct = openssl_encrypt($plain . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
    if ($ct === false) return null;
    return $salt . pack('N', 4096) . chr(65) . $asPublic . $ct . $tag;
}

/**
 * Send $payload to every subscription row (endpoint, p256dh, auth), in parallel.
 * Returns [endpoint => [status, reply]]; status 0 = no answer (reply says why).
 */
function push_send(array $subs, array $payload): array
{
    $vapid = vapid_keys($why);
    if (!$vapid) {
        error_log("push: $why");
        return array_fill_keys(array_column($subs, 'endpoint'), [0, "server: $why"]);
    }
    $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $requests = [];
    foreach ($subs as $s) {
        $body = push_encrypt($json, (string) b64u_decode($s['p256dh']), (string) b64u_decode($s['auth']));
        if ($body === null) continue;
        $requests[$s['endpoint']] = [$body, [
            'Authorization: ' . vapid_authorization($s['endpoint'], $vapid),
            'Content-Encoding: aes128gcm',
            'Content-Type: application/octet-stream',
            'TTL: ' . PUSH_TTL,
            'Urgency: normal',
        ]];
    }
    $status = [];
    $reply = [];
    if (function_exists('curl_multi_init')) {
        $mh = curl_multi_init();
        $handles = [];
        foreach ($requests as $url => [$body, $headers]) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers,
                CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_TIMEOUT => 8,
            ]);
            curl_multi_add_handle($mh, $ch);
            $handles[$url] = $ch;
        }
        do {
            curl_multi_exec($mh, $running);
            if ($running) curl_multi_select($mh, 1.0);
        } while ($running);
        foreach ($handles as $url => $ch) {
            $status[$url] = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $reply[$url] = substr(trim((string) curl_multi_getcontent($ch)), 0, 300) ?: curl_error($ch);
            if ($status[$url] >= 400 || $status[$url] === 0) error_log("push: $status[$url] from " . parse_url($url, PHP_URL_HOST) . ': ' . $reply[$url]);
            curl_multi_remove_handle($mh, $ch);
        }
        curl_multi_close($mh);
    } else {
        foreach ($requests as $url => [$body, $headers]) {
            $ctx = stream_context_create(['http' => [
                'method' => 'POST', 'header' => implode("\r\n", $headers), 'content' => $body, 'timeout' => 8, 'ignore_errors' => true,
            ]]);
            $http_response_header = [];
            $body = @file_get_contents($url, false, $ctx);
            $status[$url] = preg_match('#^HTTP/\S+ (\d{3})#', $http_response_header[0] ?? '', $m) ? (int) $m[1] : 0;
            $reply[$url] = substr(trim((string) $body), 0, 300) ?: (error_get_last()['message'] ?? '');
        }
    }
    foreach ($subs as $s) {
        $status[$s['endpoint']] ??= 0;
        $reply[$s['endpoint']] ??= 'server: could not encrypt for this phone';
    }
    $out = [];
    foreach ($status as $url => $code) $out[$url] = [$code, $reply[$url] ?? ''];
    return $out;
}

function push_forget_gone(PDO $pdo, array $results): void
{
    $del = $pdo->prepare('DELETE FROM push_subs WHERE endpoint = ?');
    foreach ($results as $endpoint => [$code]) {
        if ($code === 404 || $code === 410) $del->execute([$endpoint]);
    }
}

/** Title, plus the start of the description (push messages must stay small). */
function push_body(string $text, string $note): string
{
    if ($note === '') return $text;
    $flat = preg_replace('/\s+/u', ' ', $note);
    $short = function_exists('mb_substr') ? mb_substr($flat, 0, 140, 'UTF-8') : substr($flat, 0, 140);
    return $text . "\n" . $short . (strlen($short) < strlen($flat) ? '…' : '');
}

/** Tell everyone except the author that a to-do was added. Never throws. */
function push_new_todo(PDO $pdo, string $by, string $text, string $id, string $note = ''): void
{
    try {
        push_table($pdo);
        $q = $pdo->prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE name <> ?');
        $q->execute([$by]);
        $subs = $q->fetchAll();
        if (!$subs) return;
        push_forget_gone($pdo, push_send($subs, ['title' => "$by lisas", 'body' => push_body($text, $note), 'url' => '/teha/', 'tag' => "todo-$id"]));
    } catch (Throwable $e) {
        error_log('push: ' . $e->getMessage());
    }
}
