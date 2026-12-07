<?php
// Shared to-do list — GET list · POST create · PATCH done/undone · DELETE ?id=.
// Anyone logged in may add, tick and delete (it's one family list). Same database
// file as the wishlist. Login is checked in front of the site (server/*-gate.*).
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const MAX_TEXT = 200;
const MAX_NAME = 40;
const MAX_BODY = 2048;
const MAX_TODOS = 500;

function out(int $status, $data): void
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(int $status, string $error): void
{
    out($status, ['error' => $error]);
}

// ---------- same-origin only ----------
$host = $_SERVER['HTTP_HOST'] ?? '';
$origin = $_SERVER['HTTP_ORIGIN'] ?? null;
if ($origin !== null && parse_url($origin, PHP_URL_HOST) !== parse_url('//' . $host, PHP_URL_HOST)) {
    fail(403, 'cross-origin');
}
$site = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? null;
if ($site !== null && !in_array($site, ['same-origin', 'none'], true)) {
    fail(403, 'cross-site');
}

function db(): PDO
{
    $config = require __DIR__ . '/pins.config.php';
    if (!extension_loaded('pdo_sqlite')) {
        fail(500, 'pdo_sqlite is not enabled (see DEPLOY.md)');
    }
    try {
        $pdo = new PDO('sqlite:' . $config['db'], null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    } catch (PDOException $e) {
        error_log('todos.php: cannot open database: ' . $e->getMessage());
        fail(500, 'database unavailable');
    }
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA busy_timeout = 3000');
    $pdo->exec('CREATE TABLE IF NOT EXISTS todos (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        added_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        done_by TEXT,
        done_at TEXT
    )');
    return $pdo;
}

function row(array $r): array
{
    return [
        'id' => $r['id'],
        'text' => $r['text'],
        'addedBy' => $r['added_by'],
        'createdAt' => $r['created_at'],
        'done' => $r['done_at'] !== null,
        'doneBy' => $r['done_by'],
        'doneAt' => $r['done_at'],
    ];
}

/** Trimmed UTF-8 text without control characters, or null if invalid/empty/too long. */
function text($v, int $max): ?string
{
    if (!is_string($v) || !preg_match('//u', $v)) {
        return null;
    }
    $v = trim(preg_replace('/[\x{0000}-\x{001F}\x{007F}]/u', ' ', $v));
    $len = function_exists('mb_strlen') ? mb_strlen($v, 'UTF-8') : preg_match_all('/./us', $v);
    return $len === 0 || $len > $max ? null : $v;
}

function isId($v): bool
{
    return is_string($v) && preg_match('/^[A-Za-z0-9-]{8,64}$/', $v) === 1;
}

function jsonBody(): array
{
    // JSON only: plain HTML forms can't send this, which blocks simple cross-site posts.
    if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
        fail(415, 'expected application/json');
    }
    $raw = file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if ($raw === false || strlen($raw) > MAX_BODY) {
        fail(413, 'body too large');
    }
    $in = json_decode($raw, true);
    if (!is_array($in)) {
        fail(400, 'invalid JSON');
    }
    return $in;
}

function find(PDO $pdo, string $id): ?array
{
    $q = $pdo->prepare('SELECT * FROM todos WHERE id = ?');
    $q->execute([$id]);
    return $q->fetch() ?: null;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $rows = db()->query('SELECT * FROM todos ORDER BY created_at')->fetchAll();
    out(200, ['todos' => array_map('row', $rows)]);
}

if ($method === 'POST') {
    $in = jsonBody();
    $id = $in['id'] ?? null;
    $txt = text($in['text'] ?? null, MAX_TEXT);
    $by = text($in['addedBy'] ?? null, MAX_NAME);
    if (!isId($id) || $txt === null || $by === null) {
        fail(422, 'invalid: id, text, addedBy');
    }
    $pdo = db();
    // Queued offline items may be sent twice; the client-made id makes that harmless.
    if ($r = find($pdo, $id)) {
        out(200, ['todo' => row($r)]);
    }
    if ((int)$pdo->query('SELECT COUNT(*) FROM todos')->fetchColumn() >= MAX_TODOS) {
        fail(507, 'list is full');
    }
    $now = gmdate('Y-m-d\TH:i:s\Z');
    $pdo->prepare('INSERT INTO todos (id, text, added_by, created_at) VALUES (?, ?, ?, ?)')->execute([$id, $txt, $by, $now]);
    out(201, ['todo' => row(find($pdo, $id))]);
}

if ($method === 'PATCH') {
    $in = jsonBody();
    $id = $in['id'] ?? null;
    $done = $in['done'] ?? null;
    $by = text($in['by'] ?? null, MAX_NAME);
    if (!isId($id) || !is_bool($done) || ($done && $by === null)) {
        fail(422, 'invalid: id, done, by');
    }
    $pdo = db();
    if (!find($pdo, $id)) {
        fail(404, 'not found');
    }
    $pdo->prepare('UPDATE todos SET done_by = ?, done_at = ? WHERE id = ?')
        ->execute($done ? [$by, gmdate('Y-m-d\TH:i:s\Z'), $id] : [null, null, $id]);
    out(200, ['todo' => row(find($pdo, $id))]);
}

if ($method === 'DELETE') {
    $id = $_GET['id'] ?? null;
    if (!isId($id)) {
        fail(422, 'invalid: id');
    }
    $del = db()->prepare('DELETE FROM todos WHERE id = ?');
    $del->execute([$id]);
    if ($del->rowCount() === 0) {
        fail(404, 'not found');
    }
    out(200, ['deleted' => $id]);
}

header('Allow: GET, POST, PATCH, DELETE');
fail(405, 'method not allowed');
