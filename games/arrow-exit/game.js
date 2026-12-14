/* Arrow Exit: rendering, animation and touch input. Rules live in logic.js (window.AX). */
(function () {
  'use strict';

  var COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#8ce99a', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];
  var STORE_KEY = 'arrow-exit-v1';
  var DIRS = AX.DIRS;

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };

  var save = loadSave();
  var levelNum = save.current || 1;
  var level, arrows, L, anims, flash, hint, hearts, released, overlayShown, done;

  function loadSave() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || { current: 1, best: 0, stars: {} }; }
    catch (e) { return { current: 1, best: 0, stars: {} }; }
  }
  function writeSave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
  }

  /* ---------------- Layout ---------------- */

  function layout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var W = rect.width, H = rect.height, pad = 14;
    var cs = Math.floor(Math.min((W - pad * 2) / level.cols, (H - pad * 2) / level.rows, 64));
    L = { W: W, H: H, cs: cs, ox: Math.round((W - cs * level.cols) / 2), oy: Math.round((H - cs * level.rows) / 2) };
    requestDraw();
  }
  function px(c) { return [L.ox + (c[0] + 0.5) * L.cs, L.oy + (c[1] + 0.5) * L.cs]; }

  /* ---------------- Game flow ---------------- */

  function startLevel(n) {
    levelNum = n;
    save.current = n;
    writeSave();
    level = AX.generateLevel(n);
    arrows = AX.cloneArrows(level.arrows);
    anims = [];
    flash = {};
    hint = null;
    hearts = level.hearts;
    released = 0;
    done = false;
    hideOverlay();
    layout();
    updateHud();
  }

  function arrowAt(x, y) {
    var g = AX.occupancy(level, arrows);
    var fx = (x - L.ox) / L.cs, fy = (y - L.oy) / L.cs;
    var cx = Math.floor(fx), cy = Math.floor(fy), best = -1, bestD = 0.75;   // forgive near misses
    for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
      var gx = cx + dx, gy = cy + dy;
      if (gx < 0 || gy < 0 || gx >= level.cols || gy >= level.rows) continue;
      var id = g[gy * level.cols + gx];
      if (id < 0) continue;
      var d = Math.hypot(fx - gx - 0.5, fy - gy - 0.5);
      if (d < bestD || (dx === 0 && dy === 0)) { if (dx === 0 && dy === 0) return id; bestD = d; best = id; }
    }
    return best;
  }

  function onTap(ev) {
    ev.preventDefault();
    if (overlayShown || done) return;
    var rect = canvas.getBoundingClientRect();
    var pt = ev.changedTouches ? ev.changedTouches[0] : ev;
    tapArrow(arrowAt(pt.clientX - rect.left, pt.clientY - rect.top));
  }

  function byId(id) { for (var i = 0; i < arrows.length; i++) if (arrows[i].id === id) return arrows[i]; return null; }

  function tapArrow(id) {
    var a = byId(id);
    if (!a || hearts <= 0) return;
    if (anims.some(function (m) { return m.id === id; })) return;   // already bumping
    var now = performance.now(), b = AX.blocker(level, AX.occupancy(level, arrows), a);
    var d = DIRS[AX.headDir(a)], h = a.cells[a.cells.length - 1], path = a.cells.slice(), n = a.cells.length;
    if (!b) {
      // Slide all the way off the board, body following the head.
      var extra = AX.rayCells(level, a).length + n + 1;
      for (var k = 1; k <= extra; k++) path.push([h[0] + d[0] * k, h[1] + d[1] * k]);
      anims.push({ id: id, kind: 'out', arrow: a, path: path, dist: extra, t0: now, dur: 160 + extra * 28 });
      arrows = arrows.filter(function (x) { return x !== a; });
      released++;
      if (hint && hint.id === id) hint = null;
      buzz(10);
      if (!arrows.length) { done = true; setTimeout(win, 160 + extra * 28 + 250); }
    } else {
      // Bump: nudge forward into the blocker and spring back. Costs a heart.
      for (var j = 1; j <= b.steps + 1; j++) path.push([h[0] + d[0] * j, h[1] + d[1] * j]);
      var dist = b.steps + 0.32;
      anims.push({ id: id, kind: 'bump', arrow: a, path: path, dist: dist, t0: now, dur: 220 + b.steps * 50 });
      flash[b.id] = now + (110 + b.steps * 25);
      hearts--;
      buzz([30, 40, 30]);
      if (hearts <= 0) { done = true; setTimeout(lose, 700); }
    }
    updateHud();
    requestDraw();
  }

  function showHint() {
    if (overlayShown || done) return;
    var free = AX.freeArrows(level, arrows);
    if (free.length) { hint = { id: free[Math.floor(Math.random() * free.length)], t0: performance.now() }; requestDraw(); }
  }

  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }

  /* ---------------- Drawing ---------------- */

  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }

  // Point at a fractional position along a path of cells.
  function along(path, t) {
    var i = Math.min(Math.floor(t), path.length - 2), f = t - i;
    var a = px(path[i]), b = px(path[i + 1]);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }

  // Draws an arrow occupying path positions [s, s + len - 1].
  function drawArrow(path, len, s, color, glow, red) {
    var cs = L.cs, end = s + len - 1, pts = [along(path, s)];
    for (var i = Math.floor(s) + 1; i < end; i++) pts.push(px(path[i]));
    var tip = along(path, end);
    var prev = pts.length ? pts[pts.length - 1] : tip;
    if (Math.abs(prev[0] - tip[0]) + Math.abs(prev[1] - tip[1]) < 0.01) prev = along(path, Math.max(0, end - 1));
    var dx = tip[0] - prev[0], dy = tip[1] - prev[1], m = Math.hypot(dx, dy) || 1;
    dx /= m; dy /= m;
    pts.push([tip[0] - dx * cs * 0.05, tip[1] - dy * cs * 0.05]);

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    var line = function (w, style) {
      ctx.strokeStyle = style; ctx.lineWidth = w;
      ctx.beginPath();
      pts.forEach(function (p, k) { ctx[k ? 'lineTo' : 'moveTo'](p[0], p[1]); });
      ctx.stroke();
    };
    var head = function (grow, style) {
      var hl = cs * 0.42 + grow, hw = cs * 0.34 + grow, bx = tip[0] - dx * cs * 0.12, by = tip[1] - dy * cs * 0.12;
      ctx.fillStyle = style;
      ctx.beginPath();
      ctx.moveTo(bx + dx * hl, by + dy * hl);
      ctx.lineTo(bx - dy * hw, by + dx * hw);
      ctx.lineTo(bx + dy * hw, by - dx * hw);
      ctx.closePath();
      ctx.fill();
    };
    if (glow) { line(cs * 0.62, glow); head(cs * 0.16, glow); }
    if (red) { line(cs * 0.44, red); head(cs * 0.09, red); }
    line(cs * 0.3, 'rgba(0,0,0,0.28)');
    line(cs * 0.24, color);
    head(cs * 0.03, 'rgba(0,0,0,0.28)');
    head(0, color);
    // Small tail dot so the start of an arrow reads clearly.
    var t0 = pts[0];
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(t0[0], t0[1], cs * 0.06, 0, Math.PI * 2); ctx.fill();
  }

  function draw(now) {
    var cs = L.cs, bw = cs * level.cols, bh = cs * level.rows;
    ctx.clearRect(0, 0, L.W, L.H);
    ctx.fillStyle = '#313d4a';
    rr(L.ox - 6, L.oy - 6, bw + 12, bh + 12, 14); ctx.fill();

    // Dots on empty cells.
    var g = AX.occupancy(level, arrows), dots = new Path2D();
    for (var y = 0; y < level.rows; y++) for (var x = 0; x < level.cols; x++) {
      if (g[y * level.cols + x] >= 0) continue;
      var p = px([x, y]);
      dots.moveTo(p[0] + cs * 0.05, p[1]); dots.arc(p[0], p[1], cs * 0.05, 0, Math.PI * 2);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill(dots);

    ctx.save();
    ctx.beginPath(); ctx.rect(L.ox - 4, L.oy - 4, bw + 8, bh + 8); ctx.clip();   // arrows vanish through the board's edge
    var moving = {};
    anims.forEach(function (m) { moving[m.id] = true; });
    var pulse = hint ? 0.35 + 0.3 * Math.sin((now - hint.t0) / 160) : 0;
    arrows.forEach(function (a) {
      if (moving[a.id]) return;
      var red = flash[a.id] && now >= flash[a.id] && now - flash[a.id] < 420 ? 'rgba(255,60,60,0.85)' : null;
      var glow = hint && hint.id === a.id ? 'rgba(255,255,255,' + pulse.toFixed(2) + ')' : null;
      drawArrow(a.cells, a.cells.length, 0, COLORS[a.color], glow, red);
    });
    anims = anims.filter(function (m) {
      var t = clamp01((now - m.t0) / m.dur), s;
      if (m.kind === 'out') s = m.dist * (0.35 * t + 0.65 * t * t);          // speeds up as it leaves
      else s = m.dist * Math.sin(Math.PI * t);                                // out and back
      drawArrow(m.path, m.arrow.cells.length, s, COLORS[m.arrow.color], null, null);
      return t < 1;
    });
    ctx.restore();
  }

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------------- HUD and overlays ---------------- */

  function updateHud() {
    $('level').textContent = 'Level ' + levelNum;
    $('left').textContent = arrows.length + ' left';
    $('hearts').innerHTML = '❤️'.repeat(Math.max(0, hearts)) + '<span>' + '🖤'.repeat(level.hearts - Math.max(0, hearts)) + '</span>';
    $('prev').disabled = levelNum <= 1;
    $('next').disabled = levelNum > (save.best || 0);
  }

  function win() {
    var stars = Math.max(1, hearts);
    save.best = Math.max(save.best || 0, levelNum);
    save.stars = save.stars || {};
    save.stars[levelNum] = Math.max(save.stars[levelNum] || 0, stars);
    writeSave();
    updateHud();
    buzz([20, 40, 20]);
    showOverlay('Board cleared!',
      '<p class="stars">' + '★★★'.slice(0, stars) + '<span>' + '★★★'.slice(stars) + '</span></p>' +
      '<p>Level ' + levelNum + ': ' + released + ' arrows out, ' + (level.hearts - hearts) + ' bump' + (level.hearts - hearts === 1 ? '' : 's') + '.</p>', [
        { label: 'Replay', action: function () { startLevel(levelNum); } },
        { label: 'Next level', primary: true, action: function () { startLevel(levelNum + 1); } }
      ]);
  }

  function lose() {
    showOverlay('Out of hearts',
      '<p>Three arrows bumped into others. Look for arrows with a clear line to the edge, and try again.</p>',
      [{ label: 'Try again', primary: true, action: function () { startLevel(levelNum); } }]);
  }

  function help() {
    showOverlay('How to play',
      '<p>Tap an arrow to send it flying the way its head points. Its body follows its own winding path.</p>' +
      '<p>It only gets out if nothing is in the way between its head and the edge of the board. Clearing one arrow can free up others, so pick your order.</p>' +
      '<p>Tap a blocked arrow and it <b>bumps</b>, costing a heart. Lose all 3 and the level restarts. Hearts left = stars. Stuck? Tap Hint.</p>',
      [{ label: 'Play', primary: true, action: function () { save.seenHelp = true; writeSave(); hideOverlay(); } }]);
  }

  function showOverlay(title, body, buttons) {
    overlayShown = true;
    $('ov-title').textContent = title;
    $('ov-body').innerHTML = body;
    var box = $('ov-buttons');
    box.innerHTML = '';
    buttons.forEach(function (b) {
      var el = document.createElement('button');
      el.textContent = b.label;
      if (b.primary) el.className = 'primary';
      el.addEventListener('click', b.action);
      box.appendChild(el);
    });
    $('overlay').hidden = false;
  }
  function hideOverlay() { overlayShown = false; $('overlay').hidden = true; requestDraw(); }

  $('hint').addEventListener('click', showHint);
  $('restart').addEventListener('click', function () { startLevel(levelNum); });
  $('prev').addEventListener('click', function () { if (levelNum > 1) startLevel(levelNum - 1); });
  $('next').addEventListener('click', function () { if (levelNum <= (save.best || 0)) startLevel(levelNum + 1); });
  $('help').addEventListener('click', help);
  canvas.addEventListener('touchstart', onTap, { passive: false });
  canvas.addEventListener('mousedown', function (e) { if (!e.sourceCapabilities || !e.sourceCapabilities.firesTouchEvents) onTap(e); });
  window.addEventListener('resize', function () { if (arrows) layout(); });

  // Draw only when something changed or is moving; the hint pulse runs at 20 fps.
  var frameQueued = false, lastHintFrame = 0;
  function requestDraw() {
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(frame);
  }
  function busy(now) {
    var live = anims.length > 0;
    for (var k in flash) { if (now - flash[k] < 420) live = true; else delete flash[k]; }
    return live;
  }
  function frame(now) {
    frameQueued = false;
    if (overlayShown) return;
    var hintOnly = hint && !busy(now);
    if (!hintOnly || now - lastHintFrame >= 50) {
      draw(now);
      if (hintOnly) lastHintFrame = now;
    }
    if (busy(now) || hint) requestDraw();
  }

  // Debug/test hook: lets automated tests drive the game.
  window.__arrows = {
    get arrows() { return arrows; },
    get level() { return level; },
    get hearts() { return hearts; },
    get busy() { return anims.length > 0; },
    free: function () { return AX.freeArrows(level, arrows); },
    blocked: function () { var f = AX.freeArrows(level, arrows); return arrows.map(function (a) { return a.id; }).filter(function (id) { return f.indexOf(id) < 0; }); },
    arrowPoint: function (id) {
      var a = byId(id), rect = canvas.getBoundingClientRect(), p = px(a.cells[0]);
      return { x: rect.left + p[0], y: rect.top + p[1] };
    },
    start: startLevel
  };

  startLevel(levelNum);
  if (!save.seenHelp) help();
  requestDraw();
})();
