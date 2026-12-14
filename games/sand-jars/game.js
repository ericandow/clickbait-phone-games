/* Sand Jars: rendering, animation and touch input. Rules live in logic.js (window.SJ). */
(function () {
  'use strict';

  // Ten sand colours, each with a symbol so the game works without telling colours apart.
  var SAND = ['#e8504a', '#f39237', '#f2cf4a', '#a3cf3e', '#2fa36b', '#2bb5b8', '#3d7be0', '#8a5bd6', '#f07ab0', '#efe3c8'];
  var SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star', 'plus', 'hex', 'ring', 'cross', 'bar'];
  var STORE_KEY = 'sand-jars-v1';
  var CAP = SJ.CAP;
  var POUR_MS = 520;

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };

  var save = loadSave();
  var levelNum = save.current || 1;
  var level, jars, L, selected, undoStack, moves, anim, hint, overlayShown, sealFx, shake, won, solved;

  function loadSave() {
    var s;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { /* corrupt save */ }
    s = s || { current: 1, best: 0, stars: {} };
    s.stars = s.stars || {};
    s.done = s.done || {};          // level -> { moves, par, stars, jars }: the finished board, kept until reset
    return s;
  }
  function writeSave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
  }

  /* ---------------- Layout ---------------- */

  // Jar proportions, in jar widths.
  var JAR_H = 2.05, LAYER_H = 0.42, GAP_X = 0.32, GAP_Y = 0.55;

  function layout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);   // 3x screens cost 2.25x the pixels for no visible gain
    var rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var W = rect.width, H = rect.height, n = jars.length;
    // Pick the column count that gives the biggest jars.
    var best = null;
    for (var cols = 3; cols <= 12; cols++) {
      var rows = Math.ceil(n / cols);
      var w = Math.min((W - 12) / (cols * (1 + GAP_X)), (H - 12) / (rows * (JAR_H + GAP_Y) + 0.3), 90);
      if (!best || w > best.w) best = { w: w, cols: cols, rows: rows };
    }
    var o = { W: W, H: H, w: best.w, cols: best.cols, rows: best.rows };
    o.cellW = o.w * (1 + GAP_X);
    o.cellH = o.w * (JAR_H + GAP_Y);
    o.top = Math.max(6, (H - o.rows * o.cellH) / 2 + o.w * 0.35);
    o.pos = [];
    for (var i = 0; i < n; i++) {
      var r = Math.floor(i / o.cols), c = i % o.cols;
      var inRow = Math.min(o.cols, n - r * o.cols);   // centre a short last row
      var left = (W - inRow * o.cellW) / 2;
      o.pos.push({ x: left + (c + 0.5) * o.cellW, y: o.top + r * o.cellH + o.w * JAR_H });
    }
    L = o;
    requestDraw();
  }

  /* ---------------- Game flow ---------------- */

  function startLevel(n) {
    levelNum = n;
    save.current = n;
    writeSave();
    level = SJ.generateLevel(n);
    solved = completedRecord(n);
    jars = solved ? SJ.cloneJars(solved.jars) : SJ.cloneJars(level.jars);
    selected = -1;
    undoStack = [];
    moves = solved ? solved.moves || 0 : 0;
    anim = null;
    hint = null;
    won = !!solved;                 // a finished level stays finished until the player resets it
    sealFx = {};
    shake = {};
    hideOverlay();
    layout();
    updateHud();
  }

  // The saved finished board for level n, or null if it hasn't been solved (or was reset).
  function completedRecord(n) {
    var d = save.done[n];
    if (d && d.jars && d.jars.length === level.jars.length && SJ.isWon(d.jars)) return d;
    if (save.stars[n] && !d) {
      // Solved before boards were saved: rebuild a sealed board from the level's sand.
      return { jars: sealedBoard(level.jars), stars: save.stars[n], moves: null, par: level.par };
    }
    return null;
  }

  function sealedBoard(start) {
    var count = {}, out = [];
    start.forEach(function (j) { j.forEach(function (c) { count[c] = (count[c] || 0) + 1; }); });
    Object.keys(count).forEach(function (c) {
      for (var k = 0; k < count[c] / CAP; k++) { var jar = []; for (var m = 0; m < CAP; m++) jar.push(+c); out.push(jar); }
    });
    while (out.length < start.length) out.push([]);
    return out;
  }

  function resetLevel() {
    delete save.done[levelNum];
    delete save.stars[levelNum];   // else the pre-save fallback would rebuild a solved board
    writeSave();
    startLevel(levelNum);
  }

  function confirmReset() {
    if (!solved) { startLevel(levelNum); return; }
    showOverlay('Reset level ' + levelNum + '?',
      '<p>This clears your finished board and score so you can play it again from the start.</p>', [
        { label: 'Cancel', action: hideOverlay },
        { label: 'Reset', primary: true, action: resetLevel }
      ]);
  }

  function jarAt(x, y) {
    for (var i = 0; i < jars.length; i++) {
      var p = L.pos[i];
      if (Math.abs(x - p.x) <= L.cellW / 2 && y <= p.y + L.w * 0.3 && y >= p.y - L.w * (JAR_H + 0.45)) return i;
    }
    return -1;
  }

  function onTap(ev) {
    ev.preventDefault();
    if (overlayShown || won) return;
    if (anim) finishAnim();
    var rect = canvas.getBoundingClientRect();
    var pt = ev.changedTouches ? ev.changedTouches[0] : ev;
    tapJar(jarAt(pt.clientX - rect.left, pt.clientY - rect.top));
    requestDraw();
  }

  function tapJar(i) {
    if (i < 0) { selected = -1; return; }
    var now = performance.now();
    if (selected < 0) {
      if (!jars[i].length || SJ.isSealed(jars[i])) { shake[i] = now; buzz(20); return; }
      selected = i;
      buzz(8);
      return;
    }
    if (i === selected) { selected = -1; return; }
    var k = SJ.pourAmount(jars, selected, i);
    if (!k) {
      // Full or sealed target: shake it, and pick it up instead if it can be poured from.
      shake[i] = now; buzz(20);
      selected = jars[i].length && !SJ.isSealed(jars[i]) ? i : -1;
      return;
    }
    undoStack.push(SJ.cloneJars(jars));
    var color = jars[selected][jars[selected].length - 1];
    var fromLen = jars[selected].length, toLen = jars[i].length;
    SJ.pour(jars, selected, i);
    moves++;
    hint = null;
    anim = { a: selected, b: i, k: k, color: color, fromLen: fromLen, toLen: toLen, t0: now };
    selected = -1;
    buzz(12);
    updateHud();
  }

  function finishAnim() {
    if (!anim) return;
    var b = anim.b;
    anim = null;
    if (SJ.isSealed(jars[b])) { sealFx[b] = performance.now(); buzz([10, 30, 10]); }
    if (SJ.isWon(jars) && !won) { won = true; setTimeout(win, 650); }
  }

  function undo() {
    if (!undoStack.length || overlayShown || won) return;
    if (anim) finishAnim();
    if (won) return;
    jars = undoStack.pop();
    moves++;            // undoing still counts as a move
    selected = -1;
    hint = null;
    updateHud();
    requestDraw();
  }

  function showHint() {
    if (overlayShown || won) return;
    if (anim) finishAnim();
    var sol = SJ.solve(jars, 3000);
    if (sol && sol.length) { hint = { a: sol[0][0], b: sol[0][1], t0: performance.now() }; selected = -1; requestDraw(); }
    else showOverlay('No hint found', '<p>The hint helper couldn\'t find a way out from here. Try a few undos, or restart.</p>',
      [{ label: 'OK', primary: true, action: hideOverlay }]);
  }

  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }

  /* ---------------- Drawing ---------------- */

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }

  function draw(now) {
    ctx.clearRect(0, 0, L.W, L.H);
    var p = anim ? clamp01((now - anim.t0) / POUR_MS) : 0;
    if (anim && p >= 1) { finishAnim(); p = 0; }

    for (var i = 0; i < jars.length; i++) {
      if (anim && i === anim.a) continue;               // drawn last, on top
      var pos = L.pos[i], dx = 0, dy = 0;
      if (shake[i] && now - shake[i] < 300) dx = Math.sin((now - shake[i]) / 22) * L.w * 0.08 * (1 - (now - shake[i]) / 300);
      if (i === selected) dy = -L.w * 0.45;
      var layers = layersOf(i, p);
      drawJar(pos.x + dx, pos.y + dy, 0, layers, i, now);
    }
    if (anim) drawPour(p, now);
    if (hint && !anim) drawHint(now);
  }

  // Sand in a jar as [{color, amount}], bottom first. During a pour the moving layer is split between the two jars.
  function layersOf(i, p) {
    var j = jars[i], out = [];
    var amounts = j.map(function (c) { return { color: c, amount: 1 }; });
    if (anim) {
      var f = clamp01((p - 0.3) / 0.45);               // share of the pour that has landed
      if (i === anim.b) {
        for (var m = anim.toLen; m < j.length; m++) amounts[m].amount = f;
      } else if (i === anim.a) {
        for (var q = 0; q < anim.k; q++) amounts.push({ color: anim.color, amount: 1 - f });
      }
    }
    amounts.forEach(function (l) { if (l.amount > 0.001) out.push(l); });
    return out;
  }

  function drawPour(p, now) {
    var a = anim.a, from = L.pos[a], to = L.pos[anim.b], w = L.w, h = w * JAR_H;
    // Source jar glides up beside the target, tips its mouth over it, pours, and glides back.
    // side = which side of the target the jar's body sits on (+1 right, -1 left).
    var side = to.x >= from.x ? -1 : 1;
    if (to.x + 2.3 * w > L.W) side = -1;
    if (to.x - 2.3 * w < 0) side = 1;
    var full = -side * 1.95;                             // tilt at full pour
    var lipX = to.x + side * w * 0.12, lipY = to.y - h - w * 0.35;
    var tx = lipX - h * Math.sin(full), ty = lipY + h * Math.cos(full);
    var move = p < 0.25 ? easeInOut(p / 0.25) : p > 0.8 ? 1 - easeInOut((p - 0.8) / 0.2) : 1;
    var x = from.x + (tx - from.x) * move, y = from.y + (ty - from.y) * move;
    var tilt = full * move;
    if (p > 0.25 && p < 0.8) {
      // Stream of sand from the lip down into the target jar.
      var landY = to.y - w * (0.08 + LAYER_H * Math.min(CAP, anim.toLen + anim.k * clamp01((p - 0.3) / 0.45)));
      var sw = w * 0.16 * Math.sin(Math.PI * clamp01((p - 0.25) / 0.55));
      ctx.fillStyle = SAND[anim.color];
      ctx.beginPath();
      ctx.moveTo(lipX - sw / 2, lipY);
      ctx.quadraticCurveTo(to.x, lipY, to.x - sw / 2, landY);
      ctx.lineTo(to.x + sw / 2, landY);
      ctx.quadraticCurveTo(to.x + sw, lipY, lipX + sw / 2, lipY);
      ctx.closePath();
      ctx.fill();
      // a few falling grains
      for (var g = 0; g < 6; g++) {
        var gt = ((now / 260) + g / 6) % 1;
        ctx.fillRect(to.x + Math.sin(g * 7.1) * sw * 1.4, lipY + (landY - lipY) * gt, 2, 2);
      }
    }
    drawJar(x, y, tilt, layersOf(a, p), a, now);
  }

  function drawHint(now) {
    var a = L.pos[hint.a], b = L.pos[hint.b], w = L.w;
    var pulse = 0.5 + 0.5 * Math.sin((now - hint.t0) / 180);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,216,74,' + (0.55 + 0.45 * pulse) + ')';
    [a, b].forEach(function (p) { rr(p.x - w * 0.62, p.y - w * (JAR_H + 0.3), w * 1.24, w * (JAR_H + 0.45), w * 0.25); ctx.stroke(); });
    // arrow from a to b
    var y0 = a.y - w * (JAR_H + 0.4), y1 = b.y - w * (JAR_H + 0.4);
    var midY = Math.min(y0, y1) - w * 0.5;
    ctx.beginPath(); ctx.moveTo(a.x, y0); ctx.quadraticCurveTo((a.x + b.x) / 2, midY, b.x, y1); ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.moveTo(b.x, y1 + 2); ctx.lineTo(b.x - 6, y1 - 8); ctx.lineTo(b.x + 6, y1 - 8); ctx.closePath(); ctx.fill();
  }

  // (x, y) is the bottom centre of the jar; the jar rotates about that point.
  function drawJar(x, y, angle, layers, idx, now) {
    var w = L.w, h = w * JAR_H, bodyW = w, neckW = w * 0.8, r = w * 0.2;
    var sealed = !anim || (idx !== anim.b && idx !== anim.a) ? SJ.isSealed(jars[idx]) : false;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    // shadow
    if (!angle) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath(); ctx.ellipse(0, w * 0.06, w * 0.55, w * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    }
    // glass back
    rr(-bodyW / 2, -h, bodyW, h, r);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();
    // sand, clipped to the inside of the jar
    ctx.save();
    rr(-bodyW / 2 + 2, -h + 2, bodyW - 4, h - 4, r * 0.85);
    ctx.clip();
    var base = -w * 0.08, yy = base;
    layers.forEach(function (l, li) {
      var lh = w * LAYER_H * l.amount;
      var top = yy - lh;
      ctx.fillStyle = SAND[l.color];
      ctx.fillRect(-bodyW / 2, top, bodyW, lh + (li === 0 ? w : 0.5));
      grains(-bodyW / 2, top, bodyW, lh, l.color, idx * 31 + li);
      if (l.amount > 0.6) drawShape(SHAPES[l.color], 0, top + lh / 2, w * 0.085, 'rgba(255,255,255,0.55)', 'rgba(0,0,0,0.25)');
      yy = top;
    });
    // soft top edge of the sand
    if (layers.length) {
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(-bodyW / 2, yy, bodyW, Math.max(1.5, w * 0.03));
    }
    ctx.restore();
    // glass outline and shine
    rr(-bodyW / 2, -h, bodyW, h, r);
    ctx.lineWidth = Math.max(1.5, w * 0.045);
    ctx.strokeStyle = idx === selected ? '#ffd84a' : 'rgba(220,230,255,0.55)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    rr(-bodyW / 2 + w * 0.1, -h + w * 0.25, w * 0.1, h - w * 0.55, w * 0.05); ctx.fill();
    // rim / lid
    if (sealed) {
      var since = sealFx[idx] ? now - sealFx[idx] : 1e9;
      var drop = since < 280 ? (1 - since / 280) * w * 0.8 : 0;
      ctx.fillStyle = '#b07a46';
      rr(-neckW / 2 - w * 0.06, -h - w * 0.24 - drop, neckW + w * 0.12, w * 0.3, w * 0.08); ctx.fill();
      ctx.fillStyle = '#d29a5f';
      rr(-neckW / 2 - w * 0.06, -h - w * 0.24 - drop, neckW + w * 0.12, w * 0.1, w * 0.05); ctx.fill();
      if (since < 900) sparkle(0, -h * 0.55, w, since / 900);
    } else {
      ctx.fillStyle = 'rgba(220,230,255,0.35)';
      rr(-neckW / 2 - w * 0.06, -h - w * 0.06, neckW + w * 0.12, w * 0.12, w * 0.05); ctx.fill();
    }
    ctx.restore();
  }

  // Speckles that make a flat colour read as sand. Fixed per jar/layer so they don't flicker.
  function grains(x, y, w, h, color, seed) {
    if (h < 2) return;
    var n = Math.round(w * h / 28);
    var s = (seed * 9301 + 49297) % 233280;
    // One path per shade, filled once: hundreds of fillRect calls per frame added up fast.
    var dark = new Path2D(), light = new Path2D();
    for (var i = 0; i < n; i++) {
      s = (s * 9301 + 49297) % 233280; var gx = s / 233280;
      s = (s * 9301 + 49297) % 233280; var gy = s / 233280;
      (i % 2 ? dark : light).rect(x + gx * w, y + gy * h, 1.6, 1.6);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fill(dark);
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fill(light);
  }

  function sparkle(x, y, w, t) {
    ctx.strokeStyle = 'rgba(255,240,170,' + (1 - t) + ')';
    ctx.lineWidth = 2;
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4, r0 = w * (0.3 + t * 0.6), r1 = r0 + w * 0.18;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke();
    }
  }

  function drawShape(kind, x, y, r, fill, outline) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    if (kind === 'circle') ctx.arc(x, y, r, 0, Math.PI * 2);
    else if (kind === 'square') ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
    else if (kind === 'triangle') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); }
    else if (kind === 'diamond') { ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.1); ctx.lineTo(x - r, y); }
    else if (kind === 'star') {
      for (var i = 0; i < 10; i++) {
        var a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r * 1.1;
        ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
    } else if (kind === 'plus' || kind === 'cross') {
      ctx.save(); ctx.translate(x, y); if (kind === 'cross') ctx.rotate(Math.PI / 4);
      var t = r * 0.36;
      ctx.rect(-r, -t, 2 * r, 2 * t); ctx.rect(-t, -r, 2 * t, 2 * r);
      ctx.restore();
    } else if (kind === 'ring') {
      ctx.arc(x, y, r, 0, Math.PI * 2); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2, true);
    } else if (kind === 'bar') {
      ctx.rect(x - r * 1.1, y - r * 0.4, r * 2.2, r * 0.8);
    } else {
      for (var j = 0; j < 6; j++) {
        var b = j * Math.PI / 3;
        ctx[j ? 'lineTo' : 'moveTo'](x + Math.cos(b) * r, y + Math.sin(b) * r);
      }
    }
    ctx.closePath();
    if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.fill('evenodd');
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

  function starHtml(n) { return '<span class="mini-stars">' + '★★★'.slice(0, n) + '<span>' + '★★★'.slice(n) + '</span></span>'; }

  function updateHud() {
    $('level').textContent = 'Level ' + levelNum;
    var left = $('left');
    if (solved) {
      left.className = 'stat solved';
      left.innerHTML = '✓' + starHtml(solved.stars) +
        (solved.moves != null ? ' <b>' + solved.moves + '</b> moves · par ' + (solved.par || level.par) : '');
    } else {
      left.className = 'stat';
      left.textContent = 'Moves ' + moves + ' · Par ' + level.par;
    }
    $('restart').textContent = solved ? 'Reset' : 'Restart';
    $('hint').disabled = !!solved;
    $('undo').disabled = !undoStack.length || !!solved;
    $('prev').disabled = levelNum <= 1;
    $('next').disabled = levelNum > (save.best || 0);
  }

  function starsFor(m, par) { return m <= par ? 3 : m <= Math.ceil(par * 1.3) ? 2 : 1; }

  function win() {
    updateHud();
    var stars = starsFor(moves, level.par);
    save.best = Math.max(save.best || 0, levelNum);
    save.stars = save.stars || {};
    save.stars[levelNum] = Math.max(save.stars[levelNum] || 0, stars);
    solved = save.done[levelNum] = { moves: moves, par: level.par, stars: stars, jars: SJ.cloneJars(jars) };
    writeSave();
    updateHud();
    buzz([20, 40, 20]);
    showOverlay('All jars sealed!',
      '<p class="stars">' + '★★★'.slice(0, stars) + '<span>' + '★★★'.slice(stars) + '</span></p>' +
      '<p>Level ' + levelNum + ' done in ' + moves + ' moves (par ' + level.par + ').</p>', [
        { label: 'Replay', action: resetLevel },
        { label: 'Stay', action: hideOverlay },
        { label: 'Next level', primary: true, action: function () { startLevel(levelNum + 1); } }
      ]);
  }

  function help() {
    showOverlay('How to play',
      '<p>Tap a jar to pick it up, then tap another jar to <b>pour</b>. The whole top layer of one colour pours, as much as fits. Sand can go on top of any colour.</p>' +
      '<p>A jar <b>seals itself</b> when all 4 layers are the same colour. Seal every jar to finish the level.</p>' +
      '<p>Undo is unlimited but counts as a move. Beat the par for 3 stars. Stuck? Tap Hint.</p>',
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
  $('restart').addEventListener('click', confirmReset);
  $('prev').addEventListener('click', function () { if (levelNum > 1) startLevel(levelNum - 1); });
  $('next').addEventListener('click', function () { if (levelNum <= (save.best || 0)) startLevel(levelNum + 1); });
  $('help').addEventListener('click', help);
  canvas.addEventListener('touchstart', onTap, { passive: false });
  canvas.addEventListener('mousedown', function (e) { if (!e.sourceCapabilities || !e.sourceCapabilities.firesTouchEvents) onTap(e); });
  window.addEventListener('resize', function () { if (jars) layout(); });

  // Draw only when something changed or is moving. An always-on 60-120 fps loop kept the
  // GPU busy even while the player was just thinking, which is what warmed phones up.
  var frameQueued = false, lastHintFrame = 0;
  function requestDraw() {
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(frame);
  }
  function busyUntil(now) {
    var live = false;
    for (var k in shake) { if (now - shake[k] < 300) live = true; else delete shake[k]; }
    for (var j in sealFx) if (now - sealFx[j] < 900) live = true;
    return live || !!anim;
  }
  function frame(now) {
    frameQueued = false;
    if (overlayShown) return;                              // board is covered: nothing to show
    // The hint pulse is the only idle animation; 20 fps is plenty for a slow glow.
    var hintOnly = hint && !anim && !busyUntil(now);
    if (!hintOnly || now - lastHintFrame >= 50) {
      draw(now);
      if (hintOnly) lastHintFrame = now;
    }
    if (busyUntil(now) || hint) requestDraw();
  }

  // Debug/test hook: lets automated tests drive the game.
  window.__sandJars = {
    get jars() { return jars; },
    get level() { return level; },
    get moves() { return moves; },
    get solved() { return solved; },
    get busy() { return !!anim; },
    jarPoint: function (i) {
      var rect = canvas.getBoundingClientRect(), p = L.pos[i];
      return { x: rect.left + p.x, y: rect.top + p.y - L.w * JAR_H / 2 };
    },
    start: startLevel
  };

  startLevel(levelNum);
  if (!save.seenHelp) help();
  requestDraw();
})();
