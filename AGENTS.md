# AGENTS.md

## What this repo is

A single-file, dependency-free webapp that unlocks all trains, licenses, garages and
keys in Derail Valley save files (current "PAKY" save format). All save processing runs
**100% client-side**. The offline build (`DerailValley-SaveUnlocker.html`) makes no
network calls and has no analytics/CDNs. The hosted build (`public/index.html`) loads
Umami analytics + session replay only on `https://derail-valley-unlocker.re-cycledair.com`
via an exact-origin check in its loader. Both built HTML files must keep working offline
when opened via `file://`.

## Repository layout

```
derail-valley-unlocker/
├── DerailValley-SaveUnlocker.html   # BUILT output (offline copy) — do not hand-edit; regenerate with the build
├── public/index.html                # BUILT output (web root for Dokku static deploy) — committed
├── build.js                         # inlines src/ into the template -> root HTML + public/index.html
├── .static                         # marker file for the Dokku static buildpack detection
├── .buildpacks                     # pins dokku/heroku-buildpack-nginx (prevents nodejs buildpack detection)
├── src/
│   ├── template.html                # page shell + CSS; contains /*__CORE__*/ and /*__APP__*/ placeholders
│   ├── dv-core.js                   # crypto (PasswordDeriveBytes + AES-256-CBC via Web Crypto), PAKY
│   │                                # container parse/pack, .save & userData.json patching, ZIP writer.
│   │                                # UMD: window.DVCore in browser, module.exports in Node
│   └── app.js                       # DOM/UI wiring: drop zone, file/folder pickers, results, downloads
├── test/
│   └── test-core.js                 # self-contained Node tests (synthetic fixtures + .NET vectors + ZIP check)
├── docs/
│   └── how-it-works.md              # reverse-engineering notes: save format, crypto, unlock fields, ID lists
├── package.json                     # npm run build / npm test (no dependencies to install)
└── README.md
```

## Commands

```bash
npm run build    # == node build.js  -> regenerates DerailValley-SaveUnlocker.html and public/index.html
npm test         # == node test/test-core.js   (Node >= 18, nothing to npm install)
```

The hosted copy is deployed to Dokku (`dokku@dokku.re-cycledair.com:derail-valley-unlocker`) with
the static buildpack (`dokku/heroku-buildpack-nginx`). The one-time server setting is
`dokku config:set derail-valley-unlocker NGINX_ROOT=public`; deploys are `git push dokku main`.
The static buildpack serves committed files only (no build step), so both generated HTML files
must be committed. See the Hosting section in `README.md`.

## Rules for changes

- **Edit `src/`, never the built HTML.** After any change: `npm run build && npm test` must pass,
  and commit both generated files (`DerailValley-SaveUnlocker.html` and `public/index.html`).
- **No dependencies, no bundler, no framework** in `src/`. Vanilla JS only, so the output stays one file.
- **Offline build stays network-free; hosted analytics only on production.** The privacy guarantee
  (save files never leave the browser) is a core feature. Only `public/index.html` may contain
  analytics, and only behind an exact-origin check for
  `https://derail-valley-unlocker.re-cycledair.com`; `DerailValley-SaveUnlocker.html` must
  contain none.
- The crypto in `src/dv-core.js` must match the game byte-for-byte. Reference vectors for the key
  derivation live in `test/test-core.js` (generated with .NET's `PasswordDeriveBytes`). If the game
  updates its save format, change `dv-core.js`, the vectors, and `docs/how-it-works.md` together.
- Never commit real user save files, `userData.json`, or anything containing a profile `Signature`.
  Tests must use synthetic fixtures only.
- `build.js` refuses to inline a source file containing `</script` or `<!--`, so the built page can't
  be broken by source content.

## Background

The unlock data, container format and crypto were reverse-engineered from the game's own managed
assemblies (`DerailValley_Data/Managed/*.dll`, decompiled with ilspycmd) and `resources.assets`.
See `docs/how-it-works.md` for the full write-up.
