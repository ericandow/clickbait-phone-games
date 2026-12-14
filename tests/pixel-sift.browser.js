// Plays Pixel Sift levels in a headless phone-sized Chrome by dragging blocks along the solver's moves.
// Needs Playwright. Serve the repo first (e.g. `npx http-server -p 8123 .`), then:
//   node tests/pixel-sift.browser.js [baseUrl] [screenshotDir]
const { chromium, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.argv[2] || 'http://localhost:8123';
const shots = process.argv[3] || '.';

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const { isMobile, hasTouch, ...phone } = devices['iPhone 13'];   // mouse drags still fire pointer events
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(base + '/games/pixel-sift/index.html');
  await page.waitForTimeout(400);
  await page.screenshot({ path: shots + '/help.png' });
  await page.click('#ov-buttons button');
  const idle = async () => { await page.waitForFunction(() => !window.__pixelSift.busy, null, { timeout: 20000 }); };
  // Drag block `id` to anchor (x, y) through the cells between.
  const dragTo = async (id, x, y) => {
    const { grab, path } = await page.evaluate(([id, x, y]) => window.__pixelSift.pathTo(id, x, y), [id, x, y]);
    const pt = (a) => page.evaluate(([cx, cy]) => window.__pixelSift.cellPoint(cx, cy), [a[0] + grab[0], a[1] + grab[1]]);
    const p0 = await pt(path[0]);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    for (const a of path.slice(1)) { const p = await pt(a); await page.mouse.move(p.x, p.y, { steps: 2 }); }
    await page.mouse.up();
  };
  let failed = 0;
  for (const n of [1, 12]) {
    await page.evaluate((n) => window.__pixelSift.start(n), n);
    await idle();
    await page.screenshot({ path: shots + `/l${n}-start.png` });
    const sol = await page.evaluate(() => window.__pixelSift.level.solution);
    // Real drags can pass through the top row and drink on the way, so the board can drift from the
    // solver's script. Skip moves for blocks that already finished, then let the Hint helper finish.
    for (let i = 0; i < sol.length; i++) {
      const alive = await page.evaluate((id) => !!window.__pixelSift.state.blocks.find((b) => b.id === id), sol[i][0]);
      if (!alive) continue;
      await dragTo(...sol[i]);
      if (i === Math.floor(sol.length / 3)) { await page.waitForTimeout(120); await page.screenshot({ path: shots + `/l${n}-drinking.png` }); }
      await idle();
    }
    for (let k = 0; k < 200 && !(await page.evaluate(() => window.__pixelSift.won)); k++) {
      const h = await page.evaluate(() => window.__pixelSift.hintMove());
      if (!h) break;
      await dragTo(...h);
      await idle();
    }
    await page.waitForTimeout(1200);
    const hidden = await page.evaluate(() => document.getElementById('overlay').hidden);
    const title = hidden ? '(no overlay)' : await page.textContent('#ov-title');
    const moves = await page.evaluate(() => window.__pixelSift.moves);
    console.log('level', n, '->', title, `(${moves} moves, par ${sol.length})`);
    if (title !== 'Picture cleared!' || moves > sol.length * 1.5) failed++;
    await page.screenshot({ path: shots + `/l${n}-end.png` });
  }
  // Undo restores the board, and Hint shows a ghost.
  await page.evaluate(() => window.__pixelSift.start(5));
  await idle();
  const before = await page.evaluate(() => JSON.stringify(window.__pixelSift.state.blocks) + window.__pixelSift.state.grid.join(''));
  const first = await page.evaluate(() => window.__pixelSift.level.solution[0]);
  await dragTo(...first);
  await idle();
  await page.click('#undo');
  await idle();
  const after = await page.evaluate(() => JSON.stringify(window.__pixelSift.state.blocks) + window.__pixelSift.state.grid.join(''));
  console.log('undo restores board:', before === after);
  if (before !== after) failed++;
  await page.click('#hint');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shots + '/hint.png' });
  if (errs.length) { console.log('page errors:', errs); failed++; }
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
