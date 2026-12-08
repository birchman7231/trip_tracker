<?php
// Notification subscriptions.
//   GET            → { publicKey, subscribers: [names], cronLast }
//   POST   { endpoint, keys: { p256dh, auth }, name }   save / update this phone
//   POST ?test  { endpoint }                             send a test to this phone, return the push service's reply
//   DELETE { endpoint }                                  forget this phone
declare(strict_types=1);
require __DIR__ . '/common.php';
require __DIR__ . '/push.lib.php';

json_headers();
same_origin_only();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $vapid = vapid_keys($why);
    if (!$vapid) fail(500, "notifications unavailable: $why");
    $pdo = open_db();
    push_table($pdo);
    $names = $pdo->query('SELECT DISTINCT name FROM push_subs ORDER BY name')->fetchAll(PDO::FETCH_COLUMN);
    // Last run of the scheduled-notification task (api/cron.php), for the Abi status card.
    $cron = null;
    try {
        $cron = $pdo->query("SELECT v FROM push_meta WHERE k = 'cron_last'")->fetchColumn() ?: null;
    } catch (PDOException $e) {
        // table not there until the task has run once
    }
    out(200, ['publicKey' => b64u($vapid[1]), 'subscribers' => $names, 'cronLast' => $cron]);
}

if ($method === 'POST' && isset($_GET['test'])) {
    $in = json_body();
    $pdo = open_db();
    push_table($pdo);
    $q = $pdo->prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE endpoint = ?');
    $q->execute([(string) ($in['endpoint'] ?? '')]);
    $sub = $q->fetch();
    if (!$sub) fail(404, 'this phone is not registered on the server');
    $results = push_send([$sub], ['title' => 'Proov', 'body' => 'Teavitused töötavad.', 'url' => '/teha/', 'tag' => 'test']);
    push_forget_gone($pdo, $results);
    [$code, $reply] = $results[$sub['endpoint']];
    out(200, ['status' => $code, 'reply' => $reply, 'service' => parse_url($sub['endpoint'], PHP_URL_HOST)]);
}

if ($method === 'POST') {
    $in = json_body();
    $endpoint = $in['endpoint'] ?? null;
    $p256dh = b64u_decode($in['keys']['p256dh'] ?? null);
    $auth = b64u_decode($in['keys']['auth'] ?? null);
    $name = clean_text($in['name'] ?? null, 40);
    $errors = [];
    if (!push_endpoint_ok($endpoint)) $errors[] = 'endpoint (' . (is_string($endpoint) ? (string) parse_url($endpoint, PHP_URL_HOST) : gettype($endpoint)) . ')';
    if ($p256dh === null || strlen($p256dh) !== 65 || $p256dh[0] !== "\x04") $errors[] = 'p256dh (' . strlen((string) $p256dh) . ' B)';
    if ($auth === null || strlen($auth) !== 16) $errors[] = 'auth (' . strlen((string) $auth) . ' B)';
    if ($name === null) $errors[] = 'name (' . (is_string($in['name'] ?? null) ? strlen($in['name']) . ' B' : 'puudub') . ')';
    if ($errors) fail(422, 'invalid: ' . implode(', ', $errors));

    $pdo = open_db();
    push_table($pdo);
    $pdo->prepare('INSERT INTO push_subs (endpoint, p256dh, auth, name, created_at) VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, name = excluded.name')
        ->execute([$endpoint, b64u($p256dh), b64u($auth), $name, gmdate('Y-m-d\TH:i:s\Z')]);
    out(200, ['ok' => true]);
}

if ($method === 'DELETE') {
    $in = json_body();
    $endpoint = $in['endpoint'] ?? null;
    if (!is_string($endpoint)) fail(422, 'invalid: endpoint');
    $pdo = open_db();
    push_table($pdo);
    $pdo->prepare('DELETE FROM push_subs WHERE endpoint = ?')->execute([$endpoint]);
    out(200, ['ok' => true]);
}

header('Allow: GET, POST, DELETE');
fail(405, 'method not allowed');
