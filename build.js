// Builds the single-file webapp: inlines src/dv-core.js and src/app.js into
// src/template.html and writes the built HTML in two places:
//   - DerailValley-SaveUnlocker.html at the repo root (offline download)
//   - public/index.html (web root for the Dokku static buildpack deploy)
// Usage: node build.js   (or: npm run build)
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const template = fs.readFileSync(path.join(ROOT, 'src', 'template.html'), 'utf8');
const core = fs.readFileSync(path.join(ROOT, 'src', 'dv-core.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');

const CORE_TAG = '/*__CORE__*/';
const APP_TAG = '/*__APP__*/';

if (!template.includes(CORE_TAG) || !template.includes(APP_TAG)) {
  throw new Error('template.html is missing the ' + CORE_TAG + ' / ' + APP_TAG + ' placeholders');
}
for (const [label, src] of [['dv-core.js', core], ['app.js', app]]) {
  if (src.includes('</' + 'script') || src.includes('<!--')) {
    throw new Error(label + ' contains content that would break inlining into <script>');
  }
}

const out = template
  .replace(CORE_TAG, () => core)
  .replace(APP_TAG, () => app);

const OUT = path.join(ROOT, 'DerailValley-SaveUnlocker.html');
fs.writeFileSync(OUT, out);
console.log('wrote ' + OUT + ' (' + out.length + ' bytes)');

const PUBLIC_OUT = path.join(ROOT, 'public', 'index.html');
fs.mkdirSync(path.dirname(PUBLIC_OUT), { recursive: true });
fs.writeFileSync(PUBLIC_OUT, out);
console.log('wrote ' + PUBLIC_OUT + ' (' + out.length + ' bytes)');
