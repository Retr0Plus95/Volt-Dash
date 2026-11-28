// Every level: the bot plays it (up to TRIES runs) and must be able to finish it; screenshots of each level's
// start screen and board land in shots/levels/. Usage: node tools/levels-check.js [tries]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const TRIES = +(process.argv[2] || 4), OUT = path.join(__dirname, '..', 'shots', 'levels');
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, '..', 'index.html')); await p.waitForTimeout(400);
  await p.evaluate(() => VD.showLevels()); await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(OUT, '00-select.png') });
  const n = await p.evaluate(() => VD.LEVELS.length), rows = [];
  for (let i = 0; i < n; i++) {
    const name = await p.evaluate(i => VD.LEVELS[i].name, i), tag = String(i + 1).padStart(2, '0');
    let won = false, scores = [];
    for (let t = 0; t < TRIES && !won; t++) {
      await p.evaluate(i => { window.__bot = false; VD.start('level', i); }, i);
      if (t === 0) { await p.waitForTimeout(1500); await p.screenshot({ path: path.join(OUT, tag + '-start.png') }); }
      await p.evaluate(() => { window.__bot = true; VD.pulse(); });
      let shot = t > 0;
      for (let k = 0; k < 600; k++) {
        await p.waitForTimeout(200);
        const st = await p.evaluate(() => ({ s: VD.G.state, sc: VD.G.score, tgt: VD.G.level.target }));
        if (!shot && st.sc >= st.tgt * 0.45) { shot = true; await p.screenshot({ path: path.join(OUT, tag + '-play.png') }); }
        if (st.s === 'won') { won = true; await p.waitForTimeout(1500); if (i === 0) await p.screenshot({ path: path.join(OUT, '00-win.png') }); break; }
        if (st.s === 'dead') break;
      }
      scores.push(await p.evaluate(() => VD.G.score + (VD.G.state === 'won' ? ' won' : '')));
    }
    rows.push(tag + ' ' + name.padEnd(14) + (won ? 'WON  ' : 'lost ') + scores.join(', '));
  }
  console.log(rows.join('\n'));
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})();
