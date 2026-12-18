<?php
// Place search for "Lisa koht": asks OpenStreetMap's Nominatim on the server, so phones
// only talk to this site. Results are cached on disk for a week, and requests to
// Nominatim are spaced at least 1.1 s apart, as its usage policy asks.
//   GET ?q=text&lat=&lng=     → [{name, detail, lat, lng}, …] (Vietnam and Cambodia only)
declare(strict_types=1);
require __DIR__ . '/common.php';

json_headers();
same_origin_only();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') fail(405, 'GET only');

$q = trim(preg_replace('/\s+/u', ' ', (string) ($_GET['q'] ?? '')));
$len = function_exists('mb_strlen') ? mb_strlen($q, 'UTF-8') : strlen($q);
if ($len < 2 || $len > 100) fail(400, 'q: 2–100 characters');
$lat = is_numeric($_GET['lat'] ?? null) ? max(-90.0, min(90.0, (float) $_GET['lat'])) : null;
$lng = is_numeric($_GET['lng'] ?? null) ? max(-180.0, min(180.0, (float) $_GET['lng'])) : null;

$config = require __DIR__ . '/pins.config.php';
$dir = dirname($config['tile_cache'] ?? (__DIR__ . '/../../private/tile-cache')) . '/search-cache';
if (!is_dir($dir)) @mkdir($dir, 0775, true);

$params = [
    'q' => $q,
    'format' => 'jsonv2',
    'countrycodes' => 'vn,kh',
    'limit' => '8',
    'accept-language' => 'vi,en',
];
// Prefer results near where we are (a nudge, not a limit).
if ($lat !== null && $lng !== null) {
    $params['viewbox'] = sprintf('%.3f,%.3f,%.3f,%.3f', $lng - 0.4, $lat + 0.4, $lng + 0.4, $lat - 0.4);
}
$url = 'https://nominatim.openstreetmap.org/search?' . http_build_query($params);
$cacheFile = "$dir/" . sha1($url) . '.json';
if (is_file($cacheFile) && filemtime($cacheFile) > time() - 7 * 86400) {
    echo file_get_contents($cacheFile);
    exit;
}

// At most one request per 1.1 s from this server, across all phones.
$lock = fopen("$dir/.lock", 'c+');
if ($lock && flock($lock, LOCK_EX)) {
    $last = (float) stream_get_contents($lock);
    $wait = $last + 1.1 - microtime(true);
    if ($wait > 0) usleep((int) ($wait * 1e6));
}

$body = false;
$status = 0;
if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_TIMEOUT => 12,
        CURLOPT_USERAGENT => 'trip-companion-search/1.0',
    ]);
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
} else {
    $ctx = stream_context_create(['http' => ['timeout' => 12, 'ignore_errors' => true, 'header' => "User-Agent: trip-companion-search/1.0\r\n"]]);
    $body = @file_get_contents($url, false, $ctx);
    $status = isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m) ? (int) $m[1] : 0;
}
if ($lock) {
    ftruncate($lock, 0);
    rewind($lock);
    fwrite($lock, (string) microtime(true));
    flock($lock, LOCK_UN);
    fclose($lock);
}

$rows = $status === 200 && is_string($body) ? json_decode($body, true) : null;
if (!is_array($rows)) fail(502, 'search unavailable');

$out = [];
foreach ($rows as $r) {
    if (!isset($r['lat'], $r['lon'])) continue;
    $parts = array_map('trim', explode(',', (string) ($r['display_name'] ?? '')));
    $name = (string) ($r['name'] ?? '') !== '' ? (string) $r['name'] : ($parts[0] ?? '');
    $detail = implode(', ', array_slice(array_values(array_filter($parts, fn ($p) => $p !== $name && !preg_match('/^\d{5,6}$/', $p))), 0, 3));
    $out[] = ['name' => $name, 'detail' => $detail, 'lat' => round((float) $r['lat'], 6), 'lng' => round((float) $r['lon'], 6)];
}
$json = json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
@file_put_contents($cacheFile, $json);
echo $json;
