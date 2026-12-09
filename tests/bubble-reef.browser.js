// Plays Bubble Reef levels in a headless phone-sized Chrome by tapping the solver's solution.
// Needs Playwright. Serve the repo first (e.g. `npx http-server -p 8123 .`), then:
//   node tests/bubble-reef.browser.js [baseUrl] [screenshotDir]
const { chromium, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.argv[2] || 'http://localhost:8123';
const shots = process.argv[3] || '.';

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(base + '/games/bubble-reef/index.html');
  await page.waitForTimeout(500);
  await page.screenshot({ path: shots + '/help.png' });
  await page.click('#ov-buttons button');
  let failed = 0;
  const tap = async (b, i) => {
    const pt = await page.evaluate(([b, i]) => window.__bubbleReef.fishPoint(b, i), [b, i]);
    await page.touchscreen.tap(pt.x, pt.y);
  };
  const idle = () => page.waitForFunction(() => !window.__bubbleReef.busy, null, { timeout: 20000 });
  for (const n of [1, 12]) {
    await page.evaluate((n) => window.__bubbleReef.start(n), n);
    await page.waitForTimeout(300);
    await page.screenshot({ path: shots + `/l${n}-start.png` });
    const sol = await page.evaluate(() => window.__bubbleReef.level.solution);
    for (let m = 0; m < sol.length; m++) {
      await tap(sol[m][0], sol[m][1]);
      if (m % 3 === 2) await idle();
      if (m === Math.floor(sol.length * 0.4)) { await idle(); await page.screenshot({ path: shots + `/l${n}-mid.png` }); }
    }
    await idle();
    await page.waitForTimeout(300);
    const hidden = await page.evaluate(() => document.getElementById('overlay').hidden);
    const title = hidden ? '(no overlay)' : await page.textContent('#ov-title');
    const count = await page.textContent('#count');
    console.log('level', n, '->', title, count);
    if (title !== 'Reef sorted!') failed++;
    await page.screenshot({ path: shots + `/l${n}-end.png` });
  }
  // Undo, hint and losing.
  await page.evaluate(() => window.__bubbleReef.start(8));
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => JSON.stringify(window.__bubbleReef.state));
  const first = await page.evaluate(() => window.__bubbleReef.level.solution[0]);
  await tap(first[0], first[1]);
  await idle();
  await page.click('#undo');
  const after = await page.evaluate(() => JSON.stringify(window.__bubbleReef.state));
  console.log('undo restores state:', before === after);
  if (before !== after) failed++;
  await page.click('#hint');
  const hinted = await page.$$eval('.fish.hint', (els) => els.length);
  console.log('hint highlights a fish:', hinted === 1);
  if (hinted !== 1) failed++;
  // Fill the tray on purpose: keep tapping fish no bowl wants.
  for (let k = 0; k < 10; k++) {
    const mv = await page.evaluate(() => {
      const R = window.__bubbleReef, s = R.state;
      const v = BR.visibleFish(s).find((f) => BR.bowlFor(s, f.type) < 0);
      return v ? [v.b, v.i] : null;
    });
    if (!mv) break;
    await tap(mv[0], mv[1]);
    await idle();
    if (!(await page.evaluate(() => document.getElementById('overlay').hidden))) break;
  }
  await page.waitForTimeout(200);
  const lost = await page.textContent('#ov-title');
  console.log('full tray ->', lost);
  await page.screenshot({ path: shots + '/lost.png' });
  if (lost !== 'Tray full') failed++;
  if (errs.length) { console.log('page errors:', errs); failed++; }
  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : 'Browser checks passed');
  process.exit(failed ? 1 : 0);
})();
