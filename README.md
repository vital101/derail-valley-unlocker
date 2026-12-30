# Derail Valley Save Unlocker

> **▶ Try it online:** [derail-valley-unlocker.re-cycledair.com](https://derail-valley-unlocker.re-cycledair.com) — no install needed; it runs entirely in your browser.

A single-file webapp that unlocks **everything** in Derail Valley save files: all train
licenses, all job licenses, all garages, and the key items — so every locomotive and wagon
shows up in the sandbox/FreeRoam spawner without having to earn anything.

**100% client-side.** Open the HTML file in any modern browser — there is no server and no
upload. The offline copy makes no network requests and has no tracking; the hosted copy loads
Umami analytics/session replay only on its production domain. Your save files never leave your machine.

## Quick start

1. Use the hosted copy at **https://derail-valley-unlocker.re-cycledair.com** (the same
   single-file app — everything still happens client-side in your browser), or download/open
   **`DerailValley-SaveUnlocker.html`** from this repo (repo root). Double-click
   it — it works offline, no install needed. (To rebuild it from source, see
   [Development](#development).)
2. **Close Derail Valley.** Then back up your profile folder:
   `%AppData%\LocalLow\Altfuture\Derail Valley\Users` (Win+R → paste the path → copy the
   `Users` folder somewhere safe).
3. In the webapp, drop your files:
   - the `*.save` files from each session's `Saves` folder
     (e.g. `Users\000_vital_101\FreeRoam\000_FreeRoam_1\Saves\*.save`), **and**
   - `userData.json` (directly inside `Users\000_...\`), **or**
   - just select the whole **`Users` folder** with "Choose folder…" — everything is picked up.
4. Wait for each file to show **Patched** (the app re-decrypts and verifies every output).
5. Click **Download all as ZIP**, then extract the ZIP into
   `%AppData%\LocalLow\Altfuture\Derail Valley\` (it contains the `Users\...` paths already).
   Individual files can also be downloaded one by one.
6. If **Steam Cloud** is enabled for Derail Valley, disable it in the game's Steam
   properties first (or it may overwrite the patched files on next launch).
7. Start the game and load your session — every train is now available in the spawner.

To restore your original progress later, put back the backup you made in step 2.

## What gets unlocked

| Category | Values written |
|---|---|
| General licenses (13) | TrainDriver, DE2, DE6, SH282, S060, DH4, DM3, ManualService, ConcurrentJobs1, ConcurrentJobs2, MultipleUnit, Dispatcher1, MuseumCitySouth |
| Job licenses (13) | Basic, Hazmat1–3, Military1–3, FreightHaul, Shunting, LogisticalHaul, TrainLength1, TrainLength2, Fragile |
| Garages (11) | Bob, Caboose, DE6_Slug, DM1U, MuseumFlatbedShort, DE2Relic, DE6Relic, DH4Relic, DM3Relic, S282Relic, S060Relic |
| Key items (4) | Key, KeyCaboose, KeyDE6Slug, KeyDM1U |

These ID lists come from the game's own object database (`DV_Types` in `resources.assets`),
so they are exactly the strings the game looks for. See `docs/how-it-works.md`.

## How it works (short version)

Current Derail Valley keeps saves as `PAKY` containers; the main chunk is AES-256-CBC
encrypted JSON. The encryption key is derived with .NET's `PasswordDeriveBytes` from a
passphrase compiled into the game — the webapp replicates that derivation in pure Web
Crypto JS, decrypts the chunk, writes the full unlock lists into `Licenses_General`,
`Licenses_Jobs`, `Garages` and `Unlocked_items`, then re-encrypts and repacks the file.
`userData.json` additionally gets an encrypted `Progression_state` entry (keyed by your
profile signature) which is what gates "career-only" content in FreeRoam.

Full technical details — container layout, crypto parameters, where the game checks
unlocks, and how the values were reverse-engineered — are in **[docs/how-it-works.md](docs/how-it-works.md)**.

## Privacy & safety

- Single HTML file, safe to use offline: the offline copy makes zero network requests and loads
  no external resources.
- The hosted copy at `derail-valley-unlocker.re-cycledair.com` additionally loads Umami analytics
  and session-replay/heatmap scripts on that exact origin only (guarded in JS, so previews and
  local copies stay silent). These record page interactions; save file contents are never sent.
  Session replays may include text shown on the page, such as dropped filenames.
- All decryption/patching happens in your browser tab; nothing is sent anywhere.
- Every patched file is verified (re-decrypted, lists checked) before download.
- Patching is idempotent — running the tool on already-unlocked files changes nothing.
- **Always keep a backup** of the `Users` folder before replacing files (step 2 above).

## Development

Requires Node.js ≥ 18 (for the Web Crypto API in tests). No `npm install` needed — there
are no dependencies.

```bash
npm run build    # node build.js  -> rebuilds DerailValley-SaveUnlocker.html from src/
npm test         # node test/test-core.js
```

Layout:

```
src/template.html   page shell + CSS (placeholders /*__CORE__*/ and /*__APP__*/)
src/dv-core.js      crypto + PAKY container + patching + ZIP (UMD: browser global or require())
src/app.js          UI wiring (drop zone, pickers, results table, downloads)
build.js            inlines src/ into the template -> DerailValley-SaveUnlocker.html (offline, no analytics)
                    and public/index.html (hosted, origin-gated Umami analytics + recorder)
public/index.html   generated web root for the Dokku static buildpack deploy (committed)
DerailValley-SaveUnlocker.html  generated offline copy (committed)
.static             marker file so the static buildpack is detected on Dokku
.buildpacks        pins the Dokku static buildpack (dokku/heroku-buildpack-nginx)
test/test-core.js   self-contained tests: .NET key-derivation vectors, synthetic save/userData
                    round-trips, idempotency, invalid-input rejection, ZIP structure check
docs/how-it-works.md  technical deep-dive
```

## Hosting (Dokku)

The hosted copy is served from `public/index.html` by the official Dokku static buildpack
(`dokku/heroku-buildpack-nginx`, selected via `.buildpacks` and the `.static` marker). The
buildpack serves committed files only — it does not run `npm run build` — so the generated
`public/index.html` (and `DerailValley-SaveUnlocker.html`) must be committed whenever `src/`
changes.

One-time server setup (app name is `derail-valley-unlocker`):

```bash
# on the Dokku host (or via SSH as the dokku user)
dokku config:set derail-valley-unlocker NGINX_ROOT=public
```

Then deploy:

```bash
git remote add dokku dokku@dokku.re-cycledair.com:derail-valley-unlocker
git push dokku main
```

The app is reachable at https://derail-valley-unlocker.re-cycledair.com (existing vhost);
only `public/` is served, so source, tests, and docs are not exposed.

Only `public/index.html` includes the Umami tracker and session-replay/heatmap loader (website ID
`bf4e4bb0-29b0-46cf-91e6-f1d9f9e830da`). The loader checks
`location.origin === 'https://derail-valley-unlocker.re-cycledair.com'` before injecting the
scripts, so local/preview copies stay silent; `DerailValley-SaveUnlocker.html` contains no
analytics code at all.

Never edit `DerailValley-SaveUnlocker.html` directly — edit `src/` and run `npm run build`.

## Compatibility & limitations

- Targets the **current** save format (PAKY `*.save` files + `Users/*/userData.json`, seen in
  Build 99 / the "Simulator" full release). The legacy pre-release format
  (`DerailValley_Data\SaveGameData\savegame`, base64 blob) is **not** supported.
- The game must be **closed** while you replace files, or it will overwrite them on exit.
- Tested against Chrome/Edge/Firefox/Safari (any browser with Web Crypto).

## Troubleshooting

- **"Error: Not a PAKY file"** — you dropped an old-format save or a non-save file. Only current
  `*.save` files are accepted.
- **Files got overwritten after launch** — Steam Cloud re-downloaded old saves. Disable Cloud
  for Derail Valley in Steam (Properties → General → Steam Cloud) and re-apply the patched files.
- **Nothing changed in game** — make sure you replaced both the `.save` files *and*
  `userData.json`, and that you loaded the same session you patched.
