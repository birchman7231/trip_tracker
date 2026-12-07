<?php
// Password-once login. The password is checked here a single time; the phone then
// keeps a cookie (kaifu_auth = the secret token) for COOKIE_DAYS. nginx checks that
// cookie on every request (server/nginx-gate.conf), so static files, tiles and the
// API are all covered without running PHP for each one.
//
//   GET  /api/login.php            login form
//   POST /api/login.php            check password, set cookie, redirect to ?next
//   GET  /api/login.php?check      204 if the cookie is valid, 401 if not (used by the app)
//   GET  /api/login.php?logout     forget the cookie on this device
//
// Secrets live outside the web root, in private/auth.php (see DEPLOY.md):
//   <?php return ['password' => '…', 'token' => '…'];
declare(strict_types=1);

const COOKIE = 'kaifu_auth';
const COOKIE_DAYS = 120;
const MAX_FAILS = 10;       // per IP …
const FAIL_WINDOW = 900;    // … within 15 minutes

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');

$privateDir = dirname(__DIR__, 2) . '/private';
$authFile = "$privateDir/auth.php";
$auth = @is_file($authFile) ? require $authFile : null;
// Why setup isn't finished, in words the person at the server can act on (never the secrets).
$problem = null;
if (!@is_file($authFile)) {
    $problem = @is_dir($privateDir)
        ? "Kaust on olemas, aga selles pole faili auth.php. Kontrolli nime (mitte auth.php.txt). Otsin: $authFile"
        : "Kausta ei leitud. Otsin: $authFile";
    if (ini_get('open_basedir')) $problem .= ' (PHP open_basedir: ' . ini_get('open_basedir') . ')';
} elseif (!is_array($auth)) {
    $problem = "auth.php on olemas, aga ei anna seadeid. Fail peab algama nii: <?php return ['password' => …";
} elseif (!is_string($auth['password'] ?? null) || strlen($auth['password']) < 8) {
    $problem = 'Parool on liiga lühike (vähemalt 8 märki) või puudub.';
} elseif (!is_string($auth['token'] ?? null) || !preg_match('/^[A-Za-z0-9]{32,128}$/', $auth['token'])) {
    $t = is_string($auth['token'] ?? null) ? $auth['token'] : '';
    $problem = 'Token peab olema 32–128 märki, ainult tähed A–Z, a–z ja numbrid, ilma sümbolite ja tühikuteta. '
        . 'Praegu: ' . strlen($t) . ' märki' . (preg_match('/[^A-Za-z0-9]/', $t) ? ', sisaldab muid märke.' : '.');
}
$configured = $problem === null;

function cookie_ok(?array $auth): bool
{
    $got = $_COOKIE[COOKIE] ?? '';
    return is_string($got) && $got !== '' && hash_equals($auth['token'], $got);
}

function set_cookie(string $value, int $expires): void
{
    setcookie(COOKIE, $value, [
        'expires' => $expires, 'path' => '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax',
    ]);
}

function safe_next($v): string
{
    $v = is_string($v) ? $v : '/';
    // Same-site paths only: "/plan/" yes; "//evil.com", "/\evil", "https://…" no.
    if ($v === '' || $v[0] !== '/' || strlen($v) > 300 || preg_match('#^/[/\\\\]|[\x00-\x1f]#', $v)) return '/';
    if (str_starts_with($v, '/api/login.php')) return '/';
    return $v;
}

// ---------- ?check: used by the app to notice an expired or missing cookie ----------
if (isset($_GET['check'])) {
    // Not set up yet → don't lock anyone out.
    http_response_code(!$configured || cookie_ok($auth) ? 204 : 401);
    exit;
}

if (isset($_GET['logout'])) {
    set_cookie('', 1);
    header('Location: /api/login.php', true, 303);
    exit;
}

// ---------- brute-force brake: per-IP failure counter in private/ ----------
$failFile = "$privateDir/login-fails.json";
$ip = $_SERVER['REMOTE_ADDR'] ?? '?';

function fails_load(string $file): array
{
    $data = is_file($file) ? json_decode((string) @file_get_contents($file), true) : [];
    $now = time();
    return array_filter(is_array($data) ? $data : [], fn($e) => is_array($e) && ($e[1] ?? 0) > $now - FAIL_WINDOW);
}

$error = null;
$next = safe_next($_POST['next'] ?? $_GET['next'] ?? '/');

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $configured) {
    $fails = fails_load($failFile);
    if (($fails[$ip][0] ?? 0) >= MAX_FAILS) {
        http_response_code(429);
        $error = 'Liiga palju valesid katseid. Proovi 15 minuti pärast uuesti.';
    } elseif (hash_equals($auth['password'], (string) ($_POST['password'] ?? ''))) {
        unset($fails[$ip]);
        @file_put_contents($failFile, json_encode($fails), LOCK_EX);
        set_cookie($auth['token'], time() + COOKIE_DAYS * 86400);
        header('Location: ' . $next, true, 303);
        exit;
    } else {
        $fails[$ip] = [($fails[$ip][0] ?? 0) + 1, time()];
        @file_put_contents($failFile, json_encode($fails), LOCK_EX);
        sleep(1);
        http_response_code(401);
        $error = 'Vale parool.';
    }
} elseif ($configured && cookie_ok($auth)) {
    // Already logged in (e.g. opened the login page by hand).
    header('Location: ' . $next, true, 303);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
$h = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
?><!doctype html>
<html lang="et">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#f3eadb">
<title>Sisene · Reis</title>
<link rel="icon" href="/favicon.png" type="image/png">
<style>
  :root { --paper:#f3eadb; --card:#fffaf0; --ink:#1b1915; --ink-2:#4b4338; --line:#1b1915; --lacquer:#a8241c; --lacquer-ink:#fff; color-scheme: light dark; }
  @media (prefers-color-scheme: dark) { :root { --paper:#14120e; --card:#211d17; --ink:#f5ecdd; --ink-2:#c9bda9; --line:#f5ecdd; --lacquer:#f2705f; --lacquer-ink:#14120e; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100dvh; display:grid; place-items:center; padding:24px 16px; background:var(--paper); color:var(--ink);
         font: 17px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { width:100%; max-width:360px; }
  h1 { font: 600 30px/1.1 Georgia, serif; margin:0 0 6px; }
  p { margin:0 0 20px; color:var(--ink-2); }
  label { display:block; font-weight:600; margin-bottom:6px; }
  input { width:100%; min-height:52px; padding:0 14px; font:inherit; color:var(--ink); background:var(--card);
          border:2px solid var(--line); border-radius:14px; }
  button { width:100%; min-height:52px; margin-top:14px; font:inherit; font-weight:700; color:var(--lacquer-ink);
           background:var(--lacquer); border:0; border-radius:14px; }
  .err { color:var(--lacquer); font-weight:600; margin:10px 0 0; }
</style>
</head>
<body>
<main>
  <h1>Vietnam &amp; Kambodža</h1>
<?php if (!$configured): ?>
  <p>Sisselogimine pole veel seadistatud.</p>
  <p class="err"><?= $h($problem) ?></p>
<?php else: ?>
  <p>Sisesta parool üks kord. Telefon jätab selle meelde.</p>
  <form method="post" action="/api/login.php">
    <input type="hidden" name="next" value="<?= $h($next) ?>">
    <label for="pw">Parool</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
    <?php if ($error): ?><p class="err" role="alert"><?= $h($error) ?></p><?php endif; ?>
    <button type="submit">Sisene</button>
  </form>
<?php endif; ?>
</main>
</body>
</html>
