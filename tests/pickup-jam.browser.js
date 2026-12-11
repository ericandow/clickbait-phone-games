// Plays a few Pickup Jam levels in a headless phone-sized Chrome by tapping the intended solution.
// Needs Playwright. Serve the repo first (e.g. `npx http-server -p 8123 .`), then:
//   node tests/pickup-jam.browser.js [baseUrl] [screenshotDir]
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
  await page.goto(base + '/games/pickup-jam/index.html');
  await page.waitForTimeout(500);
  await page.screenshot({ path: shots + '/help.png' });
  await page.click('#ov-buttons button');
  let failed = 0;
  for (const n of [1, 2, 9]) {
    await page.evaluate((n) => window.__pickupJam.start(n), n);
    await page.waitForTimeout(300);
    if (n === 9) await page.screenshot({ path: shots + '/l9-start.png' });
    const sol = await page.evaluate(() => window.__pickupJam.level.solution);
    let i = 0;
    for (const id of sol) {
      for (let k = 0; k < 300; k++) {
        // Wait until the curb has settled (cars parked, nobody left who can board) and a bay is free.
        const free = await page.evaluate(() => {
          const s = window.__pickupJam.state;
          return s.bays.some((b) => !b) && s.bays.every((b) => !b || b.arrived) && !window.PJ.canBoard(s);
        });
        if (free) break;
        await page.waitForTimeout(50);
      }
      const pt = await page.evaluate((id) => {
        const c = window.__pickupJam.state.cars[id];
        return window.__pickupJam.tapCell(c.x, c.y);
      }, id);
      await page.touchscreen.tap(pt.x, pt.y);
      i++;
      if (n === 9 && i === 6) { await page.waitForTimeout(200); await page.screenshot({ path: shots + '/l9-mid.png' }); }
    }
    await page.waitForTimeout(4000);
    const hidden = await page.evaluate(() => document.getElementById('overlay').hidden);
    const title = hidden ? '(no overlay)' : await page.textContent('#ov-title');
    console.log('level', n, '->', title);
    if (title !== 'Everyone got a ride!') failed++;
    if (n === 9) await page.screenshot({ path: shots + '/l9-end.png' });
  }
  // A blocked tap should shake, not move the car.
  await page.evaluate(() => window.__pickupJam.start(12));
  await page.waitForTimeout(300);
  const blocked = await page.evaluate(() => {
    const s = window.__pickupJam.state, l = window.__pickupJam.level;
    const c = s.cars.find((c) => window.PJ.blockerOf(l, s.cars, c) !== null);
    return c && { id: c.id, pt: window.__pickupJam.tapCell(c.x, c.y) };
  });
  await page.touchscreen.tap(blocked.pt.x, blocked.pt.y);
  await page.waitForTimeout(100);
  await page.screenshot({ path: shots + '/l12-blocked.png' });
  const stillThere = await page.evaluate((id) => !window.__pickupJam.state.cars[id].gone, blocked.id);
  console.log('blocked car stayed put:', stillThere);
  if (!stillThere) failed++;
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  process.exit(failed || errs.length ? 1 : 0);
})();
