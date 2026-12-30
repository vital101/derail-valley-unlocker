// Builds the single-file webapp: inlines src/dv-core.js and src/app.js into
// src/template.html and writes the built HTML in two places:
//   - DerailValley-SaveUnlocker.html at the repo root (offline download, no analytics)
//   - public/index.html (Dokku static buildpack deploy, analytics only on the production origin)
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

// Injected only into public/index.html (never the offline copy), and the
// runtime origin check ensures the hosted file cannot phone home anywhere
// except the production deployment.
const ANALYTICS = `<script>
(function () {
  if (location.origin !== 'https://derail-valley-unlocker.re-cycledair.com') return;
  var websiteId = 'bf4e4bb0-29b0-46cf-91e6-f1d9f9e830da';
  [
    'https://umami-analytics.re-cycledair.com/script.js',
    'https://umami-analytics.re-cycledair.com/recorder.js'
  ].forEach(function (src) {
    var s = document.createElement('script');
    s.defer = true;
    s.async = false;
    s.src = src;
    s.setAttribute('data-website-id', websiteId);
    document.head.appendChild(s);
  });
})();
</script>
`;

const BODY_END = '</body>';
if (out.split(BODY_END).length !== 2) {
  throw new Error('template.html must contain exactly one ' + BODY_END + ' tag');
}
const publicOut = out.replace(BODY_END, () => ANALYTICS + BODY_END);

const OUT = path.join(ROOT, 'DerailValley-SaveUnlocker.html');
fs.writeFileSync(OUT, out);
console.log('wrote ' + OUT + ' (' + out.length + ' bytes)');

const PUBLIC_OUT = path.join(ROOT, 'public', 'index.html');
fs.mkdirSync(path.dirname(PUBLIC_OUT), { recursive: true });
fs.writeFileSync(PUBLIC_OUT, publicOut);
console.log('wrote ' + PUBLIC_OUT + ' (' + publicOut.length + ' bytes)');
