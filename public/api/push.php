<?php
// Notification subscriptions.
//   GET            → { publicKey } for pushManager.subscribe()
//   POST   { endpoint, keys: { p256dh, auth }, name }   save / update this phone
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
    out(200, ['publicKey' => b64u($vapid[1])]);
}

if ($method === 'POST') {
    $in = json_body();
    $endpoint = $in['endpoint'] ?? null;
    $p256dh = b64u_decode($in['keys']['p256dh'] ?? null);
    $auth = b64u_decode($in['keys']['auth'] ?? null);
    $name = clean_text($in['name'] ?? null, 40);
    $errors = [];
    if (!is_string($endpoint) || strlen($endpoint) > 1000 || parse_url($endpoint, PHP_URL_SCHEME) !== 'https'
        || !preg_match(PUSH_HOSTS, (string) parse_url($endpoint, PHP_URL_HOST))) $errors[] = 'endpoint';
    if ($p256dh === null || strlen($p256dh) !== 65 || $p256dh[0] !== "\x04") $errors[] = 'p256dh';
    if ($auth === null || strlen($auth) !== 16) $errors[] = 'auth';
    if ($name === null) $errors[] = 'name';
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
