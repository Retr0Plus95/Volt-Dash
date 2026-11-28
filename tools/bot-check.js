// Headless check: a bot pilot plays Volt Dash in Chromium, screenshots land in shots/.
// Usage: node tools/bot-check.js [runs]   (needs Playwright: npm i -D playwright && npx playwright install chromium)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const RUNS = +(process.argv[2] || 6), OUT = path.join(__dirname, '..', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const url = 'file://' + path.join(__dirname, '..', 'index.html');
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(url); await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(OUT, 'menu.png') });
  const seen = new Set(), res = [];
  for (let i = 0; i < RUNS; i++) {
    await p.evaluate(() => { window.__bot = true; VD.start('endless'); VD.pulse(); });
    for (let s = 0; s < 240; s++) {
      await p.waitForTimeout(250);
      const st = await p.evaluate(() => {
        const G = VD.G, wx = G.cam + 100;
        const near = G.gates.find(g => g.x - wx > 40 && g.x - wx < 200);
        return { state: G.state, score: G.score, near: near && near.type, boost: G.boost > 0, banner: !!G.banner, quiz: !!G.quiz };
      });
      const key = st.near && !seen.has(st.near) && st.near !== 'plain' ? st.near : null;
      if (key) { seen.add(key); await p.screenshot({ path: path.join(OUT, 'gate-' + key + '.png') }); }
      if (st.boost && !seen.has('boost')) { seen.add('boost'); await p.screenshot({ path: path.join(OUT, 'boost.png') }); }
      if (st.state === 'dead') break;
    }
    res.push(await p.evaluate(() => VD.G.score + '/' + VD.G.passed + 'g ' + (VD.G.why || (VD.G.cause && (VD.G.cause.id || VD.G.cause)))));
  }
  await p.waitForTimeout(900); await p.screenshot({ path: path.join(OUT, 'over.png') });
  // the daily board must be the same every time
  const board = async () => { await p.evaluate(() => { VD.start('daily'); VD.pulse(); }); await p.waitForTimeout(150); return p.evaluate(() => VD.G.gates.map(g => g.type + g.c.toFixed(1) + g.top.id).join('|')); };
  const same = (await board()) === (await board());
  console.log('runs (score/gates cause):\n  ' + res.join('\n  '));
  console.log('gate types screenshotted:', [...seen].join(', ') || 'none');
  console.log('daily board repeatable:', same);
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
  if (errs.length || !same) process.exit(1);
})();
