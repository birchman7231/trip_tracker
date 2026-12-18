# Deploying to Plesk (kaifu.ee)

The server only serves files and runs one PHP script. Nothing Node-related runs
on it. You (or GitHub) build the site; Plesk receives the finished `dist/` folder.

```
/var/www/vhosts/kaifu.ee/
├── httpdocs/                  ← contents of dist/ (the site)
│   ├── api/pins.php           ← wishlist API
│   └── tiles/                 ← NOT in Git — you upload this once
│       ├── vietnam-cambodia.pmtiles
│       └── glyphs/Noto Sans Regular/*.pbf
└── private/                   ← wishlist database (pins.sqlite), created automatically
```

## 1. Build

Node 20 or newer.

```
npm ci          # install dependencies first — without it the build fails with exit code 127
npm run build   # type-checks, validates src/data, writes dist/
```

Bad data stops the build with a list such as
`trip.json → stops.0.lat: Too big: expected number to be <=90`. See DATA.md.

## 2. One-time Plesk setup

**HTTPS (required).** GPS, compass, offline mode and install all need HTTPS.
Websites & Domains → kaifu.ee → **SSL/TLS Certificates** → **Let's Encrypt** (include www).
Then **Hosting & DNS → Hosting** → tick **Permanent SEO-safe 301 redirect from HTTP to HTTPS**.

**Password (log in once).** A login page (`api/login.php`) checks the password once and
gives the phone a cookie for 120 days. nginx checks that cookie on every request, so
pages, the API and tiles are all covered. Two secrets, both kept out of Git:
- the **password** people type;
- a **token**: 40 or more random letters and digits (no symbols). It's what the cookie holds.
  Make it with any password generator.

1. File Manager → the `private` folder (next to the site folder, where `pins.sqlite`
   lives) → **Create File** `auth.php`:
   ```php
   <?php return ['password' => 'your password here', 'token' => 'YourLongRandomToken…'];
   ```
2. Deploy the site (section 3), so `api/login.php` exists.
3. Add the gate, one of:
   - **nginx** (if Apache & nginx Settings has **Additional nginx directives**): paste
     [`server/nginx-gate.conf`](server/nginx-gate.conf), replace `PUT_TOKEN_HERE` with the
     same token → **OK**. Plesk checks the config before applying it.
   - **.htaccess** (no such box): File Manager → the site folder → **Create File**
     `.htaccess` → paste [`server/htaccess-gate.txt`](server/htaccess-gate.txt), replace
     `PUT_TOKEN_HERE` (twice) with the token. The repo ships no `.htaccess`, so deploys
     leave it alone. Then check `https://kaifu.ee/fonts/OFL.txt` in a private window:
     it must say **Forbidden**. If the text shows, nginx is serving files past Apache:
     Apache & nginx Settings → untick **Smart static files processing** and
     **Serve static files directly by nginx** → OK, and check again.
4. Test in a private browser window: `https://kaifu.ee` should show the login page.
   Log in and the site opens.
5. Only then: **Password-Protected Directories** → remove the old protection of `/`
   (otherwise people get two password prompts).

**Logging everyone out** (lost phone): change the token in both places. Everyone logs in
once more. Changing only the password doesn't log anyone out.
`/api/login.php?logout` logs out the current phone only.

**PHP.** Hosting settings → PHP support on, PHP 8.1 or newer (FPM is fine).
The wishlist needs the `pdo_sqlite` extension. Check by opening `https://kaifu.ee/api/pins.php`
after deploying: `{"pins":[]}` means OK; `pdo_sqlite is not enabled` means:
- **Tools & Settings → PHP Settings** → click your PHP version → **Extensions** tab (or the
  "php.ini" view) → enable `pdo_sqlite` (and `sqlite3`) → OK.
- If it isn't listed (some Linux packages split it out), on the server as root:
  `apt install plesk-php83-sqlite` / `dnf install plesk-php83-sqlite` (match your PHP
  version), then `plesk repair web kaifu.ee`. On a managed Plesk, ask your host to
  "enable pdo_sqlite for PHP 8.x".

**Private database folder.** Plesk already has `/var/www/vhosts/kaifu.ee/private`,
owned by the subscription's system user, which is also the user PHP runs as. The wishlist and the
to-do list (`api/todos.php`) share this database. Nothing to do
normally. `api/pins.config.php` points there (`__DIR__/../../private/pins.sqlite`) and the
database file is created on the first request. If you get `database unavailable`:
- File Manager → go up one level from `httpdocs` → `private` → **Change Permissions**:
  owner read/write/execute (700), owned by the subscription user, not root.
- The PHP `open_basedir` setting must include the webspace root (Plesk's default
  `{WEBSPACEROOT}{/}{:}{TMP}{/}` does).

Never put the database inside `httpdocs`.

**Scheduled notifications** (morning briefing, reminders an hour before departures). Without this
step everything else works; only these two kinds of notification never go out.
1. **Websites & Domains → kaifu.ee → Scheduled Tasks → Add Task.**
2. Task type: **Run a PHP script**. Script path: click the folder icon and pick `api/cron.php`
   inside the site's folder (the one Plesk Git deploys to). Leave Arguments empty.
   Same PHP version as the site.
3. Run: **Cron style**, `*/5 * * * *` (every 5 minutes). Notify: **Errors only**.
4. **OK**, then **Run Now** once. Torm's Abi tab should say *Plaaniliste teadete ülesanne käis
   viimati … min tagasi* and list the next planned messages.

The plan comes from `trip.json`: a briefing at 07:30 each trip day (20:30 the evening before
when the day starts before 08:30), and a reminder before every timeline item that has
`"remind": 60` (minutes). Edit those and redeploy; nothing on the server changes. Times are
Vietnam time, except the first and last day, which are Estonian time. A message more than
30 minutes late (task off, server down) is skipped rather than sent late. On the server's
command line, `php api/cron.php --list` shows the whole plan and what has gone out.

**Place search.** *Lisa koht* searches OpenStreetMap through `api/search.php` (Vietnam and
Cambodia only, one request per 1.1 s, results cached a week in `private/search-cache/`).
Nothing to set up; the server needs outbound HTTPS, like the tile relay.

**Update notes.** The same task sends an *Uuendus* notification after a deploy: the newest
entry of `src/data/updates.json`, once, a few minutes after Pull Updates. Tapping it only
closes it. To announce a deploy, add an entry at the top with a new `id`; a deploy without a
new entry sends nothing.

## 3. Deploying the site — pick one

### A. Git (recommended): GitHub builds, Plesk pulls
1. The workflow `.github/workflows/build.yml` runs on every push to `main`: it builds and
   commits `dist/` to a branch named **`deploy`**. Push to `main` once and check the
   **Actions** tab is green. A red ✗ usually means bad data; the log shows which field.
2. In Plesk: Websites & Domains → kaifu.ee → **Git** → **Add Repository** → **Remote Git hosting**:
   - Repository URL: `git@github.com:tormorm/trip_tracker.git`
   - Plesk shows an **SSH public key**: add it on GitHub → repo → Settings → **Deploy keys** (read-only).
   - Branch: **`deploy`** · Deployment mode: **Automatic** · Deployment path: **`/httpdocs`**
3. Plesk shows a **Webhook URL**: add it on GitHub → Settings → **Webhooks**
   (content type `application/json`, "Just the push event").

After that, editing a data file on github.com (even from a phone) updates the live site
in about a minute. Files you uploaded yourself (like `tiles/`) aren't in the
repository, and the deployment leaves them alone. Check that `tiles/` is still there
after your first automatic deploy.

### B. GitHub Actions → SFTP (if you'd rather not use Plesk Git)
Replace the last step of the workflow with an upload, and add the repository secrets
`SFTP_HOST`, `SFTP_USER`, `SFTP_PASS`:
```yaml
      - name: Upload over SFTP
        run: |
          sudo apt-get install -y lftp
          lftp -u "${{ secrets.SFTP_USER }},${{ secrets.SFTP_PASS }}" "sftp://${{ secrets.SFTP_HOST }}" \
            -e "set sftp:auto-confirm yes; mirror -R --verbose --exclude-glob tiles/ dist/ httpdocs/; quit"
```
(`--exclude-glob tiles/` keeps the map file; no `--delete`, so nothing else is removed either.)

### B2. Build on the server (Plesk Git + Node.js extension)
If Plesk pulls `main` into a folder such as `/var/www/vhosts/<domain>/kaifu.ee` and you build there:
1. **Hosting settings → Document root:** `kaifu.ee/dist`. The repo, `node_modules` and
   source files stay outside what's served.
2. In the repo folder: `npm ci` (or Plesk Node.js → **NPM install**), then `npm run build`.
   The build tools are regular dependencies, so a production-only install is enough.
   To rebuild automatically, in Git → **Enable additional deployment actions**:
   `npm ci && npm run build` (only if your plan allows shell commands there).
3. The database then lives in `kaifu.ee/private/` (next to `dist/`, not served, ignored by Git).
4. **Map tiles go in `kaifu.ee/public/tiles/`, not `dist/tiles/`.** Every build empties
   `dist/` and copies `public/` into it. Files in `public/tiles/` are ignored by Git and survive.

### C. By hand
`npm ci && npm run build`, zip the **contents** of `dist/`, Plesk File Manager →
`httpdocs` → Upload → Extract.

## 4. Map tiles

**Nothing to do by default.** The map uses OpenFreeMap tiles through the site's own
relay, `api/tiles.php`. The server fetches each tile once and keeps it in
`private/tile-cache/` (capped at 500 MB in `api/pins.config.php`), and phones only ever
talk to kaifu.ee. Some phones and networks can't reach tiles.openfreemap.org directly,
which is why the relay exists. Check it with `https://kaifu.ee/api/tiles.php?probe=1`:
it should show `{"ok":true}`. If it doesn't, the server can't make outgoing HTTPS requests
(ask your host), and the map then tries OpenFreeMap directly.
`https://kaifu.ee/map/?debug` shows which source a phone is using.

**Optional: your own extract** (only if you want a fully self-hosted map, e.g. if
OpenFreeMap ever goes away). Once uploaded, it takes priority over the relay:

1. Install the `pmtiles` CLI: download from <https://github.com/protomaps/go-pmtiles/releases>.
2. Run `scripts/extract-tiles.sh` (optionally `scripts/extract-tiles.sh 20261020 14`).
   It downloads only Vietnam + Cambodia from the Protomaps daily build.
   **Size:** expect very roughly **0.5–1.5 GB at max zoom 15**; max zoom 14 is about half
   (the map still zooms in, it just stretches the detail). The script prints the real size.
3. Run `scripts/fetch-glyphs.sh` (label fonts, a few MB).
4. Upload both to `httpdocs/tiles/` with **SFTP** (FileZilla etc.). Plesk's browser
   upload has size limits too small for the tile file. Result:
   `httpdocs/tiles/vietnam-cambodia.pmtiles` and `httpdocs/tiles/glyphs/Noto Sans Regular/…`.
5. Check: `curl -b kaifu_auth=TOKEN -r 0-6 https://kaifu.ee/tiles/vietnam-cambodia.pmtiles` should print
   `PMTiles` (HTTP 206). Apache and nginx both support these byte-range requests out of the box.

Until the file is there, the map uses OpenFreeMap tiles when online and a plain paper
background offline, so it's never broken.
**Replacing the file later:** bump `TILE_CACHE` in `public/sw-tiles.js` (e.g. `tiles-v2`)
and deploy, so phones drop the old cached pieces.

**Storage on phones.** The app itself is about 3 MB. Tiles are cached as you view them.
**Save city for offline** on each city page downloads that city (zoom 11–15) plus a light
overview of both countries: about 3–24 MB per city, roughly **60 MB for all seven** at most.
The city page shows the estimate and the space used.

## 5. Install on phones (do this at home, on Wi-Fi)

**Android (Chrome):** open `https://kaifu.ee`, log in, menu ⋮ → **Install app**
(or "Add to Home screen").

**iPhone (Safari):** open `https://kaifu.ee`, log in, Share → **Add to Home Screen**.
The home-screen app keeps its own storage, so it **asks for the password once more** on
first launch. That's normal. Log in, and let it fully load. It then stays logged in
for 120 days, offline too.

**Then, on each phone:**
1. Pick your name.
2. Keep the app open on Wi-Fi for a few minutes: it downloads every city's map by itself
   (a small "Laen kaarti…" label, top right, until it says it's done). The **Save city for
   offline** button on each city page still works for a refresh.
3. Open the Beacon once and allow Location (and Motion on iPhone).
4. Notifications are mandatory: the Home Screen app shows a banner until they're on.
   Tap **Luba teavitused** → Allow. iPhone needs iOS 16.4+ and the Home Screen app;
   a Safari tab can't get notifications.
5. Turn on **airplane mode** and check that Today, Plan, Kit, the cards and the map of a
   saved city all open.

iOS clears website storage for sites not opened for a few weeks, but home-screen apps are
exempt. If a saved city ever comes up empty, save it again.

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| Build fails, exit code 127 | Run `npm ci` before `npm run build`. |
| Build fails with "Trip data is invalid" | Fix the listed field (DATA.md). |
| Map is blank on the server | Check `/_astro/maplibre-gl-worker.*.js` loads; check tiles (section 4). |
| Wishlist says "database unavailable" | `private/` permissions (section 2). |
| `/api/pins.php` → "pdo_sqlite is not enabled" | Enable the extension (section 2). |
| Everyone sees "Sisselogimine pole veel seadistatud" | `private/auth.php` missing or invalid: password under 8 characters, or token under 32 letters/digits. |
| Correct password, but you land on the login page again | The token in nginx differs from the one in `auth.php`. |
| "Ei õnnestunud" when turning notifications on | Open `https://kaifu.ee/api/push.php`: it should show a `publicKey`. Otherwise the error names the cause (PHP `openssl` extension, or `private/` not writable). The server must also be able to reach `web.push.apple.com` over HTTPS, as the map relay does. |
| Briefings and reminders never arrive, to-do notifications do | The scheduled task isn't running (section 2, *Scheduled notifications*). Torm's Abi tab shows when it last ran. In Plesk, the task's **Run Now** shows any PHP error. |
| Offline mode and notifications never work; switching notifications on fails at "taustatöötaja" | The service worker didn't install: one file it caches returned an error. It installs only if every file loads. Apache servers reserve `/icons/`, which is why the app's icons live in `/app-icons/`. Find the failing file in the browser's network log (`sw.js` fetching it). |
| Phones show an old version | Close and reopen the app twice. The service worker updates in the background. |
