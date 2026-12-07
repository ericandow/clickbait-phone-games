// Drives Harvest Hustle in a headless phone-sized Chrome with a touch-drag joystick.
// Serve the repo first (e.g. `npx http-server -p 8123 .`), then:
//   node tests/harvest-hustle.browser.js [baseUrl] [screenshotDir]
const { chromium, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.argv[2] || 'http://localhost:8123';
const shots = process.argv[3] || '.';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(base + '/games/harvest-hustle/index.html');
  await page.waitForTimeout(600);
  await page.screenshot({ path: shots + '/help.png' });
  await page.click('#ov-buttons button');

  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  // Hold the joystick pointed at a world point until the farmer gets there.
  async function walkTo(wx, wy, maxMs = 8000) {
    const ox = 195, oy = 600;
    await touch('touchStart', ox, oy);
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      const p = await page.evaluate(() => ({ x: __harvest.state.p.x, y: __harvest.state.p.y }));
      const dx = wx - p.x, dy = wy - p.y, d = Math.hypot(dx, dy);
      if (d < 0.25) break;
      await touch('touchMove', ox + dx / d * 50, oy + dy / d * 50);
      await page.waitForTimeout(50);
    }
    await touch('touchEnd');
  }
  const st = () => page.evaluate(() => { const s = __harvest.state; return { carry: s.p.carry.length, shelf: s.shelf.length, cash: s.cash, money: s.money, lv: s.lv, carrots: s.fields[1].open }; });

  // Harvest a lap of wheat.
  for (const [x, y] of [[2, 17.5], [7, 17.5], [7, 18.5], [2, 18.5], [2, 19.5], [7, 19.5]]) await walkTo(x, y);
  await page.screenshot({ path: shots + '/harvesting.png' });
  let a = await st();
  console.log('after harvest', a);
  await walkTo(10, 22.6);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shots + '/stand.png' });
  let b = await st();
  console.log('after drop', b);
  await page.waitForTimeout(6000);
  await walkTo(13, 22.8); await walkTo(14.1, 24.6);
  await page.waitForTimeout(800);
  const c = await st();
  console.log('after cash', c);

  // Give money and buy the basket by standing still; stepping on briefly must not buy.
  await page.evaluate(() => __harvest.give(100));
  await walkTo(13, 22.8); await walkTo(7.2, 22.8); await walkTo(2.4, 23.4);
  await walkTo(2.4, 24.4); await walkTo(2.4, 23.4);
  const brief = await st();
  await walkTo(2.4, 24.4);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: shots + '/paying.png' });
  await page.waitForTimeout(2500);
  const d = await st();
  console.log('brief step basket', brief.lv.basket, '-> after standing', d.lv.basket, 'money', d.money.toFixed(1));

  // Clear the carrot plot by standing in it.
  await walkTo(7.2, 22.8); await walkTo(13, 21.5); await walkTo(15.5, 19);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: shots + '/unlocking.png' });
  await page.waitForTimeout(9000);
  const e = await st();
  console.log('carrots open', e.carrots);

  // Late-game look: a farm with workers.
  await page.evaluate(() => {
    const s = __harvest.state;
    s.money = 5000;
    for (let i = 0; i < 4; i++) s.fields[i].open = true;
  });
  await walkTo(10, 11.7, 6000); await page.waitForTimeout(3500);
  await walkTo(6, 15.5, 6000); await walkTo(2.9, 15.0); await page.waitForTimeout(3000);
  await walkTo(2.9, 22.0, 6000); await page.waitForTimeout(3000);
  await walkTo(10, 17.9, 6000); await page.waitForTimeout(3000);
  await page.waitForTimeout(8000);
  await walkTo(10, 15.5, 6000);
  await page.screenshot({ path: shots + '/workers.png' });
  const f = await page.evaluate(() => { const s = __harvest.state; return { barn: s.lv.barn, hand0: s.lv.hand0, hand1: s.lv.hand1, hauler: s.lv.hauler, barnStore: s.barn.length }; });
  console.log('late', f);

  let failed = 0;
  if (a.carry < 6) { console.log('FAIL: harvest'); failed++; }
  if (b.carry !== 0) { console.log('FAIL: drop'); failed++; }
  if (c.money <= 0) { console.log('FAIL: cash pickup'); failed++; }
  if (brief.lv.basket !== 0 || d.lv.basket !== 1) { console.log('FAIL: pad buying'); failed++; }
  if (!e.carrots) { console.log('FAIL: unlock'); failed++; }
  if (!f.barn || !f.hand0 || !f.hauler) { console.log('FAIL: late game buys'); failed++; }
  if (errs.length) { console.log('ERRORS', errs); failed++; }
  await browser.close();
  console.log(failed ? 'FAIL' : 'PASS');
  process.exit(failed ? 1 : 0);
})();
