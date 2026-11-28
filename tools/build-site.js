// Packs exactly the files the website needs into dist/ (git-ignored), stamps the offline cache version
// and checks the page loads nothing from other sites. Usage: node tools/build-site.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist');
const FILES = ['index.html', 'style.css', 'game.js', 'sw.js', 'manifest.webmanifest', '.htaccess', 'robots.txt',
  'fonts/chakra-petch-500.woff2', 'fonts/chakra-petch-600.woff2', 'fonts/chakra-petch-700.woff2', 'fonts/OFL.txt',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
fs.rmSync(out, { recursive: true, force: true });
const h = crypto.createHash('sha256');
for (const f of FILES) { const src = path.join(root, f); h.update(fs.readFileSync(src)); fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.copyFileSync(src, path.join(out, f)); }
const version = h.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'sw.js'), fs.readFileSync(path.join(out, 'sw.js'), 'utf8').replace('__VERSION__', version));
const page = ['index.html', 'style.css', 'game.js'].map(f => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
const outside = (page.match(/\b(?:src|href)\s*=\s*["']https?:\/\/[^"']+/g) || []).concat(page.match(/url\(\s*["']?https?:\/\/[^)]+/g) || []);
if (outside.length) { console.error('The page loads files from other sites:', outside); process.exit(1); }
console.log('dist/ ready: ' + FILES.length + ' files, offline cache version ' + version);
