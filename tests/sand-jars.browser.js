// Plays Sand Jars levels in a headless phone-sized Chrome by tapping the solver's solution.
// Needs Playwright. Serve the repo first (e.g. `npx http-server -p 8123 .`), then:
//   node tests/sand-jars.browser.js [baseUrl] [screenshotDir]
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
  await page.goto(base + '/games/sand-jars/index.html');
  await page.waitForTimeout(500);
  await page.screenshot({ path: shots + '/help.png' });
  await page.click('#ov-buttons button');
  let failed = 0;
  const tapJar = async (i) => {
    const pt = await page.evaluate((i) => window.__sandJars.jarPoint(i), i);
    await page.touchscreen.tap(pt.x, pt.y);
  };
  for (const n of [1, 13]) {
    await page.evaluate((n) => window.__sandJars.start(n), n);
    await page.waitForTimeout(300);
    await page.screenshot({ path: shots + `/l${n}-start.png` });
    const sol = await page.evaluate(() => window.__sandJars.level.solution);
    let i = 0;
    for (const [a, b] of sol) {
      await tapJar(a);
      await tapJar(b);
      i++;
      if (i === 4) {
        await page.waitForTimeout(250);   // mid-pour
        await page.screenshot({ path: shots + `/l${n}-pouring.png` });
      }
      if (i === Math.floor(sol.length * 0.6)) { await page.waitForTimeout(700); await page.screenshot({ path: shots + `/l${n}-mid.png` }); }
    }
    await page.waitForTimeout(1500);
    const hidden = await page.evaluate(() => document.getElementById('overlay').hidden);
    const title = hidden ? '(no overlay)' : await page.textContent('#ov-title');
    const moves = await page.evaluate(() => window.__sandJars.moves);
    console.log('level', n, '->', title, `(${moves} moves, ${sol.length} expected)`);
    if (title !== 'All jars sealed!' || moves !== sol.length) failed++;
    await page.screenshot({ path: shots + `/l${n}-end.png` });
  }
  // Undo and hint.
  await page.evaluate(() => window.__sandJars.start(5));
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => JSON.stringify(window.__sandJars.jars));
  const [a, b] = await page.evaluate(() => window.__sandJars.level.solution[0]);
  await tapJar(a); await tapJar(b);
  await page.waitForTimeout(700);
  await page.click('#undo');
  const after = await page.evaluate(() => JSON.stringify(window.__sandJars.jars));
  console.log('undo restores jars:', before === after);
  if (before !== after) failed++;
  await page.click('#hint');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shots + '/l5-hint.png' });
  console.log('page errors:', errs.length ? errs : 'none');
  await browser.close();
  process.exit(failed || errs.length ? 1 : 0);
})();
