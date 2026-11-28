// Bug hunt: clicks random visible buttons, taps and holds at random, resizes the window, pauses,
// types hostile seeds and plants hostile saved data, on phone and desktop sizes.
// Fails on any page error, or if markup from input or storage ends up in the page.
// Usage: node tools/fuzz.js [seconds]
const { chromium } = require('playwright');
const path = require('path');
const SECS = +(process.argv[2] || 90);
const HOSTILE = {
  'voltdash.progress': '{"unlocked":"<b>9</b>","best":{"0":"<img src=x onerror=alert(1)>","__proto__":{"a":1}}}',
  'voltdash.runprog': '[1,2,3]', 'voltdash.catalogue': '{"x":1}', 'voltdash.seen': 'null', 'voltdash.endless': '"<script>x</script>"',
  'voltdash.muted': '"yes"'
};
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }]) {
    const p = await b.newPage({ viewport: vp });
    p.on('pageerror', e => errs.push(vp.width + 'x' + vp.height + ': ' + e.message));
    p.on('dialog', d => { errs.push('a dialog opened: ' + d.message()); d.dismiss(); });
    await p.goto('file://' + path.join(__dirname, '..', 'index.html')); await p.waitForTimeout(300);
    let seed = 12345 + vp.width; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const t0 = Date.now(); let actions = 0;
    while (Date.now() - t0 < SECS * 1000 / 3) {
      const r = rnd(); actions++;
      if (r < 0.35) { const btns = await p.$$('button:visible'); if (btns.length) await btns[Math.floor(rnd() * btns.length)].click({ timeout: 500 }).catch(() => {}); }
      else if (r < 0.75) { await p.mouse.move(vp.width * rnd(), vp.height * rnd()); await p.mouse.down(); await p.waitForTimeout(20 + rnd() * 250); await p.mouse.up(); }
      else if (r < 0.85) await p.keyboard.press(['Space', 'Escape', 'KeyM', 'Enter', 'KeyP'][Math.floor(rnd() * 5)]);
      else if (r < 0.89) await p.setViewportSize({ width: 320 + Math.floor(rnd() * 1000), height: 320 + Math.floor(rnd() * 600) });
      else if (r < 0.92) await p.evaluate(() => { const i = document.getElementById('seedInput'); if (i) i.value = '<img src=x onerror=alert(1)>' + Math.random(); });
      else if (r < 0.95) await p.evaluate(h => { try { for (const k in h) localStorage.setItem(k, h[k]); } catch (e) {} }, HOSTILE);
      else await p.waitForTimeout(300 + rnd() * 900);
    }
    const injected = await p.evaluate(() => document.querySelectorAll('#ui img, #ui script').length);
    if (injected) errs.push('markup from input or storage ended up in the page');
    console.log(vp.width + 'x' + vp.height + ': ' + actions + ' actions');
    await p.close();
  }
  console.log('errors:', errs.length ? [...new Set(errs)] : 'none');
  await b.close(); if (errs.length) process.exit(1);
})();
