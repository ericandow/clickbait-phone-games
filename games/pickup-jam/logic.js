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
    // Gentle ramp: small lots with few colours first, bigger and busier later.
    if (n === 1) return { w: 4, h: 4, colors: 2, bays: 4, density: 0.6, minCars: 4 };
    if (n === 2) return { w: 5, h: 5, colors: 3, bays: 4, density: 0.65, minCars: 6 };
    var size = Math.min(5 + Math.floor((n - 1) / 5), 8);
    return {
      w: size,
      h: Math.min(size + (n >= 6 ? 1 : 0), 9),
      colors: Math.min(3 + Math.floor((n - 1) / 5), 7),
      bays: n >= 15 ? 5 : 4,
      density: Math.min(0.7 + n * 0.01, 0.86),
      minCars: Math.floor(size * Math.min(size + (n >= 6 ? 1 : 0), 9) * 0.25)
    };
  }

  function tryLayout(rng, p) {
    var cars = [];
    var occ = new Array(p.w * p.h).fill(-1);
    var target = Math.floor(p.w * p.h * p.density);
    var filled = 0;
    var dirs = ['up', 'down', 'left', 'right'];
    var spots = [];
    for (var pass = 0; pass < 3; pass++) for (var si = 0; si < p.w * p.h; si++) spots.push(si);
    shuffle(rng, spots);
    for (var attempt = 0; attempt < spots.length && filled < target; attempt++) {
      var len = rng() < 0.25 ? 3 : 2;
      var dir = dirs[randInt(rng, 4)];
      var car = { id: cars.length, x: spots[attempt] % p.w, y: Math.floor(spots[attempt] / p.w), len: len, dir: dir };
      var cells = carCells(car);
      var ok = cells.every(function (c) {
        return c.x >= 0 && c.y >= 0 && c.x < p.w && c.y < p.h && occ[c.y * p.w + c.x] === -1;
      });
      if (!ok) continue;
      cells.forEach(function (c) { occ[c.y * p.w + c.x] = car.id; });
      cars.push(car);
      filled += len;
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

  // Build the passenger queue by playing the intended order with (bays - 1) cars open at once.
  // Each passenger goes to the earliest-arrived open car of their colour, the same rule the game uses,
  // so following `solution` with one spare bay always works.
  function buildQueue(rng, cars, order, bays) {
    var open = [];
    var next = 0;
    var queue = [];
    var maxOpen = Math.max(1, bays - 1);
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
      level.queue = buildQueue(rng, cars, order, p.bays);
      level.solution = order;
      return level;
    }
    throw new Error('Could not generate level ' + n);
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
  function boardOne(s) {
    if (!s.queue.length) return null;
    var color = s.queue[0];
    var best = -1;
    for (var i = 0; i < s.bays.length; i++) {
      var b = s.bays[i];
      if (b && b.arrived && b.left > 0 && b.color === color) {
        if (best === -1 || b.seq < s.bays[best].seq) best = i;
      }
    }
    if (best === -1) return null;
    s.queue.shift();
    s.boarded++;
    var bb = s.bays[best];
    bb.left--;
    return { bay: best, color: color, full: bb.left === 0, carId: bb.carId };
  }

  function departFull(s) {
    var left = [];
    for (var i = 0; i < s.bays.length; i++) {
      if (s.bays[i] && s.bays[i].left === 0) { left.push({ bay: i, carId: s.bays[i].carId }); s.bays[i] = null; }
    }
    return left;
  }

  function isWon(s) { return s.queue.length === 0; }

  // Lost when every bay holds a parked car and none of them fits the front passenger.
  function isLost(s) {
    if (!s.queue.length) return false;
    for (var i = 0; i < s.bays.length; i++) {
      var b = s.bays[i];
      if (!b || !b.arrived || b.left === 0) return false;
      if (b.color === s.queue[0]) return false;
    }
    return true;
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
    departFull: departFull,
    isWon: isWon,
    isLost: isLost,
    settle: settle,
    playThrough: playThrough
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PJ = api;
})(this);
