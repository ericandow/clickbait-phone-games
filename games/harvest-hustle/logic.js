/* Harvest Hustle: farm simulation. Pure logic, no DOM.
 * Loaded by the page as a plain script (window.HH) and by Node tests via require().
 *
 * The world is measured in tiles (1 unit = 1 crop tile). y grows downwards.
 * The player walks through ripe crops to harvest them into a basket, drops
 * them at the farm stand, which sells them one at a time onto a cash pile.
 * Walking onto the pile picks the cash up; standing on an upgrade pad pays
 * into it a bit at a time. Locked fields open after standing in them for a
 * while. Farmhands harvest fields into the barn, haulers carry barn crops to
 * the stand.
 */
(function (root) {
  'use strict';

  var W = 20, H = 30;
  var ROAD_Y = 27.5;

  // Crop kinds. grow = seconds from planted to ripe. price = $ per crop at the stand.
  var CROPS = [
    { id: 'wheat', name: 'Wheat', emoji: '🌾', grow: 4, price: 1, color: '#e7c15a' },
    { id: 'carrot', name: 'Carrots', emoji: '🥕', grow: 6, price: 2, color: '#f08a2c' },
    { id: 'tomato', name: 'Tomatoes', emoji: '🍅', grow: 8, price: 4, color: '#e2453a' },
    { id: 'corn', name: 'Corn', emoji: '🌽', grow: 10, price: 6, color: '#f2d33b' },
    { id: 'pumpkin', name: 'Pumpkins', emoji: '🎃', grow: 14, price: 10, color: '#ee7d1f' },
    { id: 'berry', name: 'Strawberries', emoji: '🍓', grow: 12, price: 15, color: '#e8344f' }
  ];

  // Fields: rectangles of crop tiles. unlock = seconds of standing in it to open.
  var FIELDS = [
    { crop: 0, x: 1.5, y: 17, w: 6, h: 4, unlock: 0 },
    { crop: 1, x: 12.5, y: 17, w: 6, h: 4, unlock: 12 },
    { crop: 2, x: 1.5, y: 10, w: 6, h: 4, unlock: 20 },
    { crop: 3, x: 12.5, y: 10, w: 6, h: 4, unlock: 30 },
    { crop: 4, x: 1.5, y: 3, w: 6, h: 4, unlock: 45 },
    { crop: 5, x: 12.5, y: 3, w: 6, h: 4, unlock: 60 }
  ];

  // Buildings are solid. zone = where you stand to use it.
  var STAND = { x: 7.5, y: 23.4, w: 5, h: 2.4, drop: { x: 7.8, y: 22.0, w: 4.4, h: 1.3 } };
  var CASH = { x: 13.0, y: 23.6, w: 2.2, h: 2.0 };
  var BARN = { x: 8.2, y: 10.2, w: 3.6, h: 3.0, door: { x: 8.4, y: 13.3, w: 3.2, h: 1.3 } };

  var PAD = 1.3; // pad size

  function fieldMult(i) { return [1, 2.5, 6, 14, 32, 70][i]; }

  // Upgrades. Each has a pad position, a list of costs (one per level) and
  // optionally a requirement. Level 0 = not bought.
  var UPGRADES = [
    { id: 'basket', name: 'Bigger basket', x: 2.4, y: 24.4, costs: [12, 40, 110, 300, 800],
      info: function (l) { return 'Carry ' + basketCap(l + 1); } },
    { id: 'boots', name: 'Running boots', x: 4.6, y: 24.4, costs: [20, 70, 200, 600],
      info: function (l) { return 'Walk faster'; } },
    { id: 'sickle', name: 'Wide sickle', x: 6.8, y: 24.4, costs: [35, 150, 600],
      info: function (l) { return 'Harvest a wider path'; } },
    { id: 'counter', name: 'Faster till', x: 2.4, y: 26.4, costs: [25, 90, 260, 700, 1800],
      info: function (l) { return 'Sell ' + (1 / sellTime(l + 1)).toFixed(1) + ' crops/s'; } },
    { id: 'sign', name: 'Fancy sign', x: 4.6, y: 26.4, costs: [60, 200, 650, 2000],
      info: function (l) { return 'Prices +' + Math.round((priceMult(l + 1) - 1) * 100) + '%'; } },
    { id: 'barn', name: 'Build the barn', x: 10, y: 11.7, costs: [80], big: true,
      req: function (s) { return s.fields[1].open; },
      info: function () { return 'Farmhands store crops here'; } },
    { id: 'hauler', name: 'Hire a hauler', x: 10, y: 17.9, costs: [150, 500, 1500],
      req: function (s) { return s.lv.barn > 0; },
      info: function (l) { return 'Carries ' + haulerCap(l + 1) + ' barn crops to the stand'; } },
    { id: 'barncap', name: 'Bigger barn', x: 10, y: 20.1, costs: [100, 400, 1500],
      req: function (s) { return s.lv.barn > 0; },
      info: function (l) { return 'Barn holds ' + barnCap(l + 1); } },
    { id: 'ribbon', name: 'County Fair Blue Ribbon', x: 10, y: 6.0, costs: [15000], big: true,
      req: function (s) { return s.fields[5].open; },
      info: function () { return 'Win the fair!'; } }
  ];
  FIELDS.forEach(function (f, i) {
    var m = fieldMult(i);
    var py = f.y + f.h + 1.0;
    UPGRADES.push({ id: 'hand' + i, field: i, name: 'Farmhand', x: f.x + 1.4, y: py,
      costs: [50, 150, 450].map(function (c) { return Math.round(c * m); }),
      req: function (s) { return s.fields[i].open && s.lv.barn > 0; },
      info: function (l) { return l === 0 ? 'Harvests ' + CROPS[f.crop].name.toLowerCase() + ' into the barn' : 'Carries more, walks faster'; } });
    UPGRADES.push({ id: 'water' + i, field: i, name: 'Sprinklers', x: f.x + f.w - 1.4, y: py,
      costs: [30, 120, 400].map(function (c) { return Math.round(c * m); }),
      req: function (s) { return s.fields[i].open; },
      info: function (l) { return 'Crops grow ' + Math.round((1 - growMult(l + 1)) * 100) + '% faster'; } });
  });
  var UP_BY_ID = {};
  UPGRADES.forEach(function (u) { UP_BY_ID[u.id] = u; });

  function basketCap(l) { return [8, 14, 22, 34, 50, 75][l]; }
  function playerSpeed(l) { return [3.2, 3.8, 4.4, 5.0, 5.6][l]; }
  function reach(l) { return [0.65, 0.95, 1.3, 1.7][l]; }
  function sellTime(l) { return [1.0, 0.75, 0.55, 0.4, 0.3, 0.22][l]; }
  function priceMult(l) { return [1, 1.25, 1.6, 2.0, 2.5][l]; }
  function haulerCap(l) { return [0, 10, 20, 40][l]; }
  function barnCap(l) { return [40, 80, 160, 320][l]; }
  function growMult(l) { return [1, 0.8, 0.62, 0.48][l]; }
  function handCap(l) { return [0, 4, 8, 14][l]; }
  function handSpeed(l) { return [0, 1.6, 2.1, 2.7][l]; }

  // Timings (seconds).
  var DROP_EACH = 0.12;     // per crop dropped at the stand / barn
  var LOAD_EACH = 0.1;      // per crop loaded from the barn
  var PAY_DELAY = 0.6;      // standing still on a pad before money flows
  var PAY_TIME = 2.2;       // a full purchase takes about this long
  var CASH_TIME = 0.8;      // picking up the whole pile

  function newState() {
    var s = {
      t: 0, money: 0, cash: 0,
      p: { x: 10, y: 22.5, dx: 0, dy: 1, carry: [], moving: false },
      fields: FIELDS.map(function (f, i) {
        var tiles = [];
        for (var k = 0; k < f.w * f.h; k++) tiles.push(i === 0 ? 0.4 + 0.6 * ((k * 7) % 5) / 4 : 0);
        return { open: f.unlock === 0, prog: 0, tiles: tiles };
      }),
      lv: {}, paid: {},
      shelf: [], sellT: 0,
      barn: [],
      hands: FIELDS.map(function () { return null; }),
      haulers: [],
      act: { dropT: 0, payT: 0, padId: null, loadT: 0 },
      stats: { harvested: 0, sold: 0, earned: 0 },
      won: false,
      events: []
    };
    UPGRADES.forEach(function (u) { s.lv[u.id] = 0; s.paid[u.id] = 0; });
    return s;
  }

  function inRect(x, y, r, pad) {
    pad = pad || 0;
    return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
  }
  function padRect(u) {
    var sz = u.big ? PAD * 1.6 : PAD;
    return { x: u.x - sz / 2, y: u.y - sz / 2, w: sz, h: sz };
  }
  function fieldRect(i) { var f = FIELDS[i]; return { x: f.x, y: f.y, w: f.w, h: f.h }; }
  function tilePos(i, k) {
    var f = FIELDS[i];
    return { x: f.x + (k % f.w) + 0.5, y: f.y + Math.floor(k / f.w) + 0.5 };
  }

  function padVisible(s, u) {
    if (s.lv[u.id] >= u.costs.length) return false;
    return !u.req || u.req(s);
  }
  function padCost(s, u) { return u.costs[s.lv[u.id]]; }

  function solids(s) {
    var list = [STAND];
    if (s.lv.barn > 0) list.push(BARN);
    return list;
  }

  // Push a circle out of solid rectangles and keep it in the world.
  function collide(s, o, r) {
    solids(s).forEach(function (b) {
      var cx = Math.max(b.x, Math.min(o.x, b.x + b.w));
      var cy = Math.max(b.y, Math.min(o.y, b.y + b.h));
      var dx = o.x - cx, dy = o.y - cy, d = Math.hypot(dx, dy);
      if (d < r) {
        if (d < 1e-6) { o.y = b.y - r; return; }
        o.x = cx + dx / d * r; o.y = cy + dy / d * r;
      }
    });
    o.x = Math.max(r, Math.min(W - r, o.x));
    o.y = Math.max(r, Math.min(ROAD_Y - r, o.y));
  }

  function moveToward(o, tx, ty, speed, dt) {
    var dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy);
    var step = speed * dt;
    if (d <= step) { o.x = tx; o.y = ty; return true; }
    o.x += dx / d * step; o.y += dy / d * step;
    o.dx = dx / d; o.dy = dy / d;
    return false;
  }

  function harvestAround(s, x, y, r, carry, cap, who) {
    var got = 0;
    for (var i = 0; i < FIELDS.length; i++) {
      if (!s.fields[i].open) continue;
      var f = FIELDS[i];
      if (!inRect(x, y, fieldRect(i), r)) continue;
      var tiles = s.fields[i].tiles;
      for (var k = 0; k < tiles.length && carry.length < cap; k++) {
        if (tiles[k] < 1) continue;
        var tp = tilePos(i, k);
        if (Math.hypot(tp.x - x, tp.y - y) <= r + 0.35) {
          tiles[k] = 0;
          carry.push(f.crop);
          got++;
          s.events.push({ type: 'harvest', who: who, x: tp.x, y: tp.y, crop: f.crop });
        }
      }
    }
    return got;
  }

  function cropValue(s, c) { return CROPS[c].price * priceMult(s.lv.sign); }

  /* ---------- One simulation step. input = {x, y} joystick vector (length <= 1) ---------- */
  function step(s, dt, input) {
    s.t += dt;
    var p = s.p, a = s.act;

    // Grow crops.
    for (var i = 0; i < FIELDS.length; i++) {
      var fs = s.fields[i];
      if (!fs.open) continue;
      var g = dt / (CROPS[FIELDS[i].crop].grow * growMult(s.lv['water' + i]));
      for (var k = 0; k < fs.tiles.length; k++) if (fs.tiles[k] < 1) fs.tiles[k] = Math.min(1, fs.tiles[k] + g);
    }

    // Player movement.
    var ix = input ? input.x : 0, iy = input ? input.y : 0;
    var mag = Math.hypot(ix, iy);
    p.moving = mag > 0.15;
    if (p.moving) {
      if (mag > 1) { ix /= mag; iy /= mag; mag = 1; }
      var sp = playerSpeed(s.lv.boots);
      p.x += ix * sp * dt; p.y += iy * sp * dt;
      p.dx = ix / mag; p.dy = iy / mag;
      collide(s, p, 0.35);
    }

    // Harvest by walking through.
    var cap = basketCap(s.lv.basket);
    s.stats.harvested += harvestAround(s, p.x, p.y, reach(s.lv.sickle), p.carry, cap, 'p');

    // Drop crops at the stand, one at a time.
    if (p.carry.length && inRect(p.x, p.y, STAND.drop)) {
      a.dropT += dt;
      while (a.dropT >= DROP_EACH && p.carry.length) {
        a.dropT -= DROP_EACH;
        var c = p.carry.pop();
        s.shelf.push(c);
        s.events.push({ type: 'drop', crop: c, from: 'p' });
      }
    } else a.dropT = 0;

    // Load crops from the barn.
    if (s.lv.barn > 0 && s.barn.length && p.carry.length < cap && inRect(p.x, p.y, BARN.door)) {
      a.loadT += dt;
      while (a.loadT >= LOAD_EACH && s.barn.length && p.carry.length < cap) {
        a.loadT -= LOAD_EACH;
        p.carry.push(s.barn.pop());
      }
    } else a.loadT = 0;

    // Pick up cash.
    if (s.cash > 0 && inRect(p.x, p.y, CASH, 0.2)) {
      var take = Math.min(s.cash, Math.max(25, s.cash / CASH_TIME) * dt);
      if (s.cash - take < 0.5) take = s.cash;
      s.cash -= take; s.money += take;
      s.events.push({ type: 'cash', amount: take });
    }

    // Pay into an upgrade pad while standing on it.
    var on = null;
    for (var u = 0; u < UPGRADES.length; u++) {
      var up = UPGRADES[u];
      if (padVisible(s, up) && inRect(p.x, p.y, padRect(up))) { on = up; break; }
    }
    if (on && on.id === a.padId) {
      a.payT += dt;
      if (a.payT >= PAY_DELAY && s.money >= 0.01) {
        var cost = padCost(s, on);
        var rate = Math.max(cost / PAY_TIME, 8);
        var pay = Math.min(rate * dt, s.money, cost - s.paid[on.id]);
        s.money -= pay; s.paid[on.id] += pay;
        if (pay > 0) s.events.push({ type: 'pay', id: on.id, amount: pay });
        if (s.paid[on.id] >= cost - 1e-6) buy(s, on);
      }
    } else { a.padId = on ? on.id : null; a.payT = 0; }

    // Unlock locked fields by standing inside them.
    for (i = 0; i < FIELDS.length; i++) {
      fs = s.fields[i];
      if (fs.open || !canUnlock(s, i)) continue;
      if (inRect(p.x, p.y, fieldRect(i))) {
        fs.prog += dt;
        if (fs.prog >= FIELDS[i].unlock) {
          fs.open = true;
          s.events.push({ type: 'unlock', field: i });
        }
      }
    }

    // Stand sells crops.
    if (s.shelf.length) {
      s.sellT += dt;
      var st = sellTime(s.lv.counter);
      while (s.sellT >= st && s.shelf.length) {
        s.sellT -= st;
        var sold = s.shelf.shift();
        var v = cropValue(s, sold);
        s.cash += v; s.stats.sold++; s.stats.earned += v;
        s.events.push({ type: 'sale', crop: sold, amount: v });
      }
    } else s.sellT = 0;

    stepHands(s, dt);
    stepHaulers(s, dt);
  }

  // A locked plot can be cleared once the plot before it is open and, from the
  // third plot on, once the plot before it has a farmhand (automate, then expand).
  function canUnlock(s, i) {
    if (i === 0 || s.fields[i].open || !s.fields[i - 1].open) return false;
    return i < 2 || s.lv['hand' + (i - 1)] > 0;
  }
  // Why a locked plot can't be cleared yet, or '' if it can.
  function unlockNeed(s, i) {
    if (s.fields[i].open || canUnlock(s, i)) return '';
    if (!s.fields[i - 1].open) return 'Clear the ' + CROPS[FIELDS[i - 1].crop].name.toLowerCase() + ' first';
    if (s.lv.barn === 0) return 'Build the barn first';
    return 'Hire a ' + CROPS[FIELDS[i - 1].crop].name.toLowerCase() + ' farmhand first';
  }

  function buy(s, u) {
    s.paid[u.id] = 0;
    s.lv[u.id]++;
    s.act.payT = 0; s.act.padId = null;
    var l = s.lv[u.id];
    if (u.field !== undefined && u.id.indexOf('hand') === 0 && l === 1) {
      var f = FIELDS[u.field];
      s.hands[u.field] = { x: BARN.door.x + BARN.door.w / 2, y: BARN.door.y + 0.6, dx: 0, dy: 1, carry: [], t: 0, mode: 'pick' };
    }
    if (u.id === 'hauler') {
      while (s.haulers.length < 1) s.haulers.push({ x: 10, y: 15, dx: 0, dy: 1, carry: [], t: 0, mode: 'load' });
    }
    if (u.id === 'ribbon') s.won = true;
    s.events.push({ type: 'buy', id: u.id, level: l });
  }

  var BARN_SPOT = { x: 10, y: 14.0 };
  var STAND_SPOT = { x: 10, y: 22.6 };

  function stepHands(s, dt) {
    for (var i = 0; i < FIELDS.length; i++) {
      var h = s.hands[i];
      if (!h) continue;
      var l = s.lv['hand' + i], cap = handCap(l), sp = handSpeed(l);
      var tiles = s.fields[i].tiles;
      h.moving = false;
      if (h.mode === 'pick') {
        if (h.carry.length >= cap) { h.mode = 'deliver'; continue; }
        // Nearest ripe tile.
        var best = -1, bd = 1e9;
        for (var k = 0; k < tiles.length; k++) {
          if (tiles[k] < 1) continue;
          var tp = tilePos(i, k), d = Math.hypot(tp.x - h.x, tp.y - h.y);
          if (d < bd) { bd = d; best = k; }
        }
        if (best < 0) {
          if (h.carry.length) h.mode = 'deliver';
          else { // wait at the field edge
            var f = FIELDS[i];
            h.moving = !moveToward(h, f.x + f.w / 2, f.y + f.h - 0.5, sp, dt);
          }
          continue;
        }
        var t2 = tilePos(i, best);
        h.moving = true;
        if (moveToward(h, t2.x, t2.y, sp, dt) || bd < 0.3) {
          harvestAround(s, h.x, h.y, 0.15, h.carry, cap, 'h');
        }
      } else if (h.mode === 'deliver') {
        h.moving = true;
        if (moveToward(h, BARN_SPOT.x + (i % 2 ? 0.6 : -0.6), BARN_SPOT.y, sp, dt)) {
          h.moving = false;
          var room = barnCap(s.lv.barncap) - s.barn.length;
          if (room > 0 && h.carry.length) {
            h.t += dt;
            while (h.t >= DROP_EACH && h.carry.length && s.barn.length < barnCap(s.lv.barncap)) {
              h.t -= DROP_EACH; s.barn.push(h.carry.pop());
            }
          }
          if (!h.carry.length) { h.mode = 'pick'; h.t = 0; }
        }
      }
    }
  }

  function stepHaulers(s, dt) {
    s.haulers.forEach(function (h) {
      var l = s.lv.hauler, cap = haulerCap(l), sp = 2.2 + 0.4 * l;
      h.moving = false;
      if (h.mode === 'load') {
        if (!moveToward(h, BARN_SPOT.x, BARN_SPOT.y + 0.3, sp, dt)) { h.moving = true; return; }
        if (s.barn.length && h.carry.length < cap) {
          h.t += dt;
          while (h.t >= LOAD_EACH && s.barn.length && h.carry.length < cap) { h.t -= LOAD_EACH; h.carry.push(s.barn.pop()); }
        } else h.t = 0;
        // Leave when full, or when the barn is empty and there is something to deliver.
        if (h.carry.length >= cap || (h.carry.length && !s.barn.length)) { h.mode = 'deliver'; h.t = 0; }
      } else {
        if (!moveToward(h, STAND_SPOT.x + 1.2, STAND_SPOT.y, sp, dt)) { h.moving = true; return; }
        h.t += dt;
        while (h.t >= DROP_EACH && h.carry.length) { h.t -= DROP_EACH; s.shelf.push(h.carry.pop()); }
        if (!h.carry.length) { h.mode = 'load'; h.t = 0; }
      }
    });
  }

  // Current goal, for the hint banner. Returns {text, x, y} or null.
  function goal(s) {
    var p = s.p;
    if (s.stats.harvested < 8) return { text: 'Walk through ripe wheat to harvest it', x: 4.5, y: 19 };
    if (s.stats.sold < 1 && !s.shelf.length) return { text: 'Bring your crops to the farm stand', x: 10, y: 22.6 };
    if (s.stats.earned < 1) return { text: 'Wait for the stand to sell', x: 10, y: 22.6 };
    if (s.lv.basket === 0) {
      if (s.money + s.cash < 12) return { text: 'Sell crops and pick up the cash pile', x: 14.1, y: 24.6 };
      if (s.cash > 0 && s.money < 12) return { text: 'Pick up your cash', x: 14.1, y: 24.6 };
      return { text: 'Stand on the basket pad to buy it', x: 2.4, y: 24.4 };
    }
    if (s.lv.barn === 0 && s.fields[1].open) {
      if (s.lv.barncap === 0 && s.money + s.cash < 80) return { text: 'Save up $80 to build the barn', x: 10, y: 11.7 };
      return { text: 'Build the barn ($80)', x: 10, y: 11.7 };
    }
    if (s.lv.hand0 === 0 && s.lv.barn > 0) return { text: 'Hire a farmhand for the wheat', x: UP_BY_ID.hand0.x, y: UP_BY_ID.hand0.y };
    if (s.lv.hauler === 0 && s.lv.barn > 0 && s.barn.length > 10) return { text: 'Hire a hauler to empty the barn, or carry it yourself', x: 10, y: 17.9 };
    for (var i = 1; i < FIELDS.length; i++) {
      if (s.fields[i].open) continue;
      var c = FIELDS[i], r = fieldRect(i), need = unlockNeed(s, i);
      if (need) {
        var hu = UP_BY_ID['hand' + (i - 1)];
        return { text: need + ' to open the ' + CROPS[c.crop].name.toLowerCase(), x: hu.x, y: hu.y };
      }
      return { text: 'Stand in the ' + CROPS[c.crop].name.toLowerCase() + ' plot to clear it', x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
    if (!s.won) return { text: 'Save $15,000 for the Blue Ribbon', x: 10, y: 6 };
    return null;
  }

  // Run the farm while the player is away (player stands still, off any pad).
  function simulateAway(s, seconds) {
    var before = s.cash, saveP = { x: s.p.x, y: s.p.y };
    s.p.x = 10; s.p.y = 26.8; // safe spot on the road edge, away from pads
    var dt = 0.25;
    for (var t = 0; t < seconds; t += dt) { step(s, dt, null); if (s.events.length > 1000) s.events.length = 0; }
    s.events.length = 0;
    s.p.x = saveP.x; s.p.y = saveP.y;
    return s.cash - before;
  }

  function serialize(s) {
    var o = JSON.parse(JSON.stringify(s));
    o.events = [];
    o.savedAt = Date.now();
    return JSON.stringify(o);
  }
  function deserialize(str) {
    var o = JSON.parse(str), s = newState();
    Object.keys(o).forEach(function (k) { if (k !== 'lv' && k !== 'paid') s[k] = o[k]; });
    Object.keys(o.lv || {}).forEach(function (k) { s.lv[k] = o.lv[k]; });
    Object.keys(o.paid || {}).forEach(function (k) { s.paid[k] = o.paid[k]; });
    s.events = [];
    return s;
  }

  var api = {
    W: W, H: H, ROAD_Y: ROAD_Y, CROPS: CROPS, FIELDS: FIELDS, STAND: STAND, CASH: CASH, BARN: BARN,
    UPGRADES: UPGRADES, UP_BY_ID: UP_BY_ID, PAY_DELAY: PAY_DELAY,
    newState: newState, step: step, goal: goal, padVisible: padVisible, padCost: padCost, padRect: padRect,
    fieldRect: fieldRect, tilePos: tilePos, canUnlock: canUnlock, unlockNeed: unlockNeed, inRect: inRect,
    basketCap: basketCap, barnCap: barnCap, cropValue: cropValue,
    simulateAway: simulateAway, serialize: serialize, deserialize: deserialize
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HH = api;
})(this);
