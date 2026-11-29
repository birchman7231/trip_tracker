<?php
// Map tile relay: fetches OpenFreeMap tiles and fonts on the server and keeps a
// copy on disk, so phones only ever talk to this site. Needed where a phone or
// network can't reach tiles.openfreemap.org directly (content blockers, filters).
//   ?z=&x=&y=           vector tile (OpenMapTiles schema, zoom 0–14)
//   ?font=&range=       label glyphs
//   ?probe=1            {"ok":true} if the upstream index is reachable
declare(strict_types=1);

const UPSTREAM = 'https://tiles.openfreemap.org';
const FONTS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'];

$config = require __DIR__ . '/pins.config.php';
$cacheDir = $config['tile_cache'] ?? (__DIR__ . '/../../private/tile-cache');
$maxBytes = (int)($config['tile_cache_max_mb'] ?? 500) * 1024 * 1024;

function fail(int $status, string $msg): void
{
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    echo $msg;
    exit;
}

/** GET a URL; returns [status, body]. Uses curl when available. */
function fetchUrl(string $url): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_ENCODING => '', // accept and decode gzip
            CURLOPT_USERAGENT => 'trip-companion-tile-relay',
        ]);
        $body = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return [$body === false ? 0 : $status, $body === false ? '' : $body];
    }
    $ctx = stream_context_create(['http' => ['timeout' => 15, 'ignore_errors' => true, 'header' => "Accept-Encoding: identity\r\n"]]);
    $body = @file_get_contents($url, false, $ctx);
    $status = isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m) ? (int)$m[1] : 0;
    return [$status, $body === false ? '' : $body];
}

function cacheSize(string $dir): int
{
    $f = "$dir/.size";
    return is_file($f) ? (int)file_get_contents($f) : 0;
}

/** Serve from disk cache, or fetch upstream, store, and serve. */
function relay(string $cacheDir, int $maxBytes, string $key, string $url, string $type, int $maxAge): void
{
    $file = "$cacheDir/$key";
    if (is_file($file)) {
        $body = file_get_contents($file);
    } else {
        [$status, $body] = fetchUrl($url);
        if ($status === 204 || ($status === 200 && $body === '')) {
            http_response_code(204); // empty tile (open sea)
            header("Cache-Control: public, max-age=$maxAge");
            exit;
        }
        if ($status !== 200) fail(502, "upstream $status");
        if (cacheSize($cacheDir) < $maxBytes) {
            @mkdir(dirname($file), 0700, true);
            if (@file_put_contents($file, $body, LOCK_EX) !== false) {
                @file_put_contents("$cacheDir/.size", (string)(cacheSize($cacheDir) + strlen($body)), LOCK_EX);
            }
        }
    }
    header("Content-Type: $type");
    header("Cache-Control: public, max-age=$maxAge");
    header('X-Content-Type-Options: nosniff');
    echo $body;
}

/** Current tile URL template from OpenFreeMap's index, refreshed daily. */
function tileTemplate(string $cacheDir): string
{
    $file = "$cacheDir/tilejson.json";
    $json = is_file($file) && filemtime($file) > time() - 86400 ? file_get_contents($file) : null;
    if ($json === null) {
        [$status, $body] = fetchUrl(UPSTREAM . '/planet');
        if ($status === 200 && ($d = json_decode($body, true)) && !empty($d['tiles'][0])) {
            @mkdir($cacheDir, 0700, true);
            @file_put_contents($file, $body, LOCK_EX);
            $json = $body;
        } elseif (is_file($file)) {
            $json = file_get_contents($file); // stale but usable
        } else {
            fail(502, 'tile index unavailable');
        }
    }
    $t = json_decode($json, true)['tiles'][0] ?? '';
    if (!str_starts_with($t, UPSTREAM . '/')) fail(502, 'unexpected tile index');
    return $t;
}

if (isset($_GET['probe'])) {
    tileTemplate($cacheDir);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo '{"ok":true}';
    exit;
}

if (isset($_GET['font'])) {
    $font = (string)$_GET['font'];
    $range = (string)($_GET['range'] ?? '');
    if (!in_array($font, FONTS, true) || !preg_match('/^\d{1,5}-\d{1,5}$/', $range)) fail(400, 'bad font request');
    $key = 'fonts/' . str_replace(' ', '_', $font) . "/$range.pbf";
    relay($cacheDir, $maxBytes, $key, UPSTREAM . '/fonts/' . rawurlencode($font) . "/$range.pbf", 'application/x-protobuf', 2592000);
    exit;
}

$z = filter_var($_GET['z'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 14]]);
if ($z === false || $z === null) fail(400, 'bad z');
$n = 1 << $z;
$x = filter_var($_GET['x'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => $n - 1]]);
$y = filter_var($_GET['y'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => $n - 1]]);
if ($x === false || $x === null || $y === false || $y === null) fail(400, 'bad x/y');

$template = tileTemplate($cacheDir);
// Cache key includes the upstream build, so a new OpenFreeMap build gets fresh tiles.
$version = preg_replace('/[^A-Za-z0-9_]/', '', basename(dirname($template, 3)));
$url = str_replace(['{z}', '{x}', '{y}'], [(string)$z, (string)$x, (string)$y], $template);
relay($cacheDir, $maxBytes, "tiles/$version/$z/$x/$y.pbf", $url, 'application/x-protobuf', 604800);
