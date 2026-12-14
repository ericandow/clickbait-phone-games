/* Pixel Sift: drawing, sand animation and drag input. Rules live in logic.js (window.PS). */
(function () {
  'use strict';

  var STORE_KEY = 'pixel-sift-v1';
  var K = PS.K;
  var TICK_MS = 22;                 // sand steps about 45 times a second
  var SHADE = [0.88, 1, 1.1, 0.95];  // per-grain tint so the sand sparkles

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var pic = document.createElement('canvas');   // the picture at 1 grain = 1 pixel, scaled up when drawn
  var pctx = pic.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };

  var save = loadSave();
  var levelNum = save.current || 1;
  var level, st, L, undoStack, moves, drag, hint, overlayShown, won, rgba, imgData;
  var vis = {};          // block id -> drawn position (slides toward the real one)
  var fx = [];           // vanishing blocks
  var bits = [];         // grains flying into blocks
  var simOn = false, simAcc = 0, lastNow = 0;

  function loadSave() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || { current: 1, best: 0, stars: {} }; }
    catch (e) { return { current: 1, best: 0, stars: {} }; }
  }
  function writeSave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
  }

  function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function shadeHex(h, f) {
    var c = hexRgb(h).map(function (v) { return Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f))); });
    return 'rgb(' + c.join(',') + ')';
  }
  function luminance(h) { var c = hexRgb(h); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }

  /* ---------------- Level setup ---------------- */

  function startLevel(n) {
    levelNum = n;
    save.current = n;
    writeSave();
    level = PS.generateLevel(n);
    st = PS.newState(level);
    pic.width = level.IW; pic.height = level.IH;
    imgData = pctx.createImageData(level.IW, level.IH);
    // RGBA per grain value (colour * 4 + shade + 1).
    rgba = new Uint32Array(level.palette.length * 4 + 1);
    var view = new Uint8Array(rgba.buffer);
    level.palette.forEach(function (hex, c) {
      var base = hexRgb(hex);
      for (var s = 0; s < 4; s++) {
        var f = SHADE[s], i = ((c << 2) | s) + 1;
        for (var k = 0; k < 3; k++) view[i * 4 + k] = Math.max(0, Math.min(255, Math.round(f > 1 ? base[k] + (255 - base[k]) * (f - 1) : base[k] * f)));
        view[i * 4 + 3] = 255;
      }
    });
    undoStack = [];
    moves = 0;
    drag = null;
    hint = null;
    won = false;
    fx = []; bits = [];
    vis = {};
    st.blocks.forEach(function (b) { vis[b.id] = { x: b.x, y: b.y }; });
    hideOverlay();
    layout();
    updateHud();
    wakeSim();
  }

  /* ---------------- Layout ---------------- */

  function layout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rect = canvas.getBoundingClientRect();
    var W = rect.width, H = rect.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var pad = 10, gap = 6;
    var rowsTall = level.BH + level.IH / K;
    var cell = Math.floor(Math.min((W - pad * 2) / level.BW, (H - pad * 2 - gap) / rowsTall) * K) / K;
    var bw = cell * level.BW, picH = cell * level.IH / K, bh = cell * level.BH;
    var x0 = Math.round((W - bw) / 2), y0 = Math.round((H - picH - gap - bh) / 2);
    L = { W: W, H: H, cell: cell, x0: x0, picY: y0, picH: picH, boardY: y0 + picH + gap, bw: bw, bh: bh, grain: cell / K };
    requestDraw();
  }

  /* ---------------- Simulation ---------------- */

  function wakeSim() { simOn = true; requestDraw(); }

  function stepSim() {
    var r = PS.tick(st);
    if (!r) { simOn = false; return; }
    r.taken.forEach(function (t, i) {
      if (bits.length > 260 || i % 2) return;            // only show some of them; it reads as a stream anyway
      var b = t.block, top = topCell(b);
      bits.push({ x: t.x + 0.5, y: t.y + 0.5, tx: (b.x + top[0] + 0.5) * K, ty: level.IH + (b.y + top[1] + 0.5) * K, v: t.v, t0: lastNow });
    });
    r.gone.forEach(function (b) {
      fx.push({ b: b, x: vis[b.id] ? vis[b.id].x : b.x, y: vis[b.id] ? vis[b.id].y : b.y, t0: lastNow });
      delete vis[b.id];
      if (drag && drag.id === b.id) drag = null;
      buzz(15);
    });
    if (r.gone.length) updateHud();
    if (!won && r.taken.length && PS.isWon(st)) { won = true; setTimeout(win, 700); }
  }
  function topCell(b) {
    var best = b.cells[0];
    b.cells.forEach(function (c) { if (c[1] < best[1]) best = c; });
    return best;
  }

  /* ---------------- Input ---------------- */

  function boardCell(px, py) {
    return { x: Math.floor((px - L.x0) / L.cell), y: Math.floor((py - L.boardY) / L.cell) };
  }
  function blockAt(cx, cy) {
    for (var i = 0; i < st.blocks.length; i++) {
      var b = st.blocks[i];
      for (var j = 0; j < b.cells.length; j++) if (b.x + b.cells[j][0] === cx && b.y + b.cells[j][1] === cy) return b;
    }
    return null;
  }
  function localPoint(ev) {
    var r = canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  function onDown(ev) {
    if (overlayShown || won || drag) return;
    var p = localPoint(ev), c = boardCell(p.x, p.y), b = blockAt(c.x, c.y);
    if (!b) return;
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    drag = { id: b.id, pid: ev.pointerId, gx: c.x - b.x, gy: c.y - b.y, snap: PS.cloneState(st), moved: false };
    hint = null;
    buzz(6);
    requestDraw();
  }
  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.pid) return;
    ev.preventDefault();
    var b = PS.blockById(st, drag.id);
    if (!b) { drag = null; return; }
    var p = localPoint(ev);
    var tx = Math.floor((p.x - L.x0) / L.cell) - drag.gx, ty = Math.floor((p.y - L.boardY) / L.cell) - drag.gy;
    // Slide one cell at a time toward the finger, along the longer axis first, until blocked.
    var occ = PS.occupancy(st), changed = false;
    for (var guard = 0; guard < 24 && (b.x !== tx || b.y !== ty); guard++) {
      var dx = Math.sign(tx - b.x), dy = Math.sign(ty - b.y), tries = Math.abs(tx - b.x) >= Math.abs(ty - b.y) ? [[dx, 0], [0, dy]] : [[0, dy], [dx, 0]];
      var stepped = false;
      for (var k = 0; k < 2 && !stepped; k++) {
        var sx = tries[k][0], sy = tries[k][1];
        if (!sx && !sy) continue;
        if (PS.fits(st, occ, b, b.x + sx, b.y + sy)) { moveTo(b, b.x + sx, b.y + sy, occ); stepped = true; changed = true; }
      }
      if (!stepped) break;
    }
    if (changed) {
      if (!drag.moved) { drag.moved = true; undoStack.push(drag.snap); moves++; updateHud(); }
      wakeSim();
    }
  }
  function moveTo(b, x, y, occ) {
    b.cells.forEach(function (c) { occ[(b.y + c[1]) * st.BW + b.x + c[0]] = 0; });
    b.x = x; b.y = y;
    b.cells.forEach(function (c) { occ[(b.y + c[1]) * st.BW + b.x + c[0]] = b.id + 1; });
  }
  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.pid) return;
    drag = null;
    requestDraw();
  }

  function undo() {
    if (!undoStack.length || overlayShown || won) return;
    st = undoStack.pop();
    drag = null; hint = null; bits = []; fx = [];
    st.blocks.forEach(function (b) { vis[b.id] = vis[b.id] || { x: b.x, y: b.y }; });
    updateHud();
    wakeSim();
  }

  function hintMove() {
    var s = PS.cloneState(st);
    PS.settle(s);
    var m = PS.bestDirect(s), first = m ? [m.id, m.x, m.y] : null;
    if (!first) { var path = PS.unjam(s, 4000); if (path) first = path[0]; }
    return first;
  }
  function showHint() {
    if (overlayShown || won) return;
    var first = hintMove();
    if (first) { hint = { id: first[0], x: first[1], y: first[2], t0: performance.now() }; requestDraw(); }
    else showOverlay('No hint found', '<p>The hint helper can\'t find a way forward from here. Try Undo or Restart.</p>',
      [{ label: 'OK', primary: true, action: hideOverlay }]);
  }

  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }

  /* ---------------- Drawing ---------------- */

  function rr(path, x, y, w, h, r) {
    path.moveTo(x + r, y); path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r);
    path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r);
    path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y); path.closePath();
  }

  function draw(now) {
    var c = L.cell;
    ctx.clearRect(0, 0, L.W, L.H);

    // Frame behind picture and board.
    var frame = new Path2D();
    rr(frame, L.x0 - 8, L.picY - 8, L.bw + 16, L.picH + L.bh + 22, 14);
    ctx.fillStyle = '#3c4260'; ctx.fill(frame);

    // Picture: write grains into an ImageData, then scale it up crisply.
    var g = st.grid, out = new Uint32Array(imgData.data.buffer);
    for (var i = 0; i < g.length; i++) out[i] = g[i] ? rgba[g[i]] : 0;
    pctx.putImageData(imgData, 0, 0);
    ctx.fillStyle = '#262a3a'; ctx.fillRect(L.x0, L.picY, L.bw, L.picH);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(pic, L.x0, L.picY, L.bw, L.picH);

    // Board cells; the top row is the intake row.
    var cells = new Path2D(), intake = new Path2D();
    for (var by = 0; by < level.BH; by++) for (var bx = 0; bx < level.BW; bx++)
      rr(by === 0 ? intake : cells, L.x0 + bx * c + 2, L.boardY + by * c + 2, c - 4, c - 4, 6);
    ctx.fillStyle = '#4a5170'; ctx.fill(cells);
    ctx.fillStyle = '#5c6890'; ctx.fill(intake);
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    var chev = new Path2D();
    for (var cx = 0; cx < level.BW; cx++) {
      var mx = L.x0 + (cx + 0.5) * c, my = L.boardY + c * 0.5;
      chev.moveTo(mx - c * 0.14, my - c * 0.08); chev.lineTo(mx, my + c * 0.08); chev.lineTo(mx + c * 0.14, my - c * 0.08);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(chev);

    // Hint ghost.
    if (hint) {
      var hb = PS.blockById(st, hint.id);
      if (hb) {
        var pulse = 0.45 + 0.35 * Math.sin((now - hint.t0) / 180);
        ctx.globalAlpha = pulse;
        var gp = blockPath(hb, hint.x, hint.y, 0);
        ctx.setLineDash([6, 5]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(gp); ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      } else hint = null;
    }

    // Blocks (the one being dragged last, on top).
    var order = st.blocks.slice().sort(function (a, b) { return (drag && a.id === drag.id) - (drag && b.id === drag.id); });
    order.forEach(function (b) { drawBlock(b, vis[b.id].x, vis[b.id].y, 1, 1, hint && hint.id === b.id ? now : 0); });

    // Finished blocks pop and fade.
    fx = fx.filter(function (f) {
      var t = (now - f.t0) / 380;
      if (t >= 1) return false;
      drawBlock(f.b, f.x, f.y, 1 - t, 1 + t * 0.25, 0, true);
      return true;
    });

    // Grains flying into blocks.
    var gpx = L.grain;
    bits = bits.filter(function (p) {
      var t = (now - p.t0) / 170;
      if (t >= 1) return false;
      if (t < 0) t = 0;
      var x = p.x + (p.tx - p.x) * t, y = p.y + (p.ty - p.y) * t * t;
      var col = new Uint8Array(new Uint32Array([rgba[p.v]]).buffer);
      ctx.fillStyle = 'rgb(' + col[0] + ',' + col[1] + ',' + col[2] + ')';
      ctx.fillRect(L.x0 + x * gpx - gpx * 0.6, L.picY + y * gpx - gpx * 0.6, gpx * 1.2, gpx * 1.2);
      return true;
    });
  }

  // Outline of a block's cells as one rounded shape.
  function blockPath(b, x, y, inset) {
    var c = L.cell, p = new Path2D(), m = 3 + inset;
    b.cells.forEach(function (cl) {
      var has = function (dx, dy) { return b.cells.some(function (o) { return o[0] === cl[0] + dx && o[1] === cl[1] + dy; }); };
      var l = has(-1, 0) ? 0 : m, r = has(1, 0) ? 0 : m, t = has(0, -1) ? 0 : m, bt = has(0, 1) ? 0 : m;
      var px = L.x0 + (x + cl[0]) * c, py = L.boardY + (y + cl[1]) * c;
      p.rect(px + l, py + t, c - l - r, c - t - bt);
    });
    return p;
  }

  function drawBlock(b, x, y, alpha, scale, hintNow, popping) {
    var col = level.palette[b.color], c = L.cell;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (scale !== 1) {
      var cx = L.x0 + (x + 0.5) * c, cy = L.boardY + (y + 0.5) * c;
      ctx.translate(cx, cy); ctx.scale(scale, scale); ctx.translate(-cx, -cy);
    }
    var lifted = drag && drag.id === b.id;
    var body = blockPath(b, x, y, 0);
    ctx.save(); ctx.translate(0, lifted ? 6 : 3); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fill(body); ctx.restore();
    if (lifted) ctx.translate(0, -2);
    ctx.fillStyle = col; ctx.fill(body);
    ctx.lineWidth = 2; ctx.strokeStyle = shadeHex(col, 0.7); ctx.stroke(body);
    // Inner well, filling up from the bottom as the block drinks.
    var well = blockPath(b, x, y, c * 0.12);
    ctx.fillStyle = shadeHex(col, luminance(col) > 0.8 ? 0.78 : 0.55); ctx.fill(well);
    var frac = popping ? 1 : (b.cap - b.rem) / b.cap;
    var minY = 9, maxY = -9;
    b.cells.forEach(function (cl) { minY = Math.min(minY, cl[1]); maxY = Math.max(maxY, cl[1]); });
    var top = L.boardY + (y + minY) * c + c * 0.15, bot = L.boardY + (y + maxY + 1) * c - c * 0.15;
    if (frac > 0) {
      ctx.save(); ctx.clip(well);
      ctx.fillStyle = shadeHex(col, 1.12);
      var h = (bot - top) * frac;
      ctx.fillRect(L.x0 + x * c - c, bot - h, c * 6, h + 2);
      ctx.restore();
    }
    ctx.lineWidth = 1.5; ctx.strokeStyle = shadeHex(col, 0.45); ctx.stroke(well);
    // Percent label in the lowest, right-most cell.
    var lab = b.cells[0];
    b.cells.forEach(function (cl) { if (cl[1] > lab[1] || (cl[1] === lab[1] && cl[0] > lab[0])) lab = cl; });
    ctx.font = '800 ' + Math.round(c * 0.26) + 'px system-ui, sans-serif';
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    var tx = L.x0 + (x + lab[0] + 1) * c - c * 0.16, ty = L.boardY + (y + lab[1] + 1) * c - c * 0.17;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.45)';
    var txt = Math.floor(frac * 100) + '%';
    ctx.strokeText(txt, tx, ty); ctx.fillStyle = '#fff'; ctx.fillText(txt, tx, ty);
    if (hintNow) {
      ctx.globalAlpha = 0.5 + 0.4 * Math.sin(hintNow / 180);
      ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(body);
    }
    ctx.restore();
  }

  /* ---------------- HUD and overlays ---------------- */

  function updateHud() {
    $('level').textContent = 'Level ' + levelNum;
    $('left').textContent = 'Moves ' + moves + ' · Par ' + level.par;
    $('undo').disabled = !undoStack.length;
    $('prev').disabled = levelNum <= 1;
    $('next').disabled = levelNum > (save.best || 0);
  }

  function starsFor(m, par) { return m <= par ? 3 : m <= Math.ceil(par * 1.4) ? 2 : 1; }

  function win() {
    updateHud();
    var stars = starsFor(moves, level.par);
    save.best = Math.max(save.best || 0, levelNum);
    save.stars = save.stars || {};
    save.stars[levelNum] = Math.max(save.stars[levelNum] || 0, stars);
    writeSave();
    buzz([20, 40, 20]);
    showOverlay('Picture cleared!',
      '<p class="stars">' + '★★★'.slice(0, stars) + '<span>' + '★★★'.slice(stars) + '</span></p>' +
      '<p>Level ' + levelNum + ' done in ' + moves + ' moves (par ' + level.par + ').</p>', [
        { label: 'Replay', action: function () { startLevel(levelNum); } },
        { label: 'Next level', primary: true, action: function () { startLevel(levelNum + 1); } }
      ]);
  }

  function help() {
    showOverlay('How to play',
      '<p>The picture on top is made of coloured <b>sand</b>. Drag the blocks around the board below.</p>' +
      '<p>A block in the <b>top row</b> of the board drinks sand of its own colour from the bottom of the picture right above it, and the rest of the sand falls down to fill the gap.</p>' +
      '<p>A block that reaches <b>100%</b> disappears. Clear all the sand to finish the level.</p>' +
      '<p>Each drag is a move. Beat the par for 3 stars. Stuck? Tap Hint, or Undo.</p>',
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

  $('undo').addEventListener('click', undo);
  $('hint').addEventListener('click', showHint);
  $('restart').addEventListener('click', function () { startLevel(levelNum); });
  $('prev').addEventListener('click', function () { if (levelNum > 1) startLevel(levelNum - 1); });
  $('next').addEventListener('click', function () { if (levelNum <= (save.best || 0)) startLevel(levelNum + 1); });
  $('help').addEventListener('click', help);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  window.addEventListener('resize', function () { if (level) layout(); });

  /* ---------------- Frame loop: runs only while something moves ---------------- */

  var frameQueued = false, lastHintFrame = 0;
  function requestDraw() {
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(frame);
  }
  function slideVis() {
    var moving = false;
    st.blocks.forEach(function (b) {
      var v = vis[b.id] || (vis[b.id] = { x: b.x, y: b.y });
      var dx = b.x - v.x, dy = b.y - v.y;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) { v.x = b.x; v.y = b.y; return; }
      v.x += dx * 0.45; v.y += dy * 0.45; moving = true;
    });
    return moving;
  }
  function frame(now) {
    frameQueued = false;
    var dt = lastNow ? Math.min(now - lastNow, 100) : 16;
    lastNow = now;
    if (simOn && !overlayShown) {
      simAcc += dt;
      for (var n = 0; simAcc >= TICK_MS && n < 4 && simOn; n++) { simAcc -= TICK_MS; stepSim(); }
      if (n === 4) simAcc = 0;
    } else simAcc = 0;
    if (overlayShown) { lastNow = 0; return; }
    var sliding = slideVis();
    var busy = simOn || sliding || fx.length || bits.length || drag;
    // The hint pulse is the only idle animation; 20 fps is plenty for it.
    if (busy || !hint || now - lastHintFrame >= 50) { draw(now); if (!busy) lastHintFrame = now; }
    if (busy || hint) requestDraw(); else lastNow = 0;
  }

  // Debug/test hook: lets automated tests drive the game.
  window.__pixelSift = {
    get state() { return st; },
    get level() { return level; },
    get moves() { return moves; },
    get busy() { return simOn || !!drag || fx.length > 0; },
    get won() { return won; },
    // Page point at the centre of board cell (x, y).
    cellPoint: function (x, y) {
      var r = canvas.getBoundingClientRect();
      return { x: r.left + L.x0 + (x + 0.5) * L.cell, y: r.top + L.boardY + (y + 0.5) * L.cell };
    },
    // Cells (anchor positions) a drag of block id passes through to reach (x, y).
    pathTo: function (id, x, y) {
      var b = PS.blockById(st, id), occ = PS.occupancy(st), prev = {}, q = [[b.x, b.y]];
      prev[b.x + ',' + b.y] = null;
      for (var h = 0; h < q.length; h++) {
        var p = q[h];
        if (p[0] === x && p[1] === y) break;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          var nx = p[0] + d[0], ny = p[1] + d[1], k = nx + ',' + ny;
          if (!(k in prev) && PS.fits(st, occ, b, nx, ny)) { prev[k] = p; q.push([nx, ny]); }
        });
      }
      var out = [], cur = [x, y];
      while (cur) { out.unshift(cur); cur = prev[cur[0] + ',' + cur[1]]; }
      return { grab: b.cells[0], path: out };
    },
    hintMove: hintMove,
    start: startLevel
  };

  startLevel(levelNum);
  if (!save.seenHelp) help();
  requestDraw();
})();
