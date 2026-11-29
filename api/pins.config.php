<?php
// Where the wishlist database lives. Must be OUTSIDE the web root (httpdocs),
// so the file can never be downloaded. Plesk creates /var/www/vhosts/<domain>/private
// for every subscription; with this site in httpdocs/, the path below points there.
// The folder must be writable by the PHP user (see DEPLOY.md).
return [
    'db' => __DIR__ . '/../../private/pins.sqlite',
    // Safety cap so a runaway client can't fill the disk.
    'max_pins' => 2000,
    // Map tiles relayed by tiles.php are kept here (also outside the web root).
    'tile_cache' => __DIR__ . '/../../private/tile-cache',
    // Stop caching new tiles beyond this size (MB); older ones keep working.
    'tile_cache_max_mb' => 500,
];
