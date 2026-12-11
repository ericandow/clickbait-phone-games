/* Pickup Jam: rendering, animation and touch input. Rules live in logic.js (window.PJ). */
(function () {
  'use strict';

  var COLORS = ['#ef4b4b', '#3b82f6', '#f5c518', '#22b573', '#9b5de5', '#ff8a1f', '#ff6fb5'];
  var DARK = ['#a52a2a', '#1f4fa8', '#b48a00', '#137a4c', '#6a35a8', '#b85b00', '#c2407f'];
  var SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star', 'plus', 'hex'];
  var UNDOS_PER_LEVEL = 3;
  var STORE_KEY = 'pickup-jam-v1';

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };

  var save = loadSave();
  var levelNum = save.current || 1;
  var state, level, L, view, undoStack, undosLeft, flights, pendingDepart, overlayShown, lastTick, boardTimer, nextPassengerId;

  function loadSave() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || { current: 1, best: 0 }; }
    catch (e) { return { current: 1, best: 0 }; }
  }
  function writeSave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
  }

  /* ---------------- Layout ---------------- */

  function layout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);   // 3x screens cost 2.25x the pixels for no visible gain
    var rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var W = rect.width, H = rect.height;
    var wUnits = Math.max(level.w + 2, level.bays * 1.35 + 0.6);
    var hUnits = level.h + 6.1;
    var c = Math.min(W / wUnits, (H - 12) / hUnits, 64);
    var totalH = hUnits * c;
    var top = Math.max(6, (H - totalH) / 2);
    var o = { W: W, H: H, c: c };
    o.qy1 = top + 0.45 * c;
    o.qy2 = o.qy1 + 0.72 * c;
    o.qy = (o.qy1 + o.qy2) / 2;
    o.laneY = o.qy2 + 0.85 * c;
    o.bayTop = o.laneY + 0.5 * c;
    o.bayH = 1.6 * c;
    o.bayW = 1.15 * c;
    o.bayGap = 1.35 * c;
    o.bayCY = o.bayTop + o.bayH / 2;
    o.ringTop = o.bayTop + o.bayH + 0.55 * c;
    o.gy = o.ringTop + 0.5 * c;
    o.gx = (W - level.w * c) / 2;
    o.ringLeft = o.gx - 0.5 * c;
    o.ringRight = o.gx + level.w * c + 0.5 * c;
    o.ringBottom = o.gy + level.h * c + 0.5 * c;
    o.bayX = [];
    var bw = (level.bays - 1) * o.bayGap;
    for (var i = 0; i < level.bays; i++) o.bayX.push(W / 2 - bw / 2 + i * o.bayGap);
    // Two staggered lines flow left to right into the loading zone at the right end, which has ZONE spots.
    o.pStep = 0.32 * c; // horizontal gap between consecutive people (alternating rows)
    o.zoneRight = W - 0.12 * c;
    o.zoneLeft = o.zoneRight - (0.56 * c + (PJ.ZONE - 1) * 0.36 * c);
    o.zoneSlots = [];
    for (var z = 0; z < PJ.ZONE; z++) {
      o.zoneSlots.push({ x: o.zoneRight - 0.28 * c - z * 0.36 * c, y: z % 2 ? o.qy2 : o.qy1 });
    }
    o.lineStart = o.zoneLeft - 0.3 * c;
    L = o;
  }

  function carCenter(car) {
    var cells = PJ.carCells(car);
    var sx = 0, sy = 0;
    cells.forEach(function (p) { sx += p.x; sy += p.y; });
    return { x: L.gx + (sx / cells.length + 0.5) * L.c, y: L.gy + (sy / cells.length + 0.5) * L.c };
  }
  var ANGLE = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };

  /* ---------------- Paths around the lot ---------------- */

  function ringPerimeter() {
    var Wr = L.ringRight - L.ringLeft, Hr = L.ringBottom - L.ringTop;
    return { Wr: Wr, Hr: Hr, P: 2 * (Wr + Hr) };
  }
  function ringParam(pt) {
    var r = ringPerimeter(), e = 0.5;
    if (Math.abs(pt.y - L.ringTop) < e) return pt.x - L.ringLeft;
    if (Math.abs(pt.x - L.ringRight) < e) return r.Wr + (pt.y - L.ringTop);
    if (Math.abs(pt.y - L.ringBottom) < e) return r.Wr + r.Hr + (L.ringRight - pt.x);
    return 2 * r.Wr + r.Hr + (L.ringBottom - pt.y);
  }
  function ringPoint(t) {
    var r = ringPerimeter();
    t = ((t % r.P) + r.P) % r.P;
    if (t <= r.Wr) return { x: L.ringLeft + t, y: L.ringTop };
    t -= r.Wr;
    if (t <= r.Hr) return { x: L.ringRight, y: L.ringTop + t };
    t -= r.Hr;
    if (t <= r.Wr) return { x: L.ringRight - t, y: L.ringBottom };
    t -= r.Wr;
    return { x: L.ringLeft, y: L.ringBottom - t };
  }
  function ringRoute(from, to) {
    var r = ringPerimeter();
    var ts = ringParam(from), tt = ringParam(to);
    var cw = ((tt - ts) % r.P + r.P) % r.P;
    var dir = cw <= r.P - cw ? 1 : -1;
    var dist = dir === 1 ? cw : r.P - cw;
    var corners = [0, r.Wr, r.Wr + r.Hr, 2 * r.Wr + r.Hr];
    var pts = [];
    var hits = [];
    corners.forEach(function (k) {
      var d = dir === 1 ? ((k - ts) % r.P + r.P) % r.P : ((ts - k) % r.P + r.P) % r.P;
      if (d > 0.5 && d < dist - 0.5) hits.push(d);
    });
    hits.sort(function (a, b) { return a - b; });
    hits.forEach(function (d) { pts.push(ringPoint(ts + dir * d)); });
    pts.push(to);
    return pts;
  }
  function exitPath(car, bay) {
    var c0 = carCenter(car);
    var exit;
    if (car.dir === 'up') exit = { x: c0.x, y: L.ringTop };
    else if (car.dir === 'down') exit = { x: c0.x, y: L.ringBottom };
    else if (car.dir === 'left') exit = { x: L.ringLeft, y: c0.y };
    else exit = { x: L.ringRight, y: c0.y };
    var bx = L.bayX[bay];
    var pts = [exit].concat(ringRoute(exit, { x: bx, y: L.ringTop }));
    pts.push({ x: bx, y: L.bayCY });
    return pts;
  }

  /* ---------------- Level lifecycle ---------------- */

  function startLevel(n) {
    levelNum = n;
    save.current = n;
    writeSave();
    level = PJ.generateLevel(n);
    state = PJ.newState(level);
    undoStack = [];
    undosLeft = UNDOS_PER_LEVEL;
    overlayShown = false;
    hideOverlay();
    layout();
    rebuildView();
    updateHud();
    wake();
  }

  function rebuildView() {
    flights = [];
    pendingDepart = [];
    nextPassengerId = 0;
    view = { cars: {}, queue: [], leaving: [], shake: {}, flashBays: 0, flashCar: null };
    state.cars.forEach(function (car) {
      if (car.gone) return;
      var p = carCenter(car);
      view.cars[car.id] = { x: p.x, y: p.y, angle: ANGLE[car.dir], scale: 1, path: null, mode: 'lot' };
    });
    state.bays.forEach(function (b, i) {
      if (!b) return;
      b.arrived = true;
      var car = state.cars[b.carId];
      view.cars[car.id] = { x: L.bayX[i], y: L.bayCY, angle: -Math.PI / 2, scale: bayScale(car), path: null, mode: 'bay', bay: i, shown: car.seats - b.left };
    });
    // Passengers alternate rows by their place in the line, so nobody waiting ever changes rows.
    // After an undo the zone may hold people from either row; that's fine, rows only matter in the line.
    state.queue.forEach(function (col, i) {
      view.queue.push({ id: nextPassengerId++, color: col, row: i % 2, x: 0, y: 0, slot: -1 });
    });
    queueTargets().forEach(function (t, i) { view.queue[i].x = t.x; view.queue[i].y = t.y; });
  }

  function bayScale(car) { return Math.min(1, (L.bayH * 0.92) / (car.len * L.c * 0.9)); }

  // Where everyone should stand. The first ZONE people have spots in the loading zone (handed out as
  // spots free up, same row first); everyone else waits in the staggered line to the left, keeping their row,
  // so the line only ever moves rightward.
  function queueTargets() {
    var used = {};
    view.queue.forEach(function (p, i) { if (i < PJ.ZONE && p.slot >= 0) used[p.slot] = true; else if (i >= PJ.ZONE) p.slot = -1; });
    return view.queue.map(function (p, i) {
      if (i < PJ.ZONE) {
        if (p.slot < 0) {
          var pick = -1;
          for (var z = 0; z < PJ.ZONE; z++) if (!used[z] && (pick < 0 || (z % 2 === p.row && pick % 2 !== p.row))) pick = z;
          p.slot = pick;
          used[pick] = true;
        }
        return L.zoneSlots[p.slot];
      }
      var j = i - PJ.ZONE;
      return { x: L.lineStart - j * L.pStep, y: p.row ? L.qy2 : L.qy1 };
    });
  }

  /* ---------------- Input ---------------- */

  function onTap(ev) {
    ev.preventDefault();
    if (overlayShown) return;
    wake();
    var rect = canvas.getBoundingClientRect();
    var pt = ev.changedTouches ? ev.changedTouches[0] : ev;
    var x = pt.clientX - rect.left, y = pt.clientY - rect.top;
    var gx = Math.floor((x - L.gx) / L.c), gy = Math.floor((y - L.gy) / L.c);
    if (gx < 0 || gy < 0 || gx >= level.w || gy >= level.h) return;
    var hit = null;
    state.cars.forEach(function (car) {
      if (car.gone) return;
      PJ.carCells(car).forEach(function (p) { if (p.x === gx && p.y === gy) hit = car; });
    });
    if (!hit) return;
    var snapshot = PJ.cloneState(state);
    var r = PJ.tapCar(state, hit.id);
    if (!r.ok) {
      view.shake[hit.id] = performance.now();
      if (r.reason === 'blocked') view.flashCar = { id: r.blocker, t: performance.now() };
      if (r.reason === 'full') view.flashBays = performance.now();
      buzz(30);
      return;
    }
    undoStack.push(snapshot);
    var v = view.cars[hit.id];
    v.path = exitPath(hit, r.bay);
    v.pathLen = v.path.length;
    v.mode = 'driving';
    v.bay = r.bay;
    v.shown = 0;
    buzz(10);
    updateHud();
  }

  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }

  /* ---------------- Simulation tick ---------------- */

  function busy() {
    if (flights.length || pendingDepart.length) return true;
    for (var id in view.cars) if (view.cars[id].mode === 'driving') return true;
    return false;
  }

  function step(dt, now) {
    var speed = L.c * 13;
    // Cars driving to bays.
    for (var id in view.cars) {
      var v = view.cars[id];
      if (v.mode !== 'driving') continue;
      var move = speed * dt;
      while (move > 0 && v.path.length) {
        var tgt = v.path[0];
        var dx = tgt.x - v.x, dy = tgt.y - v.y;
        var d = Math.hypot(dx, dy);
        if (d > 0.01) v.angle = turnToward(v.angle, Math.atan2(dy, dx), dt * 14);
        if (d <= move) { v.x = tgt.x; v.y = tgt.y; move -= d; v.path.shift(); }
        else { v.x += dx / d * move; v.y += dy / d * move; move = 0; }
      }
      if (v.path.length === 1) {
        var car = state.cars[id];
        var total = L.bayCY - L.ringTop;
        var prog = Math.min(1, Math.max(0, (L.ringTop - v.y) / -total * -1));
        v.scale = 1 + (bayScale(car) - 1) * prog;
      }
      if (!v.path.length) {
        v.mode = 'bay';
        v.angle = -Math.PI / 2;
        v.scale = bayScale(state.cars[id]);
        PJ.arrive(state, v.bay);
      }
    }
    // Leaving cars.
    view.leaving = view.leaving.filter(function (v) {
      var move = speed * 1.1 * dt;
      while (move > 0 && v.path.length) {
        var tgt = v.path[0];
        var dx = tgt.x - v.x, dy = tgt.y - v.y, d = Math.hypot(dx, dy);
        if (d > 0.01) v.angle = turnToward(v.angle, Math.atan2(dy, dx), dt * 12);
        if (d <= move) { v.x = tgt.x; v.y = tgt.y; move -= d; v.path.shift(); }
        else { v.x += dx / d * move; v.y += dy / d * move; move = 0; }
      }
      return v.path.length > 0;
    });
    // Passengers flying to cars.
    flights = flights.filter(function (f) {
      f.t += dt / 0.28;
      if (f.t >= 1) {
        var cv = view.cars[f.carId];
        if (cv) cv.shown = (cv.shown || 0) + 1;
        return false;
      }
      return true;
    });
    // Full cars pull away once their last passenger is seated.
    pendingDepart = pendingDepart.filter(function (p) {
      if (now < p.at) return true;
      PJ.departFull(state);
      var v = view.cars[p.carId];
      if (v) {
        delete view.cars[p.carId];
        v.mode = 'leaving';
        v.path = [{ x: v.x, y: L.laneY }, { x: L.W + 2 * L.c, y: L.laneY }];
        view.leaving.push(v);
      }
      return false;
    });
    // Boarding: one passenger at a time.
    boardTimer -= dt;
    if (boardTimer <= 0) {
      var waitingFull = state.bays.some(function (b) { return b && b.left === 0; });
      var r = PJ.boardOne(state);
      if (r) {
        boardTimer = 0.09;
        var p = view.queue.splice(r.index, 1)[0];
        var cvv = view.cars[r.carId];
        flights.push({ color: p.color, x0: p.x, y0: p.y, carId: r.carId, x1: cvv.x, y1: cvv.y, t: 0 });
        if (r.full) pendingDepart.push({ carId: r.carId, at: now + 330 });
        updateHud();
      } else if (!waitingFull) {
        boardTimer = 0.05;
      }
    }
    // The line shuffles forward (rightward only); people stepping into the zone walk to their spot.
    var targets = queueTargets();
    var stepMax = L.c * 9 * dt;
    view.queue.forEach(function (p, i) {
      var dx = targets[i].x - p.x, dy = targets[i].y - p.y, d = Math.hypot(dx, dy);
      if (d <= stepMax) { p.x = targets[i].x; p.y = targets[i].y; }
      else { p.x += dx / d * stepMax; p.y += dy / d * stepMax; }
    });
    // End of level.
    if (!overlayShown && !busy() && !view.leaving.length) {
      if (PJ.isWon(state)) win();
      else if (PJ.isLost(state)) lose();
    }
  }

  function turnToward(a, b, k) {
    var d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    return a + d * Math.min(1, k);
  }

  /* ---------------- Drawing ---------------- */

  function draw(now) {
    var c = L.c;
    ctx.clearRect(0, 0, L.W, L.H);

    // Curb / waiting area.
    ctx.fillStyle = '#e9dfc8';
    ctx.fillRect(0, L.qy1 - 0.5 * c, L.W, L.qy2 - L.qy1 + c);
    var zh = L.qy2 - L.qy1 + 0.9 * c, zw = L.zoneRight - L.zoneLeft;
    roundRect(L.zoneLeft, L.qy - zh / 2, zw, zh, 0.18 * c, '#ffd84a');
    ctx.strokeStyle = '#b48a00'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
    rr(L.zoneLeft, L.qy - zh / 2, zw, zh, 0.18 * c); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(180,138,0,0.35)';
    L.zoneSlots.forEach(function (sl) {
      ctx.beginPath(); ctx.ellipse(sl.x, sl.y + 0.3 * c, 0.15 * c, 0.06 * c, 0, 0, Math.PI * 2); ctx.fill();
    });
    // Departure lane.
    ctx.fillStyle = '#3d4250';
    ctx.fillRect(0, L.laneY - 0.42 * c, L.W, 0.84 * c);
    dashedLine(0, L.laneY, L.W, L.laneY, c);

    // Loading bays.
    var flash = now - view.flashBays < 500 && Math.floor((now - view.flashBays) / 100) % 2 === 0;
    for (var i = 0; i < level.bays; i++) {
      var bx = L.bayX[i];
      roundRect(bx - L.bayW / 2, L.bayTop, L.bayW, L.bayH, 0.18 * c, flash ? '#ffb4b4' : '#c9ccd6');
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(bx - L.bayW / 2 + 3, L.bayTop + 3, L.bayW - 6, L.bayH - 6);
      ctx.setLineDash([]);
      ctx.fillStyle = '#4b5060';
      ctx.fillRect(bx - 0.3 * c, L.bayTop + L.bayH, 0.6 * c, L.ringTop - (L.bayTop + L.bayH));
    }

    // Ring road and lot.
    ctx.fillStyle = '#4b5060';
    var rw = 0.9 * c;
    ctx.fillRect(L.ringLeft - rw / 2, L.ringTop - rw / 2, L.ringRight - L.ringLeft + rw, L.ringBottom - L.ringTop + rw);
    roundRect(L.gx - 0.05 * c, L.gy - 0.05 * c, level.w * c + 0.1 * c, level.h * c + 0.1 * c, 0.15 * c, '#6b7182');

    // Cars in the lot first, then moving ones on top.
    var lotIds = [], topIds = [];
    for (var id in view.cars) (view.cars[id].mode === 'lot' ? lotIds : topIds).push(id);
    lotIds.forEach(function (id) { drawCarView(id, view.cars[id], now); });
    topIds.forEach(function (id) { drawCarView(id, view.cars[id], now); });
    view.leaving.forEach(function (v) { drawCar(v.car, v.x, v.y, v.angle, v.scale, v.car.seats, now, false); });

    // Passengers.
    for (var q = view.queue.length - 1; q >= 0; q--) {
      var p = view.queue[q];
      if (p.x < -c || p.x > L.W + c) continue;
      drawPerson(p.x, p.y, p.color, q < PJ.ZONE ? 1.08 : 1);
    }

    flights.forEach(function (f) {
      var cv = view.cars[f.carId];
      var x1 = cv ? cv.x : f.x1, y1 = cv ? cv.y : f.y1;
      var t = easeInOut(f.t);
      var x = f.x0 + (x1 - f.x0) * t, y = f.y0 + (y1 - f.y0) * t - Math.sin(Math.PI * t) * 0.6 * c;
      drawPerson(x, y, f.color, 1 - 0.4 * t);
    });
  }

  function drawCarView(id, v, now) {
    var car = state.cars[id];
    var shakeT = view.shake[id] ? now - view.shake[id] : 1e9;
    var ox = 0, oy = 0;
    if (shakeT < 350) {
      var amp = (1 - shakeT / 350) * 0.08 * L.c * Math.sin(shakeT / 18);
      if (car.dir === 'left' || car.dir === 'right') ox = amp; else oy = amp;
    }
    var flashing = view.flashCar && view.flashCar.id === +id && now - view.flashCar.t < 600 &&
      Math.floor((now - view.flashCar.t) / 120) % 2 === 0;
    v.car = car;
    drawCar(car, v.x + ox, v.y + oy, v.angle, v.scale, v.mode === 'bay' || v.mode === 'driving' ? (v.shown || 0) : -1, now, flashing);
  }

  function drawCar(car, x, y, angle, scale, seated, now, flashing) {
    var c = L.c;
    var len = car.len * c * 0.88 * scale, wid = c * 0.72 * Math.max(scale, 0.8);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    rr(-len / 2 + 2, -wid / 2 + 3, len, wid, wid * 0.3); ctx.fill();
    // body
    ctx.fillStyle = flashing ? '#ffffff' : COLORS[car.color];
    rr(-len / 2, -wid / 2, len, wid, wid * 0.3); ctx.fill();
    ctx.strokeStyle = DARK[car.color]; ctx.lineWidth = 2; ctx.stroke();
    // windshield at the front (+x), rear window at back
    ctx.fillStyle = 'rgba(30,40,60,0.75)';
    rr(len / 2 - wid * 0.62, -wid * 0.36, wid * 0.32, wid * 0.72, 3); ctx.fill();
    rr(-len / 2 + wid * 0.12, -wid * 0.3, wid * 0.2, wid * 0.6, 3); ctx.fill();
    // headlights
    ctx.fillStyle = '#fff6c2';
    ctx.fillRect(len / 2 - 3, -wid * 0.42, 3, wid * 0.16);
    ctx.fillRect(len / 2 - 3, wid * 0.26, 3, wid * 0.16);
    // roof: seat dots when loading, colour symbol when parked
    var roofX0 = -len / 2 + wid * 0.4, roofX1 = len / 2 - wid * 0.7;
    if (seated >= 0) {
      var n = car.seats, cols = Math.ceil(n / 2);
      var sp = (roofX1 - roofX0) / cols;
      for (var i = 0; i < n; i++) {
        var col = Math.floor(i / 2), row = i % 2;
        ctx.beginPath();
        ctx.arc(roofX0 + sp * (col + 0.5), (row ? 1 : -1) * wid * 0.17, Math.min(sp * 0.36, wid * 0.13), 0, Math.PI * 2);
        ctx.fillStyle = i < seated ? '#ffffff' : 'rgba(0,0,0,0.28)';
        ctx.fill();
      }
    } else {
      // Chevron showing which way the car will drive, plus the colour symbol behind it.
      var cx = len / 2 - wid * 0.95;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(2, wid * 0.09);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - wid * 0.12, -wid * 0.2); ctx.lineTo(cx + wid * 0.08, 0); ctx.lineTo(cx - wid * 0.12, wid * 0.2);
      ctx.stroke();
      ctx.translate(cx - wid * 0.5, 0);
      ctx.rotate(-angle);
      drawShape(SHAPES[car.color], 0, 0, wid * 0.17, 'rgba(255,255,255,0.9)');
    }
    ctx.restore();
  }

  function drawPerson(x, y, color, s) {
    var c = L.c * s;
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(x, y + 0.3 * c, 0.2 * c, 0.07 * c, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COLORS[color];
    rr(x - 0.17 * c, y - 0.08 * c, 0.34 * c, 0.38 * c, 0.12 * c); ctx.fill();
    ctx.strokeStyle = DARK[color]; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#f2c9a0';
    ctx.beginPath(); ctx.arc(x, y - 0.2 * c, 0.13 * c, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c99a70'; ctx.stroke();
    drawShape(SHAPES[color], x, y + 0.1 * c, 0.075 * c, 'rgba(255,255,255,0.9)');
  }

  function drawShape(kind, x, y, r, fill) {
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
    } else if (kind === 'plus') {
      var t = r * 0.38;
      ctx.rect(x - r, y - t, 2 * r, 2 * t); ctx.rect(x - t, y - r, 2 * t, 2 * r);
    } else {
      for (var j = 0; j < 6; j++) {
        var b = j * Math.PI / 3;
        ctx[j ? 'lineTo' : 'moveTo'](x + Math.cos(b) * r, y + Math.sin(b) * r);
      }
    }
    ctx.closePath();
    ctx.fill();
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
  function roundRect(x, y, w, h, r, fill) { ctx.fillStyle = fill; rr(x, y, w, h, r); ctx.fill(); }
  function line(x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  function dashedLine(x0, y0, x1, y1, c) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([c * 0.3, c * 0.25]);
    line(x0, y0, x1, y1); ctx.setLineDash([]);
  }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  /* ---------------- HUD and overlays ---------------- */

  function updateHud() {
    $('level').textContent = 'Level ' + levelNum;
    $('left').textContent = state.queue.length + ' waiting';
    $('undo').textContent = 'Undo (' + undosLeft + ')';
    $('undo').disabled = !undosLeft || !undoStack.length;
    $('prev').disabled = levelNum <= 1;
    $('next').disabled = levelNum > (save.best || 0);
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
  function hideOverlay() { overlayShown = false; $('overlay').hidden = true; if (view) wake(); }

  function win() {
    save.best = Math.max(save.best || 0, levelNum);
    writeSave();
    buzz([20, 40, 20]);
    showOverlay('Everyone got a ride!', 'Level ' + levelNum + ' cleared.', [
      { label: 'Replay', action: function () { startLevel(levelNum); } },
      { label: 'Next level', primary: true, action: function () { startLevel(levelNum + 1); } }
    ]);
  }
  function lose() {
    var opts = [{ label: 'Try again', primary: true, action: function () { startLevel(levelNum); } }];
    if (undosLeft && undoStack.length) opts.unshift({ label: 'Undo', action: function () { hideOverlay(); undo(); } });
    showOverlay('Curb is jammed', 'Every loading bay is taken and nobody in the yellow pickup zone fits.', opts);
  }
  function help() {
    showOverlay('How to play',
      '<p>Tap a car to drive it out of the lot. It can only go <b>straight ahead</b>, the way its windshield faces, and only if nothing is in the way.</p>' +
      '<p>Cars wait in the loading bays. Anyone standing in the yellow <b>pickup zone</b> (up to 5 people) hops into a waiting car of their colour. Full cars drive off and free the bay.</p>' +
      '<p>If every bay is taken and nobody in the zone has a ride, the curb is jammed. Plan which cars to pull out, and when.</p>',
      [{ label: 'Play', primary: true, action: function () { save.seenHelp = true; writeSave(); hideOverlay(); } }]);
  }

  function undo() {
    if (!undosLeft || !undoStack.length || overlayShown) return;
    undosLeft--;
    state = undoStack.pop();
    rebuildView();
    updateHud();
    wake();
  }

  $('undo').addEventListener('click', undo);
  $('restart').addEventListener('click', function () { startLevel(levelNum); });
  $('prev').addEventListener('click', function () { if (levelNum > 1) startLevel(levelNum - 1); });
  $('next').addEventListener('click', function () { if (levelNum <= (save.best || 0)) startLevel(levelNum + 1); });
  $('help').addEventListener('click', help);
  canvas.addEventListener('touchstart', onTap, { passive: false });
  canvas.addEventListener('mousedown', function (e) { if (!e.sourceCapabilities || !e.sourceCapabilities.firesTouchEvents) onTap(e); });
  window.addEventListener('resize', function () { layout(); rebuildViewKeepingQueue(); wake(); });

  function rebuildViewKeepingQueue() {
    // On rotate/resize: snap everything to the new layout. Cars on the way finish arriving instantly.
    pendingDepart.forEach(function () { PJ.departFull(state); });
    rebuildView();
  }

  // Run frames only while something moves. An always-on loop kept the GPU busy while the
  // player was just looking at the lot, which warms phones up.
  var frameQueued = false;
  function wake() {
    if (frameQueued) return;
    frameQueued = true;
    lastTick = 0;                                         // no catch-up jump after sleeping
    requestAnimationFrame(frame);
  }
  function moving(now) {
    if (busy() || view.leaving.length) return true;
    if (now - view.flashBays < 500 || (view.flashCar && now - view.flashCar.t < 600)) return true;
    for (var id in view.shake) if (now - view.shake[id] < 350) return true;
    var targets = queueTargets();
    for (var i = 0; i < view.queue.length; i++) {
      if (Math.abs(targets[i].x - view.queue[i].x) > 0.01 || Math.abs(targets[i].y - view.queue[i].y) > 0.01) return true;
    }
    // Someone in the loading zone can board a car already waiting in a bay.
    return PJ.canBoard(state);
  }
  function frame(now) {
    frameQueued = false;
    var dt = Math.min(0.05, (now - (lastTick || now)) / 1000);
    lastTick = now;
    step(dt, now);
    draw(now);
    if (moving(now)) { frameQueued = true; requestAnimationFrame(frame); }   // keep the clock running
  }

  // Debug/test hook: lets automated tests drive the game.
  window.__pickupJam = {
    get state() { return state; },
    get level() { return level; },
    tapCell: function (cx, cy) {
      var rect = canvas.getBoundingClientRect();
      return { x: rect.left + L.gx + (cx + 0.5) * L.c, y: rect.top + L.gy + (cy + 0.5) * L.c };
    },
    start: startLevel
  };

  boardTimer = 0;
  startLevel(levelNum);
  if (!save.seenHelp) help();
  wake();
})();
