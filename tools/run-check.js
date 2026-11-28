// Run mode: the solver must finish every circuit and a set of random seeds without any parts,
// and the same seed must always give the same course. Screenshots of Run land in shots/run/.
// Usage: node tools/run-check.js [seeds]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const SEEDS = +(process.argv[2] || 12), OUT = path.join(__dirname, '..', 'shots', 'run');
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + path.join(__dirname, '..', 'index.html')); await p.waitForTimeout(300);
  let bad = 0;
  const lv = await p.evaluate(() => VD.LEVELS.map((L, i) => { const c = VD.courseFor('level', i), r = VD.runSolve(c, 600000); return { i, name: L.name, ok: r.ok, pct: Math.round(100 * (r.ok ? 1 : r.best / c.finish)), nodes: r.nodes, secs: Math.round(c.finish / c.secs[0].speed) }; }));
  for (const r of lv) { console.log('circuit ' + String(r.i + 1).padStart(2) + ' ' + r.name.padEnd(14) + (r.ok ? 'solvable' : 'STUCK at ' + r.pct + '%') + '  ~' + r.secs + ' s  (' + r.nodes + ' nodes)'); if (!r.ok) bad++; }
  const sd = await p.evaluate(n => { const out = []; for (let k = 0; k < n; k++) { const seed = VD.hash('check' + k), c = VD.courseFor('seed', seed), r = VD.runSolve(c, 900000); out.push({ code: VD.seedCode(seed), ok: r.ok, pct: Math.round(100 * (r.ok ? 1 : r.best / c.finish)) }); } return out; }, SEEDS);
  for (const r of sd) { if (!r.ok) { bad++; console.log('seed ' + r.code + ' STUCK at ' + r.pct + '%'); } }
  console.log('seeds solvable: ' + sd.filter(r => r.ok).length + ' / ' + sd.length);
  const same = await p.evaluate(() => { const a = JSON.stringify(VD.courseFor('seed', 12345).objs), c = JSON.stringify(VD.courseFor('seed', 12345).objs); return a === c && VD.parseSeed(VD.seedCode(12345)) === 12345 && VD.parseSeed('  vd-' + VD.seedCode(777).slice(3).toLowerCase()) === 777; });
  console.log('seed codes round-trip and courses repeat:', same);
  // screenshots: an invulnerable spark rides each kind of course
  const shots = [['level', 0, 'flashlight', 2.5], ['level', 7, 'arduino', 6], ['level', 10, 'tesla', 9], ['seed', 4242, 'seeded', 4]];
  for (const [kind, arg, name, t] of shots) {
    await p.evaluate(([k, a]) => { VD.startRun(k, a); VD.RS.rotOk = true; VD.RS.rotWait = false; document.getElementById('rotate').hidden = true; }, [kind, arg]);
    const t0 = Date.now();
    while (Date.now() - t0 < t * 1000) { await p.evaluate(() => { VD.RS.st.inv = 9; const st = VD.RS.st, near = VD.RS.course.objs.find(o => o.x > st.x && o.x < st.x + 60 && (o.t === 'pin' || o.t === 'block')); VD.setHeld(!!near || st.fly && st.y > 140); }); await p.waitForTimeout(60); }
    await p.evaluate(() => { VD.RS.st.inv = 0; }); await p.screenshot({ path: path.join(OUT, name + '.png') });
  }
  await p.evaluate(() => { VD.startRun('seed', 4242); VD.RS.rotOk = true; VD.RS.rotWait = false; VD.RS.st.x = VD.RS.course.objs.find(o => o.t === 'sect').x - 5; VD.RS.st.oi = 0; });
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, 'drawer.png') });
  await p.evaluate(() => { const b = document.querySelector('#drawerCards .card'); b && b.click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { VD.showMenu(); }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(OUT, 'menu.png') });
  console.log('errors:', errs.length ? errs : 'none');
  await b.close(); if (bad || errs.length || !same) process.exit(1);
})();
