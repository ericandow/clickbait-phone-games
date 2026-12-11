/* Bubble Reef: rendering, animation and touch input. Rules live in logic.js (window.BR).
 * Everything is DOM + SVG. Motion uses CSS transitions, the Web Animations API and a
 * small bubble simulation that stops itself once the bubbles settle, so an idle board costs nothing.
 */
(function () {
  'use strict';

  var STORE_KEY = 'bubble-reef-v1';
  var PER_BOWL = BR.PER_BOWL;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- Fish art ---------------- */

  // shape: oval | round | tall | long. Each type also has its own pattern, so colour is never the only cue.
  var FISH = [
    { name: 'Sunny',   shape: 'oval',  body: '#ffd23f', fin: '#ffb000', pat: 'band',    pc: '#4b2d14' },
    { name: 'Candy',   shape: 'oval',  body: '#c8283e', fin: '#9e1830', pat: 'stripes', pc: '#ffffff' },
    { name: 'Royal',   shape: 'long',  body: '#2f6fe0', fin: '#ffd23f', pat: 'streak',  pc: '#163a8a' },
    { name: 'Puff',    shape: 'round', body: '#ff7eb6', fin: '#ff5a9e', pat: 'spots',   pc: '#d9437f' },
    { name: 'Lime',    shape: 'oval',  body: '#6fd34a', fin: '#ff8a3d', pat: 'belly',   pc: '#c9f59a' },
    { name: 'Zebra',   shape: 'tall',  body: '#d6eeff', fin: '#1d4f8a', pat: 'stripes', pc: '#1d4f8a' },
    { name: 'Ember',   shape: 'round', body: '#ff8c1a', fin: '#e05a00', pat: 'belly',   pc: '#ffd08a' },
    { name: 'Violet',  shape: 'oval',  body: '#8e5bd6', fin: '#ffd23f', pat: 'half',    pc: '#ffd23f' },
    { name: 'Ink',     shape: 'long',  body: '#253a6b', fin: '#4fa3ff', pat: 'dots',    pc: '#ffffff' },
    { name: 'Mint',    shape: 'tall',  body: '#3fd1c4', fin: '#178f86', pat: 'band',    pc: '#ffffff' }
  ];
  var SHAPE = { oval: [38, 24], round: [32, 29], tall: [30, 30], long: [44, 19] };

  function fishSymbol(t) {
    var f = FISH[t], rx = SHAPE[f.shape][0], ry = SHAPE[f.shape][1];
    var cx = 56, cy = 40, R = cx + rx, id = 'clip' + t;
    var pat = '';
    if (f.pat === 'band') pat = '<rect x="' + (cx - rx * 0.62) + '" y="0" width="' + rx * 0.42 + '" height="80" fill="' + f.pc + '"/>' +
      '<rect x="' + (cx + rx * 0.35) + '" y="0" width="' + rx * 0.2 + '" height="80" fill="' + f.pc + '" opacity=".8"/>';
    else if (f.pat === 'stripes') for (var k = 0; k < 4; k++) pat += '<rect x="' + (cx - rx * 0.55 + k * rx * 0.42) + '" y="0" width="' + rx * 0.17 + '" height="80" fill="' + f.pc + '"/>';
    else if (f.pat === 'streak') pat = '<path d="M' + (cx - rx * 0.4) + ' ' + (cy - 4) + ' Q' + cx + ' ' + (cy - ry * 0.9) + ' ' + (R + 2) + ' ' + (cy - 2) + ' Q' + cx + ' ' + (cy - ry * 0.3) + ' ' + (cx - rx * 0.4) + ' ' + (cy - 4) + 'Z" fill="' + f.pc + '"/>';
    else if (f.pat === 'spots') [[0, -12], [14, 0], [-6, 10], [20, -14], [6, 18], [24, 12], [-14, -2]].forEach(function (d) {
      pat += '<circle cx="' + (cx + d[0]) + '" cy="' + (cy + d[1]) + '" r="4" fill="' + f.pc + '"/>';
    });
    else if (f.pat === 'belly') pat = '<ellipse cx="' + (cx - 4) + '" cy="' + (cy + ry * 0.75) + '" rx="' + rx * 0.8 + '" ry="' + ry * 0.5 + '" fill="' + f.pc + '"/>';
    else if (f.pat === 'half') pat = '<rect x="' + (cx + 2) + '" y="0" width="60" height="80" fill="' + f.pc + '"/>';
    else if (f.pat === 'dots') for (var dx = -2; dx <= 2; dx++) for (var dy = -1; dy <= 1; dy++) {
      if ((dx + dy) & 1) continue;
      pat += '<circle cx="' + (cx + 6 + dx * 9) + '" cy="' + (cy + dy * 9) + '" r="2.6" fill="' + f.pc + '"/>';
    }
    var finH = f.shape === 'tall' ? 30 : 14;
    var ex = cx - rx * 0.58, ey = cy - ry * 0.22;
    return '<symbol id="fish' + t + '" viewBox="0 0 120 80">' +
      '<clipPath id="' + id + '"><ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '"/></clipPath>' +
      // tail
      '<path d="M' + (R - 8) + ' ' + cy + ' L' + (R + 18) + ' ' + (cy - ry * 0.85) + ' Q' + (R + 10) + ' ' + cy + ' ' + (R + 18) + ' ' + (cy + ry * 0.85) + ' Z" fill="' + f.fin + '" stroke="rgba(0,0,0,.25)" stroke-width="1.5"/>' +
      // dorsal and belly fins
      '<path d="M' + (cx - rx * 0.3) + ' ' + (cy - ry + 3) + ' Q' + (cx + 4) + ' ' + (cy - ry - finH) + ' ' + (cx + rx * 0.65) + ' ' + (cy - ry * 0.55) + ' Z" fill="' + f.fin + '"/>' +
      (f.shape === 'tall' ? '<path d="M' + (cx - rx * 0.2) + ' ' + (cy + ry - 3) + ' Q' + (cx + 6) + ' ' + (cy + ry + finH) + ' ' + (cx + rx * 0.6) + ' ' + (cy + ry * 0.55) + ' Z" fill="' + f.fin + '"/>' : '') +
      '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + f.body + '"/>' +
      '<g clip-path="url(#' + id + ')">' + pat +
      '<ellipse cx="' + cx + '" cy="' + (cy + ry * 0.9) + '" rx="' + rx * 1.2 + '" ry="' + ry * 0.55 + '" fill="rgba(0,0,0,.14)"/>' +
      '<ellipse cx="' + (cx - 6) + '" cy="' + (cy - ry * 0.6) + '" rx="' + rx * 0.6 + '" ry="' + ry * 0.25 + '" fill="rgba(255,255,255,.35)"/></g>' +
      '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="none" stroke="rgba(0,0,0,.28)" stroke-width="1.8"/>' +
      // side fin
      '<path d="M' + (cx - 2) + ' ' + (cy + 4) + ' q12 2 16 12 q-12 0 -16 -12Z" fill="' + f.fin + '" stroke="rgba(0,0,0,.2)"/>' +
      // eye and mouth
      '<circle cx="' + ex + '" cy="' + ey + '" r="7.5" fill="#fff" stroke="rgba(0,0,0,.3)"/>' +
      '<circle cx="' + (ex - 1.5) + '" cy="' + ey + '" r="4.3" fill="#141414"/>' +
      '<circle cx="' + (ex - 3) + '" cy="' + (ey - 2) + '" r="1.6" fill="#fff"/>' +
      '<path d="M' + (cx - rx + 2) + ' ' + (cy + ry * 0.25) + ' q4 3 8 0" fill="none" stroke="rgba(0,0,0,.5)" stroke-width="1.6" stroke-linecap="round"/>' +
      '</symbol>';
  }
  $('fishdefs').innerHTML = FISH.map(function (_, t) { return fishSymbol(t); }).join('');

  function fishSvg(t, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 120 80" aria-label="' + FISH[t].name + ' fish"><use href="#fish' + t + '"/></svg>';
  }

  /* ---------------- State ---------------- */

  var save = loadSave();
  var levelNum = save.current || 1;
  var level, state, disp, undoStack, bubbleEls = [], geo = [], queue = [], token = 0, ended = false, hintEl = null;

  function loadSave() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || { current: 1, best: 0 }; }
    catch (e) { return { current: 1, best: 0 }; }
  }
  function writeSave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
  }

  // What the bowls and tray currently show. It trails `state` while fish are in flight.
  function dispFrom(s) {
    return { bowls: s.bowls.map(function (b) { return b && { type: b.type, n: b.n }; }), tray: s.tray.slice(), qi: s.qi, collected: s.collected };
  }

  function start(n) {
    levelNum = Math.max(1, n);
    save.current = levelNum;
    writeSave();
    level = BR.generateLevel(levelNum);
    state = BR.newState(level);
    undoStack = [];
    ended = false;
    resetView();
    buildSea();
  }

  function resetView() {
    token++;
    queue = [];
    clearFlyers();
    disp = dispFrom(state);
    $('overlay').hidden = true;
    buildBowls();
    renderTop();
  }

  /* ---------------- Top: bowls, tray, counter ---------------- */

  function buildBowls() {
    var html = '';
    for (var k = 0; k < level.bowls; k++) {
      html += '<div class="bowl" id="bowl' + k + '"><div class="glass"><div class="target"></div></div><div class="dots">';
      for (var j = 0; j < PER_BOWL; j++) html += '<div class="slot"></div>';
      html += '</div></div>';
    }
    $('bowls').innerHTML = html;
    var tray = '';
    for (var t = 0; t < level.trayCap; t++) tray += '<div class="slot"></div>';
    $('tray').innerHTML = tray;
  }

  function renderBowl(k) {
    var el = $('bowl' + k), b = disp.bowls[k];
    el.classList.toggle('empty', !b);
    el.querySelector('.target').innerHTML = b ? fishSvg(b.type) : '';
    var slots = el.querySelectorAll('.slot');
    for (var j = 0; j < PER_BOWL; j++) slots[j].innerHTML = b && j < b.n ? fishSvg(b.type) : '';
  }

  function renderTray() {
    var slots = $('tray').children;
    for (var j = 0; j < slots.length; j++) slots[j].innerHTML = j < disp.tray.length ? fishSvg(disp.tray[j]) : '';
    $('tray').classList.toggle('warn', disp.tray.length >= level.trayCap - 1);
  }

  function renderTop() {
    for (var k = 0; k < level.bowls; k++) renderBowl(k);
    renderTray();
    $('count').textContent = disp.collected + '/' + state.total;
    var nxt = level.queue.slice(disp.qi, disp.qi + 4);
    $('next').innerHTML = nxt.length ? 'Next: ' + nxt.map(function (t) { return fishSvg(t); }).join('') : '';
    $('level').textContent = 'Level ' + levelNum;
    $('prev').disabled = levelNum <= 1;
    $('next-level').disabled = levelNum >= (save.best || 0) + 1;
    $('undo').disabled = !undoStack.length;
  }

  /* ---------------- Sea: bubble layout ---------------- */

  // Bubble size follows the biggest layer it will ever show.
  var SIZE = [0, 0.62, 0.84, 0.98, 1.08];
  var SPOTS = {
    1: { w: 1.2, at: [[0, 0]] },
    2: { w: 0.95, at: [[-0.44, 0.02], [0.44, -0.02]] },
    3: { w: 0.9, at: [[-0.42, -0.28], [0.42, -0.28], [0, 0.36]] },
    4: { w: 0.84, at: [[-0.41, -0.3], [0.41, -0.3], [-0.41, 0.32], [0.41, 0.32]] }
  };

  function packBubbles(W, H) {
    var rng = (function (a) { return function () { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })(levelNum * 31 + 7);
    var rel = level.bubbles.map(function (layers) { return SIZE[Math.max.apply(null, layers.map(function (l) { return l.length; }))]; });
    var area = rel.reduce(function (a, r) { return a + Math.PI * r * r; }, 0);
    var s = Math.sqrt(0.56 * W * H / area), best = null;
    for (var tries = 0; tries < 14; tries++) {
      var c = rel.map(function (r) { var R = r * s; return { x: R + rng() * Math.max(1, W - 2 * R), y: R + rng() * Math.max(1, H - 2 * R), r: R }; });
      for (var it = 0; it < 260; it++) {
        for (var i = 0; i < c.length; i++) for (var j = i + 1; j < c.length; j++) {
          var dx = c[j].x - c[i].x, dy = c[j].y - c[i].y, d = Math.sqrt(dx * dx + dy * dy) || 0.01, need = c[i].r + c[j].r + 2;
          if (d < need) {
            var push = (need - d) / 2 / d;
            c[i].x -= dx * push; c[i].y -= dy * push; c[j].x += dx * push; c[j].y += dy * push;
          }
        }
        c.forEach(function (b) { b.x = Math.min(W - b.r, Math.max(b.r, b.x)); b.y = Math.min(H - b.r, Math.max(b.r, b.y)); });
      }
      var worst = 0;
      for (i = 0; i < c.length; i++) for (j = i + 1; j < c.length; j++) {
        var ov = c[i].r + c[j].r - Math.hypot(c[j].x - c[i].x, c[j].y - c[i].y);
        worst = Math.max(worst, ov / Math.min(c[i].r, c[j].r));
      }
      best = c;
      if (worst < 0.06) break;
      s *= 0.95;
    }
    return best;
  }

  function buildSea() {
    var sea = $('sea'), rect = sea.getBoundingClientRect();
    seaW = rect.width; seaH = Math.max(rect.height, 100);
    geo = packBubbles(seaW, seaH);
    geo.forEach(function (g) { g.vx = 0; g.vy = 0; g.qx = 0; g.qy = 0; g.px = 0; g.py = 0; });
    sea.innerHTML = '';
    bubbleEls = geo.map(function (g, b) {
      var el = document.createElement('div');
      el.className = 'bubble';
      el.style.width = el.style.height = (2 * g.r) + 'px';
      el.addEventListener('pointerdown', function (e) { onBubble(b, e); });
      sea.appendChild(el);
      return el;
    });
    for (var b = 0; b < bubbleEls.length; b++) { renderBubble(b, false); place(b); }
    wake();
  }

  /* ---------------- Floating ----------------
   * Bubbles drift up under a very gentle buoyancy and lean on each other like soft
   * balloons: touching bubbles may sink into each other a little, a weak spring eases
   * them apart over many frames (stiffening only if they press in deep), a damper on
   * the contact soaks up the rebound, and each bubble squashes slightly along the
   * direction it is being pressed. The loop runs only while something moves: once
   * every bubble is nearly still it stops scheduling frames until a pop, an undo or
   * a resize wakes it again.
   */
  var seaW = 0, seaH = 0, simFrame = 0, simLast = 0, simStill = 0, simUntil = 0;
  var LIFT = 0.012;      // px per frame^2, upward
  var SOFT = 0.008;      // gentle push per px of overlap
  var FIRM = 0.06;       // extra push per px once overlap passes GIVE
  var GIVE = 0.1;        // overlap (fraction of the smaller radius) allowed before it firms up
  var CONTACT_DAMP = 0.06; // soaks up closing/opening speed along the contact
  var MAX_PUSH = 0.25;   // cap on a single contact's push per frame, so nothing snaps
  var DAMP = 0.975;      // velocity kept each frame (light damping, so they float)
  var SQUASH = 0.9;      // squash per unit of overlap / radius
  var SQUASH_MAX = 0.1;  // never squash more than 10%
  var SQUASH_EASE = 0.18; // how fast the squash follows the pressure

  function place(b) {
    var g = geo[b], t = 'translate3d(' + (g.x - g.r).toFixed(1) + 'px,' + (g.y - g.r).toFixed(1) + 'px,0)';
    var amt = Math.sqrt(g.qx * g.qx + g.qy * g.qy);
    if (amt > 0.004) {
      var deg = (Math.atan2(g.qy, g.qx) * 90 / Math.PI).toFixed(1);
      t += ' rotate(' + deg + 'deg) scale(' + (1 - amt).toFixed(3) + ',' + (1 + amt * 0.6).toFixed(3) + ') rotate(' + (-deg) + 'deg)';
    }
    bubbleEls[b].style.transform = t;
  }

  function wake() {
    simStill = 0;
    simUntil = performance.now() + 25000;   // hard stop, whatever happens
    if (!simFrame) { simLast = 0; simFrame = requestAnimationFrame(simTick); }
  }

  // Squash is kept as a "doubled angle" vector so pushes from opposite sides add up
  // along the same axis instead of cancelling.
  function press(g, nx, ny, ov) {
    var c = ov / g.r * SQUASH;
    g.px += (nx * nx - ny * ny) * c; g.py += 2 * nx * ny * c;
  }

  function wallPush(a, ov, nx, ny, axis) {
    if (ov <= 0) return;
    var f = ov * SOFT * 2 + Math.max(0, ov - GIVE * a.r) * FIRM;
    var vn = axis === 'x' ? a.vx * nx : a.vy * ny;   // speed into the wall is negative
    if (vn < 0) f -= vn * CONTACT_DAMP * 2;
    f = Math.min(f, MAX_PUSH);
    a.vx += nx * f; a.vy += ny * f;
    press(a, nx, ny, ov);
  }

  function simStep() {
    var live = [], i, j, a, c;
    for (i = 0; i < geo.length; i++) if (state.bubbles[i].length) live.push(geo[i]);
    for (i = 0; i < live.length; i++) { live[i].vy -= LIFT; live[i].px = 0; live[i].py = 0; }
    for (i = 0; i < live.length; i++) for (j = i + 1; j < live.length; j++) {
      a = live[i]; c = live[j];
      var dx = c.x - a.x, dy = c.y - a.y, need = a.r + c.r;
      if (Math.abs(dx) >= need || Math.abs(dy) >= need) continue;
      var d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      if (d >= need) continue;
      var ov = need - d, nx = dx / d, ny = dy / d;
      var f = ov * SOFT + Math.max(0, ov - GIVE * Math.min(a.r, c.r)) * FIRM;
      var vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;   // negative while closing
      f -= vn * CONTACT_DAMP;
      f = Math.max(-MAX_PUSH * 0.3, Math.min(MAX_PUSH, f));
      var ma = a.r * a.r, mc = c.r * c.r, sum = ma + mc;
      a.vx -= nx * f * mc / sum * 2; a.vy -= ny * f * mc / sum * 2;
      c.vx += nx * f * ma / sum * 2; c.vy += ny * f * ma / sum * 2;
      press(a, nx, ny, ov * mc / sum); press(c, nx, ny, ov * ma / sum);
    }
    var fast = 0;
    for (i = 0; i < live.length; i++) {
      a = live[i];
      wallPush(a, a.r - a.y, 0, 1, 'y');
      wallPush(a, a.y + a.r - seaH, 0, -1, 'y');
      wallPush(a, a.r - a.x, 1, 0, 'x');
      wallPush(a, a.x + a.r - seaW, -1, 0, 'x');
      a.vx *= DAMP; a.vy *= DAMP;
      a.x += a.vx; a.y += a.vy;
      // ease the squash toward the current pressure, capped
      var pl = Math.sqrt(a.px * a.px + a.py * a.py), k = pl > SQUASH_MAX ? SQUASH_MAX / pl : 1;
      var ox = a.qx, oy = a.qy;
      a.qx += (a.px * k - a.qx) * SQUASH_EASE; a.qy += (a.py * k - a.qy) * SQUASH_EASE;
      fast = Math.max(fast, Math.abs(a.vx) + Math.abs(a.vy) + 40 * (Math.abs(a.qx - ox) + Math.abs(a.qy - oy)));
    }
    return fast;
  }

  function simTick(now) {
    simFrame = 0;
    var steps = simLast ? Math.min(3, Math.max(1, Math.round((now - simLast) / 16.7))) : 1;
    simLast = now;
    var fast = 0;
    for (var s = 0; s < steps; s++) fast = simStep();
    for (var b = 0; b < geo.length; b++) if (state.bubbles[b].length) place(b);
    simStill = fast < 0.05 ? simStill + steps : 0;
    if (simStill < 40 && now < simUntil) simFrame = requestAnimationFrame(simTick);
  }

  function renderBubble(b, reveal) {
    var el = bubbleEls[b], g = geo[b], layers = state.bubbles[b];
    if (!layers.length) { el.classList.add('popped'); el.innerHTML = ''; return; }
    el.classList.remove('popped');
    var top = layers[0], spots = SPOTS[top.length], w = spots.w * g.r, h = w * 2 / 3, html = '';
    for (var i = 0; i < top.length; i++) {
      if (top[i] == null) continue;
      var x = g.r + spots.at[i][0] * g.r - w / 2, y = g.r + spots.at[i][1] * g.r - h / 2;
      html += '<svg class="fish" data-i="' + i + '" style="left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px" viewBox="0 0 120 80"><use href="#fish' + top[i] + '"/></svg>';
    }
    if (layers.length > 1) html += '<span class="badge">+' + (layers.length - 1) + '</span>';
    el.innerHTML = html;
    el.classList.remove('reveal');
    if (reveal) { void el.offsetWidth; el.classList.add('reveal'); }
  }

  function fishEl(b, i) { return bubbleEls[b].querySelector('.fish[data-i="' + i + '"]'); }

  // Tapping anywhere in a bubble takes the nearest fish, so small fish are easy to hit.
  function onBubble(b, e) {
    e.preventDefault();
    var top = state.bubbles[b][0];
    if (!top || ended) return;
    var r = bubbleEls[b].getBoundingClientRect(), g = geo[b], spots = SPOTS[top.length];
    var px = e.clientX - r.left - g.r, py = e.clientY - r.top - g.r, best = -1, bd = 1e9;
    for (var i = 0; i < top.length; i++) {
      if (top[i] == null) continue;
      var d = Math.hypot(px - spots.at[i][0] * g.r, py - spots.at[i][1] * g.r);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) play(b, best);
  }

  /* ---------------- Playing a move ---------------- */

  function play(b, i) {
    if (!BR.canTap(state, b, i)) return false;
    clearHint();
    var src = fishEl(b, i).getBoundingClientRect();
    undoStack.push(BR.cloneState(state));
    var ev = BR.tap(state, b, i);
    ev.forEach(function (e) {
      if (e.e === 'reveal') renderBubble(e.b, true);
      else if (e.e === 'pop') { renderBubble(e.b, false); wake(); }
    });
    if (ev.every(function (e) { return e.e !== 'reveal' && e.e !== 'pop'; })) {
      var f = fishEl(b, i); if (f) f.remove();
    }
    ev.forEach(function (e) {
      if (e.e === 'bowl' || e.e === 'tray') queue.push({ e: e, src: src });
      else if (e.e === 'done' || e.e === 'fromTray') queue.push({ e: e });
    });
    queue.push({ e: { e: 'check' } });
    $('undo').disabled = false;
    pump(token);
    return true;
  }

  var running = false;
  function pump(tok) {
    if (running) return;
    running = true;
    (function next() {
      if (tok !== token) { running = false; return; }
      var step = queue.shift();
      if (!step) { running = false; return; }
      runStep(step, queue.length > 4 ? 0.45 : 1).then(next, next);
    })();
  }

  function runStep(step, speed) {
    var e = step.e, tok = token;
    if (e.e === 'bowl') {
      var slot = $('bowl' + e.bowl).querySelectorAll('.slot')[disp.bowls[e.bowl].n];
      return fly(e.type, step.src, slot, 320 * speed).then(function () {
        if (tok !== token) return;
        disp.bowls[e.bowl].n++; disp.collected++;
        renderBowl(e.bowl); $('count').textContent = disp.collected + '/' + state.total;
      });
    }
    if (e.e === 'tray') {
      var ts = $('tray').children[disp.tray.length];
      return fly(e.type, step.src, ts, 320 * speed).then(function () {
        if (tok !== token) return;
        disp.tray.push(e.type); renderTray();
      });
    }
    if (e.e === 'done') {
      var el = $('bowl' + e.bowl);
      return el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'translateY(-30%) scale(.6)', opacity: 0 }], { duration: 380 * speed, easing: 'ease-in' }).finished.then(function () {
        if (tok !== token) return;
        disp.bowls[e.bowl] = e.next == null ? null : { type: e.next, n: 0 };
        disp.qi++;
        renderTop();
        if (e.next != null) return el.animate([{ transform: 'translateY(20%) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260 * speed, easing: 'ease-out' }).finished;
      });
    }
    if (e.e === 'fromTray') {
      var from = $('tray').children[e.slot].getBoundingClientRect();
      disp.tray.splice(e.slot, 1); renderTray();
      var bs = $('bowl' + e.bowl).querySelectorAll('.slot')[disp.bowls[e.bowl].n];
      return fly(e.type, from, bs, 300 * speed).then(function () {
        if (tok !== token) return;
        disp.bowls[e.bowl].n++; disp.collected++;
        renderBowl(e.bowl); $('count').textContent = disp.collected + '/' + state.total;
      });
    }
    if (e.e === 'check') { checkEnd(); return Promise.resolve(); }
    return Promise.resolve();
  }

  function fly(type, from, toEl, ms) {
    var to = toEl.getBoundingClientRect();
    var f = document.createElement('div');
    f.className = 'flyer';
    f.innerHTML = fishSvg(type);
    f.style.width = from.width + 'px'; f.style.height = from.height + 'px';
    f.firstChild.style.width = '100%'; f.firstChild.style.height = '100%';
    document.body.appendChild(f);
    var sx = to.width / from.width, sy = to.height / from.height;
    var mx = (from.left + to.left) / 2, my = Math.min(from.top, to.top) - 30;
    var a = f.animate([
      { transform: 'translate(' + from.left + 'px,' + from.top + 'px)' },
      { transform: 'translate(' + mx + 'px,' + my + 'px) scale(' + (1 + sx) / 2 + ',' + (1 + sy) / 2 + ')', offset: 0.45 },
      { transform: 'translate(' + to.left + 'px,' + to.top + 'px) scale(' + sx + ',' + sy + ')' }
    ], { duration: Math.max(ms, 120), easing: 'ease-in-out', fill: 'forwards' });
    f.style.transformOrigin = '0 0';
    return a.finished.then(function () { f.remove(); }, function () { f.remove(); });
  }

  function clearFlyers() {
    Array.prototype.forEach.call(document.querySelectorAll('.flyer'), function (f) { f.remove(); });
  }

  function checkEnd() {
    if (ended) return;
    if (state.status === 'won') {
      ended = true;
      if (levelNum > (save.best || 0)) save.best = levelNum;
      save.current = levelNum + 1;
      writeSave();
      renderTop();
      showOverlay('Reef sorted!', '<p>Every fish found its bowl. Level ' + levelNum + ' done.</p>', [
        ['Replay', function () { start(levelNum); }],
        ['Next level', function () { start(levelNum + 1); }, true]
      ]);
    } else if (state.status === 'lost') {
      ended = true;
      showOverlay('Tray full', '<p>The holding tray filled up. Undo your last move or try the level again.</p>', [
        ['Retry', function () { start(levelNum); }],
        ['Undo', function () { undo(); }, true]
      ]);
    }
  }

  /* ---------------- Buttons ---------------- */

  function undo() {
    if (!undoStack.length) return;
    clearHint();
    state = undoStack.pop();
    ended = false;
    resetView();
    for (var b = 0; b < bubbleEls.length; b++) { renderBubble(b, false); place(b); }
    wake();
  }

  function clearHint() { if (hintEl) { hintEl.classList.remove('hint'); hintEl = null; } }

  function hint() {
    if (ended) return;
    clearHint();
    var sol = BR.solve(state, 40000);
    if (!sol || !sol.length) {
      showOverlay('Stuck', '<p>There is no way to clear the reef from here. Undo a few moves or restart.</p>', [['OK', function () { $('overlay').hidden = true; }, true]]);
      return;
    }
    hintEl = fishEl(sol[0][0], sol[0][1]);
    if (hintEl) hintEl.classList.add('hint');
  }

  function showOverlay(title, body, buttons) {
    $('ov-title').textContent = title;
    $('ov-body').innerHTML = body;
    var box = $('ov-buttons');
    box.innerHTML = '';
    buttons.forEach(function (b) {
      var el = document.createElement('button');
      el.textContent = b[0];
      if (b[2]) el.className = 'primary';
      el.onclick = function () { $('overlay').hidden = true; b[1](); };
      box.appendChild(el);
    });
    $('overlay').hidden = false;
  }

  function help() {
    showOverlay('Bubble Reef', '<p>Tap a fish to set it free. It swims to a bowl that wants its kind, or waits in the tray.</p>' +
      '<p>Each bowl takes 3 fish of one kind, then leaves and the next bowl arrives. Waiting fish jump in when their bowl shows up.</p>' +
      '<p>A number on a bubble means more fish are hidden behind the ones you see.</p>' +
      '<p><b>Fill the tray and you lose.</b> Free every fish to win. Every level can be solved.</p>', [['Play', function () {}, true]]);
  }

  $('undo').onclick = undo;
  $('restart').onclick = function () { start(levelNum); };
  $('hint').onclick = hint;
  $('help').onclick = help;
  $('prev').onclick = function () { if (levelNum > 1) start(levelNum - 1); };
  $('next-level').onclick = function () { if (levelNum <= (save.best || 0)) start(levelNum + 1); };

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(buildSea, 150);
  });

  start(levelNum);
  if (!save.seenHelp) { save.seenHelp = true; writeSave(); help(); }

  // Test hooks.
  window.__bubbleReef = {
    start: start,
    get level() { return level; },
    get state() { return state; },
    get busy() { return running || queue.length > 0; },
    get floating() { return !!simFrame; },
    fishPoint: function (b, i) {
      var r = fishEl(b, i).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  };
})();
