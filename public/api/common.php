<?php
// Shared helpers for the small JSON APIs (todos.php, push.php). Prints nothing on its own.
declare(strict_types=1);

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

function json_headers(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
}

/** Refuse requests made from other websites. */
function same_origin_only(): void
{
    $host = $_SERVER['HTTP_HOST'] ?? '';
    $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
    if ($origin !== null && parse_url($origin, PHP_URL_HOST) !== parse_url('//' . $host, PHP_URL_HOST)) {
        fail(403, 'cross-origin');
    }
    $site = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? null;
    if ($site !== null && !in_array($site, ['same-origin', 'none'], true)) {
        fail(403, 'cross-site');
    }
}

/** The wishlist's SQLite file (path in pins.config.php). */
function open_db(): PDO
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
        error_log('api: cannot open database: ' . $e->getMessage());
        fail(500, 'database unavailable');
    }
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA busy_timeout = 3000');
    return $pdo;
}

/** Trimmed UTF-8 text without control characters, or null if invalid/empty/too long. */
function clean_text($v, int $max): ?string
{
    if (!is_string($v) || !preg_match('//u', $v)) {
        return null;
    }
    $v = trim(preg_replace('/[\x{0000}-\x{001F}\x{007F}]/u', ' ', $v));
    $len = function_exists('mb_strlen') ? mb_strlen($v, 'UTF-8') : preg_match_all('/./us', $v);
    return $len === 0 || $len > $max ? null : $v;
}

/** Multi-line text: keeps line breaks and tabs, drops other control characters. */
function clean_note($v, int $max): ?string
{
    if (!is_string($v) || !preg_match('//u', $v)) {
        return null;
    }
    $v = str_replace(["\r\n", "\r"], "\n", $v);
    $v = trim(preg_replace('/[\x{0000}-\x{0008}\x{000B}-\x{001F}\x{007F}]/u', '', $v));
    $len = function_exists('mb_strlen') ? mb_strlen($v, 'UTF-8') : preg_match_all('/./us', $v);
    return $len === 0 || $len > $max ? null : $v;
}

function is_id($v): bool
{
    return is_string($v) && preg_match('/^[A-Za-z0-9-]{8,64}$/', $v) === 1;
}

function json_body(int $max = 4096): array
{
    // JSON only: plain HTML forms can't send this, which blocks simple cross-site posts.
    if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
        fail(415, 'expected application/json');
    }
    $raw = file_get_contents('php://input', false, null, 0, $max + 1);
    if ($raw === false || strlen($raw) > $max) {
        fail(413, 'body too large');
    }
    $in = json_decode($raw, true);
    if (!is_array($in)) {
        fail(400, 'invalid JSON');
    }
    return $in;
}
