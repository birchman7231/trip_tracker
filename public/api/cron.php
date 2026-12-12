<?php
// Scheduled notifications (morning briefings, departure reminders).
// Run by a Plesk Scheduled Task every 5 minutes, from the command line only:
//   php api/cron.php            send whatever is due
//   php api/cron.php --list     show the plan and what has been sent
//   php api/cron.php --dry --now="2026-12-19 07:00 +07:00"   pretend it is that time, send nothing
// The plan is api/schedule.json, built from trip.json on every deploy. It also carries the
// newest entry of updates.json, sent once as an "Uuendus" notification after the deploy.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__ . '/common.php';
require __DIR__ . '/push.lib.php';

/** Anything due longer ago than this is skipped (task was off, server was down). */
const LATE_LIMIT = 30 * 60;

$opt = getopt('', ['dry', 'list', 'now:']);
$dry = isset($opt['dry']);
$now = isset($opt['now']) ? strtotime((string) $opt['now']) : time();
if ($now === false) {
    fwrite(STDERR, "cannot read --now\n");
    exit(2);
}

$plan = json_decode((string) @file_get_contents(__DIR__ . '/schedule.json'), true);
if (!is_array($plan) || !is_array($plan['items'] ?? null)) {
    fwrite(STDERR, "api/schedule.json missing or unreadable\n");
    exit(1);
}
// The push signature names the site; there is no HTTP_HOST on the command line.
$_SERVER['HTTP_HOST'] = parse_url((string) ($plan['site'] ?? ''), PHP_URL_HOST) ?: 'localhost';

$pdo = open_db();
push_table($pdo);
$pdo->exec('CREATE TABLE IF NOT EXISTS push_sent (id TEXT PRIMARY KEY, sent_at TEXT NOT NULL, delivered INTEGER NOT NULL)');
$pdo->exec('CREATE TABLE IF NOT EXISTS push_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
$sent = $pdo->query('SELECT id, sent_at FROM push_sent')->fetchAll(PDO::FETCH_KEY_PAIR);

if (isset($opt['list'])) {
    foreach ($plan['items'] as $it) {
        $at = strtotime($it['at']);
        $mark = isset($sent[$it['id']]) ? 'sent ' . $sent[$it['id']] : ($at < $now - LATE_LIMIT ? 'missed' : ($at <= $now ? 'due' : ''));
        printf("%s  %-28s %-12s %s\n", gmdate('Y-m-d H:i', $at) . 'Z', $it['id'], $mark, $it['title']);
    }
    if (is_array($plan['update'] ?? null)) {
        $uid = 'update-' . $plan['update']['id'];
        printf("update  %-28s %s\n", $uid, isset($sent[$uid]) ? 'sent ' . $sent[$uid] : 'not sent yet');
    }
    exit(0);
}

if (!$dry) {
    $pdo->prepare('INSERT INTO push_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
        ->execute(['cron_last', gmdate('c', $now)]);
}

$due = [];
foreach ($plan['items'] as $it) {
    $at = strtotime((string) $it['at']);
    if ($at === false || $at > $now || $at < $now - LATE_LIMIT || isset($sent[$it['id']])) continue;
    $due[] = $it + ['payload' => ['title' => $it['title'], 'body' => $it['body'], 'url' => $it['url'], 'tag' => $it['id']]];
}
// Release note: sent once, whenever the deploy that carries it is first seen. Tapping it only
// closes it ('open' => false); an older service worker that ignores the flag opens the start page.
$up = $plan['update'] ?? null;
if (is_array($up) && is_string($up['id'] ?? null) && is_string($up['text'] ?? null) && !isset($sent['update-' . $up['id']])) {
    $due[] = ['id' => 'update-' . $up['id'], 'title' => 'Uuendus', 'body' => $up['text'],
        'payload' => ['title' => 'Uuendus', 'body' => $up['text'], 'url' => '/', 'open' => false, 'tag' => 'update']];
}

$claim = $pdo->prepare('INSERT OR IGNORE INTO push_sent (id, sent_at, delivered) VALUES (?, ?, 0)');
$done = $pdo->prepare('UPDATE push_sent SET delivered = ? WHERE id = ?');
foreach ($due as $it) {
    $payload = $it['payload'];
    if ($dry) {
        echo "would send {$it['id']}: {$it['title']} / " . str_replace("\n", ' / ', $it['body']) . "\n";
        continue;
    }
    // Claim first, so two overlapping runs never send the same message twice.
    $claim->execute([$it['id'], gmdate('c', $now)]);
    if ($claim->rowCount() === 0) continue;
    $subs = $pdo->query('SELECT endpoint, p256dh, auth FROM push_subs')->fetchAll();
    $results = $subs ? push_send($subs, $payload) : [];
    push_forget_gone($pdo, $results);
    $ok = count(array_filter($results, fn ($r) => $r[0] >= 200 && $r[0] < 300));
    $done->execute([$ok, $it['id']]);
    echo "sent {$it['id']} to $ok/" . count($subs) . "\n";
}
