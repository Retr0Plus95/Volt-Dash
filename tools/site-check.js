// Serves dist/ on localhost and checks it the way the website will run it: the content security policy
// blocks nothing, every request stays on the site, the font is the site's own, the offline cache works.
// Usage: node tools/build-site.js && node tools/site-check.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const dist = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain' };
const CSP = fs.readFileSync(path.join(dist, '.htaccess'), 'utf8').match(/Content-Security-Policy "([^"]+)"/)[1].replace(' upgrade-insecure-requests', '');
const server = http.createServer((req, res) => {
  let f = decodeURIComponent(req.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html';
  const file = path.join(dist, path.normalize(f).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}).listen(8765);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 844, height: 390 } }), p = await ctx.newPage();
  const problems = [], requests = [];
  p.on('console', m => { if (m.type() === 'error' || /Content Security Policy|Refused/.test(m.text())) problems.push(m.text()); });
  p.on('pageerror', e => problems.push(e.message));
  p.on('request', r => requests.push(r.url()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(800);
  await p.evaluate(() => VD.startRun('level', 0)); await p.waitForTimeout(1500);
  await p.evaluate(() => VD.showMenu()); await p.evaluate(() => VD.start('endless')); await p.waitForTimeout(800);
  const font = await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 20px "Chakra Petch"'); });
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  await p.reload(); await p.waitForTimeout(500);
  await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(800);
  const offline = await p.evaluate(() => typeof VD === 'object' && !!document.querySelector('#menu'));
  await ctx.setOffline(false);
  const outside = requests.filter(u => !u.startsWith('http://localhost:8765/'));
  console.log('font from the site:', font, '| offline worker active:', sw, '| plays offline:', offline);
  console.log('requests to other sites:', outside.length ? outside : 'none');
  console.log('policy blocks and errors:', problems.length ? problems : 'none');
  await b.close(); server.close();
  if (!font || !sw || !offline || outside.length || problems.length) process.exit(1);
})();
