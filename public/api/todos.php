<?php
// Shared to-do list — GET list · POST create · PATCH done/undone · DELETE ?id=.
// Anyone logged in may add, tick and delete (it's one family list). Same database
// file as the wishlist. Login is checked in front of the site (server/*-gate.*).
// A new item notifies everyone else who turned notifications on (push.lib.php).
declare(strict_types=1);
require __DIR__ . '/common.php';

const MAX_TEXT = 200;      // the title: one line in the list
const MAX_NOTE = 20000;    // the description: effectively unlimited (a few pages), just not a disk-filler
const MAX_NAME = 40;
const MAX_TODOS = 500;

json_headers();
same_origin_only();

function db(): PDO
{
    $pdo = open_db();
    $pdo->exec('CREATE TABLE IF NOT EXISTS todos (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        added_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        done_by TEXT,
        done_at TEXT
    )');
    // Lists created before descriptions existed get the column added once.
    $cols = array_column($pdo->query('PRAGMA table_info(todos)')->fetchAll(), 'name');
    if (!in_array('note', $cols, true)) $pdo->exec('ALTER TABLE todos ADD COLUMN note TEXT');
    return $pdo;
}

function row(array $r): array
{
    return [
        'id' => $r['id'],
        'text' => $r['text'],
        'note' => $r['note'] ?? null,
        'addedBy' => $r['added_by'],
        'createdAt' => $r['created_at'],
        'done' => $r['done_at'] !== null,
        'doneBy' => $r['done_by'],
        'doneAt' => $r['done_at'],
    ];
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
    $in = json_body(MAX_NOTE * 4 + 4096); // UTF-8: up to 4 bytes a character
    $id = $in['id'] ?? null;
    $txt = clean_text($in['text'] ?? null, MAX_TEXT);
    $by = clean_text($in['addedBy'] ?? null, MAX_NAME);
    $rawNote = $in['note'] ?? null;
    $note = $rawNote === null || (is_string($rawNote) && trim($rawNote) === '') ? '' : clean_note($rawNote, MAX_NOTE);
    if (!is_id($id) || $txt === null || $by === null || $note === null) {
        fail(422, 'invalid: id, text, note, addedBy');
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
    $pdo->prepare('INSERT INTO todos (id, text, note, added_by, created_at) VALUES (?, ?, ?, ?, ?)')
        ->execute([$id, $txt, $note === '' ? null : $note, $by, $now]);

    // Answer the phone first, then notify the others (FPM lets the request finish early).
    http_response_code(201);
    echo json_encode(['todo' => row(find($pdo, $id))], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    require __DIR__ . '/push.lib.php';
    push_new_todo($pdo, $by, $txt, $id, $note);
    exit;
}

if ($method === 'PATCH') {
    $in = json_body(2048);
    $id = $in['id'] ?? null;
    $done = $in['done'] ?? null;
    $by = clean_text($in['by'] ?? null, MAX_NAME);
    if (!is_id($id) || !is_bool($done) || ($done && $by === null)) {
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
    if (!is_id($id)) {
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
