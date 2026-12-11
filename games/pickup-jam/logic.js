/* Pickup Jam: game rules and level generator.
 * Pure logic, no DOM. Loaded by the page as a plain script (window.PJ)
 * and by Node tests via require().
 */
(function (root) {
  'use strict';

  var DIRS = {
    up: { dx: 0, dy: -1 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 },
    right: { dx: 1, dy: 0 }
  };

  var SEATS_BY_LENGTH = { 2: 4, 3: 6 };
  var ZONE = 5; // people standing in the loading zone; any of them can board

  // Small, fast, seeded RNG so every level number always builds the same puzzle.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, n) { return Math.floor(rng() * n); }

  function shuffle(rng, arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = randInt(rng, i + 1);
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // Cells covered by a car. (x, y) is the rear-most cell; the car extends toward its facing direction.
  function carCells(car) {
    var d = DIRS[car.dir];
    var cells = [];
    for (var i = 0; i < car.len; i++) cells.push({ x: car.x + d.dx * i, y: car.y + d.dy * i });
    return cells;
  }

  function buildOccupancy(w, h, cars) {
    var occ = new Array(w * h).fill(-1);
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (c.gone) continue;
      var cells = carCells(c);
      for (var k = 0; k < cells.length; k++) occ[cells[k].y * w + cells[k].x] = c.id;
    }
    return occ;
  }

  // Returns null if the car can drive straight out of the lot, otherwise the id of the first car in the way.
  function blockerOf(level, cars, car, occ) {
    occ = occ || buildOccupancy(level.w, level.h, cars);
    var d = DIRS[car.dir];
    var x = car.x + d.dx * car.len, y = car.y + d.dy * car.len;
    while (x >= 0 && y >= 0 && x < level.w && y < level.h) {
      var o = occ[y * level.w + x];
      if (o !== -1 && o !== car.id) return o;
      x += d.dx; y += d.dy;
    }
    return null;
  }

  function levelParams(n) {
    // Starts at 5x5 with 5 colours; lots grow and get busier over the first ~15 levels.
    var w = n <= 3 ? 5 : n <= 7 ? 6 : n <= 12 ? 7 : 8;
    var h = Math.min(w + (n >= 4 ? 1 : 0), 9);
    return {
      w: w,
      h: h,
      colors: n <= 5 ? 5 : n <= 11 ? 6 : 7,
      bays: n <= 4 ? 3 : n >= 15 ? 5 : 4,
      maxRandomWin: n <= 2 ? 0.4 : n <= 6 ? 0.25 : n <= 12 ? 0.12 : 0.06,
      zone: ZONE,
      open: n <= 2 ? 3 : n <= 5 ? 4 : n <= 14 ? 4 : 5, // how many cars' passengers are mixed together in the line
      mix: Math.min(0.35 + n * 0.03, 0.8),     // how often a passenger is swapped a few places back
      fill: Math.min(0.78 + n * 0.01, 0.92),   // chance to start a car at each free spot in a row
      perp: n <= 2 ? 0.12 : 0.18,              // chance that a spot gets a cross-wise blocker instead
      bands: n >= 8 ? 2 : 1,                   // later lots split into two zones with different row directions
      minCars: Math.floor(w * h * 0.27)
    };
  }

  // Place a car given its cells along a row: (u, v) is the first cell, `along` the row axis,
  // len cells, facing +1 or -1 along that axis.
  function makeCar(horizRow, u, v, len, sign, alongRow) {
    var dir, x, y;
    if (alongRow) {
      var rear = sign > 0 ? u : u + len - 1;
      if (horizRow) { x = rear; y = v; dir = sign > 0 ? 'right' : 'left'; }
      else { x = v; y = rear; dir = sign > 0 ? 'down' : 'up'; }
    } else {
      var rearV = sign > 0 ? v : v + len - 1;
      if (horizRow) { x = u; y = rearV; dir = sign > 0 ? 'down' : 'up'; }
      else { x = rearV; y = u; dir = sign > 0 ? 'right' : 'left'; }
    }
    return { x: x, y: y, len: len, dir: dir };
  }

  // Fill a rectangular zone with rows of mostly same-direction cars plus some cross-wise blockers.
  function fillZone(rng, p, occ, cars, zone, horizRow) {
    var uMin = horizRow ? zone.x0 : zone.y0, uMax = horizRow ? zone.x1 : zone.y1;
    var vMin = horizRow ? zone.y0 : zone.x0, vMax = horizRow ? zone.y1 : zone.x1;
    var vLimit = horizRow ? p.h : p.w;
    var zoneSign = rng() < 0.5 ? 1 : -1;
    function free(car) {
      return carCells(car).every(function (c) {
        return c.x >= 0 && c.y >= 0 && c.x < p.w && c.y < p.h && occ[c.y * p.w + c.x] === -1;
      });
    }
    function put(car) {
      car.id = cars.length;
      carCells(car).forEach(function (c) { occ[c.y * p.w + c.x] = car.id; });
      cars.push(car);
    }
    for (var v = vMin; v < vMax; v++) {
      // Most rows in a zone face the same way, so cars queue up nose to tail.
      var rowSign = rng() < 0.8 ? zoneSign : -zoneSign;
      var u = uMin;
      while (u < uMax) {
        if (rng() > p.fill) { u++; continue; }
        if (rng() < p.perp && v + 1 < vLimit) {
          var blocker = makeCar(horizRow, u, v, 2, rng() < 0.5 ? 1 : -1, false);
          if (free(blocker)) { put(blocker); u++; continue; }
        }
        var len = rng() < 0.25 ? 3 : 2;
        if (u + len > uMax) len = uMax - u;
        if (len < 2) { u++; continue; }
        var sign = rng() < 0.9 ? rowSign : -rowSign;
        var car = makeCar(horizRow, u, v, len, sign, true);
        if (free(car)) { put(car); u += len; } else u++;
      }
    }
  }

  function tryLayout(rng, p) {
    var cars = [];
    var occ = new Array(p.w * p.h).fill(-1);
    var horiz = rng() < 0.5;
    if (p.bands === 1) {
      fillZone(rng, p, occ, cars, { x0: 0, y0: 0, x1: p.w, y1: p.h }, horiz);
    } else if (rng() < 0.5) {
      var cut = Math.floor(p.h / 2) + (rng() < 0.5 ? 0 : 1);
      fillZone(rng, p, occ, cars, { x0: 0, y0: 0, x1: p.w, y1: cut }, horiz);
      fillZone(rng, p, occ, cars, { x0: 0, y0: cut, x1: p.w, y1: p.h }, rng() < 0.6 ? !horiz : horiz);
    } else {
      var cutX = Math.floor(p.w / 2);
      fillZone(rng, p, occ, cars, { x0: 0, y0: 0, x1: cutX, y1: p.h }, horiz);
      fillZone(rng, p, occ, cars, { x0: cutX, y0: 0, x1: p.w, y1: p.h }, rng() < 0.6 ? !horiz : horiz);
    }
    // Drop cars that can never get out (e.g. two cars nose to nose), then re-number.
    var level = { w: p.w, h: p.h };
    var live = cars.slice();
    var progress = true;
    var cleared = [];
    while (progress) {
      progress = false;
      var o = buildOccupancy(p.w, p.h, live);
      for (var i = 0; i < live.length; i++) {
        if (blockerOf(level, live, live[i], o) === null) {
          cleared.push(live[i]);
          live.splice(i, 1);
          progress = true;
          break;
        }
      }
    }
    var keep = cars.filter(function (c) { return cleared.indexOf(c) !== -1; });
    keep.forEach(function (c, i) { c.id = i; });
    return keep;
  }

  // Pick a random exit order that the lot geometry allows.
  function randomExitOrder(rng, level, cars) {
    var live = cars.map(function (c) { return Object.assign({}, c); });
    var order = [];
    while (live.length) {
      var o = buildOccupancy(level.w, level.h, live);
      var free = live.filter(function (c) { return blockerOf(level, live, c, o) === null; });
      if (!free.length) return null;
      var pick = free[randInt(rng, free.length)];
      order.push(pick.id);
      live.splice(live.indexOf(pick), 1);
    }
    return order;
  }

  // Build the passenger queue by playing the intended order with `openLimit` cars open at once.
  // Each passenger goes to the earliest-tapped open car of their colour, the same rule the game uses.
  // generateLevel then stirs the line a little and checks the intended order still wins.
  function buildQueue(rng, cars, order, bays, openLimit) {
    var open = [];
    var next = 0;
    var queue = [];
    var maxOpen = openLimit || Math.max(1, bays - 1);
    function fill() {
      while (open.length < maxOpen && next < order.length) {
        var c = cars[order[next++]];
        open.push({ id: c.id, color: c.color, left: c.seats });
      }
    }
    fill();
    while (open.length) {
      var total = open.reduce(function (s, o) { return s + o.left; }, 0);
      var r = rng() * total;
      var chosen = open[0];
      for (var i = 0; i < open.length; i++) { r -= open[i].left; if (r < 0) { chosen = open[i]; break; } }
      var color = chosen.color;
      var target = open.filter(function (o) { return o.color === color; })[0];
      queue.push(color);
      target.left--;
      if (target.left === 0) {
        open.splice(open.indexOf(target), 1);
        fill();
      }
    }
    return queue;
  }

  function generateLevel(n) {
    var p = levelParams(n);
    var rng = mulberry32(n * 7919 + 104729);
    var best = null, candidates = 0;
    for (var tries = 0; tries < 200; tries++) {
      var cars = tryLayout(rng, p);
      if (cars.length < p.minCars) continue;
      // Every colour appears at least once; the rest are random.
      var palette = shuffle(rng, [0, 1, 2, 3, 4, 5, 6]).slice(0, p.colors);
      cars.forEach(function (c, i) {
        c.color = i < palette.length ? palette[i] : palette[randInt(rng, palette.length)];
        c.seats = SEATS_BY_LENGTH[c.len];
      });
      shuffle(rng, cars).forEach(function (c, i) { c.id = i; });
      cars.sort(function (a, b) { return a.id - b.id; });
      var level = { n: n, w: p.w, h: p.h, bays: p.bays, cars: cars };
      var order = randomExitOrder(rng, level, cars);
      if (!order) continue;
      level.zone = p.zone;
      level.solution = order;
      // Passengers can wait in the loading zone, so the line can be out of order by a few places.
      // Stir it, and keep the result only if the intended order still wins.
      for (var stir = 0; stir < 20; stir++) {
        var q = buildQueue(rng, cars, order, p.bays, p.open);
        for (var i = 0; i < q.length; i++) {
          if (rng() < p.mix) {
            var j = Math.min(q.length - 1, i + 1 + randInt(rng, p.zone));
            var t = q[i]; q[i] = q[j]; q[j] = t;
          }
        }
        level.queue = q;
        if (playThrough(level, order).won) break;
        level.queue = null;
      }
      if (!level.queue) continue;
      // Too easy if random tapping wins often: keep looking, but remember the hardest so far.
      var rate = randomWinRate(level, rng, 60);
      if (!best || rate < best.rate) best = { level: level, rate: rate };
      if (rate <= p.maxRandomWin || ++candidates >= 15) return best.level;
    }
    if (best) return best.level;
    throw new Error('Could not generate level ' + n);
  }

  // Share of games won by tapping random drivable cars whenever a bay is free. A rough difficulty gauge.
  function randomWinRate(level, rng, trials) {
    var wins = 0;
    for (var t = 0; t < trials; t++) {
      var s = newState(level);
      while (!isWon(s) && !isLost(s)) {
        var occ = buildOccupancy(level.w, level.h, s.cars);
        var free = s.cars.filter(function (c) { return !c.gone && blockerOf(level, s.cars, c, occ) === null; });
        if (!free.length || s.bays.indexOf(null) === -1) break;
        tapCar(s, free[randInt(rng, free.length)].id);
        settle(s);
      }
      if (isWon(s)) wins++;
    }
    return wins / trials;
  }

  /* ---------- Game state (logic only; the page animates on top of it) ---------- */

  function newState(level) {
    return {
      level: level,
      cars: level.cars.map(function (c) { return Object.assign({ gone: false }, c); }),
      bays: new Array(level.bays).fill(null), // { carId, left, arrived }
      queue: level.queue.slice(),
      boarded: 0,
      tapSeq: 0
    };
  }

  function cloneState(s) {
    return {
      level: s.level,
      cars: s.cars.map(function (c) { return Object.assign({}, c); }),
      bays: s.bays.map(function (b) { return b && Object.assign({}, b); }),
      queue: s.queue.slice(),
      boarded: s.boarded,
      tapSeq: s.tapSeq
    };
  }

  // Try to send a car out. Returns { ok, reason, blocker, bay }.
  function tapCar(s, carId) {
    var car = s.cars[carId];
    if (!car || car.gone) return { ok: false, reason: 'gone' };
    var blocker = blockerOf(s.level, s.cars, car);
    if (blocker !== null) return { ok: false, reason: 'blocked', blocker: blocker };
    var bay = s.bays.indexOf(null);
    if (bay === -1) return { ok: false, reason: 'full' };
    car.gone = true;
    s.tapSeq = (s.tapSeq || 0) + 1;
    s.bays[bay] = { carId: carId, color: car.color, left: car.seats, arrived: false, seq: s.tapSeq };
    return { ok: true, bay: bay };
  }

  function arrive(s, bay) {
    if (s.bays[bay]) s.bays[bay].arrived = true;
  }

  // Board the front passenger if possible. Among parked cars of the right colour, the one tapped first fills first. Returns { bay, color, full } or null.
  function zoneSize(s) { return Math.min(s.level.zone || 1, s.queue.length); }

  // The bay that a passenger of this colour would board, or -1.
  function bayFor(s, color) {
    var best = -1;
    for (var i = 0; i < s.bays.length; i++) {
      var b = s.bays[i];
      if (b && b.arrived && b.left > 0 && b.color === color) {
        if (best === -1 || b.seq < s.bays[best].seq) best = i;
      }
    }
    return best;
  }

  // Board one passenger from the loading zone (the first `level.zone` people in line), if anyone fits.
  // The person who has waited longest goes first. Returns { bay, color, full, carId, index } or null.
  function boardOne(s) {
    var z = zoneSize(s);
    for (var k = 0; k < z; k++) {
      var color = s.queue[k];
      var best = bayFor(s, color);
      if (best === -1) continue;
      s.queue.splice(k, 1);
      s.boarded++;
      var bb = s.bays[best];
      bb.left--;
      return { bay: best, color: color, full: bb.left === 0, carId: bb.carId, index: k };
    }
    return null;
  }

  function canBoard(s) {
    for (var k = 0; k < zoneSize(s); k++) if (bayFor(s, s.queue[k]) !== -1) return true;
    return false;
  }

  function departFull(s) {
    var left = [];
    for (var i = 0; i < s.bays.length; i++) {
      if (s.bays[i] && s.bays[i].left === 0) { left.push({ bay: i, carId: s.bays[i].carId }); s.bays[i] = null; }
    }
    return left;
  }

  function isWon(s) { return s.queue.length === 0; }

  // Lost when every bay holds a parked car and none of them fits anyone in the loading zone.
  function isLost(s) {
    if (!s.queue.length) return false;
    for (var i = 0; i < s.bays.length; i++) {
      var b = s.bays[i];
      if (!b || !b.arrived || b.left === 0) return false;
    }
    return !canBoard(s);
  }

  // Run everything that happens without player input until things settle.
  function settle(s) {
    for (var i = 0; i < s.bays.length; i++) arrive(s, i);
    while (true) {
      var r = boardOne(s);
      if (!r) break;
      departFull(s);
    }
    departFull(s);
  }

  // Play a list of taps with instant settling. Used by tests.
  function playThrough(level, taps) {
    var s = newState(level);
    for (var i = 0; i < taps.length; i++) {
      var r = tapCar(s, taps[i]);
      if (!r.ok) return { won: false, failedAt: i, reason: r.reason, state: s };
      settle(s);
      if (isLost(s)) return { won: false, failedAt: i, reason: 'lost', state: s };
    }
    return { won: isWon(s), state: s };
  }

  var api = {
    DIRS: DIRS,
    carCells: carCells,
    blockerOf: blockerOf,
    generateLevel: generateLevel,
    levelParams: levelParams,
    newState: newState,
    cloneState: cloneState,
    tapCar: tapCar,
    arrive: arrive,
    boardOne: boardOne,
    canBoard: canBoard,
    ZONE: ZONE,
    departFull: departFull,
    isWon: isWon,
    isLost: isLost,
    settle: settle,
    playThrough: playThrough
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PJ = api;
})(this);
