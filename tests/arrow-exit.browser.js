// Plays Arrow Exit levels by tapping in a headless phone-sized browser.
// Serve the repo root first (e.g. `npx http-server -p 8123 .`), then:
//   node tests/arrow-exit.browser.js [baseUrl] [screenshotDir]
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
  await page.goto(base + '/games/arrow-exit/index.html');
  await page.waitForTimeout(500);
  await page.screenshot({ path: shots + '/help.png' });
  await page.click('#ov-buttons button');
  let failed = 0;
  const tap = async (id) => {
    const pt = await page.evaluate((id) => window.__arrows.arrowPoint(id), id);
    await page.touchscreen.tap(pt.x, pt.y);
  };
  for (const n of [1, 12]) {
    await page.evaluate((n) => window.__arrows.start(n), n);
    await page.waitForTimeout(300);
    await page.screenshot({ path: shots + `/l${n}-start.png` });
    let i = 0;
    for (;;) {
      const free = await page.evaluate(() => window.__arrows.free());
      if (!free.length) break;
      await tap(free[0]);
      if (++i === 3) { await page.waitForTimeout(90); await page.screenshot({ path: shots + `/l${n}-flying.png` }); }
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(1500);
    const hidden = await page.evaluate(() => document.getElementById('overlay').hidden);
    const title = hidden ? '(no overlay)' : await page.textContent('#ov-title');
    const hearts = await page.evaluate(() => window.__arrows.hearts);
    console.log('level', n, '->', title, `(${i} taps, ${hearts} hearts)`);
    if (title !== 'Board cleared!' || hearts !== 3) failed++;
    await page.screenshot({ path: shots + `/l${n}-end.png` });
  }
  // Bumping a blocked arrow costs a heart and leaves it on the board; three bumps lose.
  await page.evaluate(() => window.__arrows.start(8));
  await page.waitForTimeout(200);
  const blocked = await page.evaluate(() => window.__arrows.blocked()[0]);
  const before = await page.evaluate(() => window.__arrows.arrows.length);
  await tap(blocked);
  await page.waitForTimeout(120);
  await page.screenshot({ path: shots + '/l8-bump.png' });
  await page.waitForTimeout(600);
  const st = await page.evaluate(() => ({ h: window.__arrows.hearts, n: window.__arrows.arrows.length }));
  console.log('bump costs a heart:', st.h === 2 && st.n === before);
  if (st.h !== 2 || st.n !== before) failed++;
  await page.click('#hint');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shots + '/l8-hint.png' });
  await tap(blocked); await page.waitForTimeout(700); await tap(blocked);
  await page.waitForTimeout(1200);
  const lost = await page.evaluate(() => !document.getElementById('overlay').hidden && document.getElementById('ov-title').textContent);
  console.log('three bumps lose:', lost === 'Out of hearts');
  if (lost !== 'Out of hearts') failed++;
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  process.exit(failed || errs.length ? 1 : 0);
})();
