/* Harvest Hustle: rendering, camera, joystick and saving. Rules live in logic.js (window.HH). */
(function () {
  'use strict';

  var STORE_KEY = 'harvest-hustle-v1';
  var AWAY_CAP = 30 * 60; // seconds of offline progress at most

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };
  var CROPS = HH.CROPS, FIELDS = HH.FIELDS;

  var s, cssW = 0, cssH = 0, unit = 36, cam = { x: 10, y: 20 };
  var parts = [], floats = [], last = 0, saveT = 0, paused = false;

  /* ---------------- Save / load ---------------- */

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        s = HH.deserialize(raw);
        var savedAt = JSON.parse(raw).savedAt || Date.now();
        var away = Math.min(AWAY_CAP, Math.max(0, (Date.now() - savedAt) / 1000));
        if (away > 20) {
          var gain = HH.simulateAway(s, away);
          if (gain >= 1) toast('While you were away the farm earned $' + fmt(gain) + '. It is waiting on the cash pile.');
        }
        return;
      }
    } catch (e) { /* bad save: start over */ }
    s = HH.newState();
    showHelp();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, HH.serialize(s)); } catch (e) { /* private mode */ }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) save();
    else { // came back: run the time we missed
      var raw = null;
      try { raw = localStorage.getItem(STORE_KEY); } catch (e) {}
      if (raw) {
        var away = Math.min(AWAY_CAP, (Date.now() - (JSON.parse(raw).savedAt || Date.now())) / 1000);
        if (away > 20) { var g = HH.simulateAway(s, away); if (g >= 1) toast('The farm earned $' + fmt(g) + ' while you were away.'); }
      }
      last = 0;
    }
  });
  window.addEventListener('pagehide', save);

  function fmt(n) {
    n = Math.floor(n);
    if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return n.toLocaleString('en-US');
  }

  /* ---------------- Input: floating joystick + keyboard ---------------- */

  var joy = null, keys = {};
  var JOY_R = 48;
  canvas.addEventListener('pointerdown', function (e) {
    if (joy) return;
    canvas.setPointerCapture(e.pointerId);
    joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!joy || e.pointerId !== joy.id) return;
    joy.x = e.clientX; joy.y = e.clientY;
    // Drag the base along so reversing direction is quick.
    var dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy);
    if (d > JOY_R * 1.4) { joy.ox = joy.x - dx / d * JOY_R * 1.4; joy.oy = joy.y - dy / d * JOY_R * 1.4; }
  });
  function endJoy(e) { if (joy && e.pointerId === joy.id) joy = null; }
  canvas.addEventListener('pointerup', endJoy);
  canvas.addEventListener('pointercancel', endJoy);
  window.addEventListener('keydown', function (e) { keys[e.key.toLowerCase()] = true; });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  window.addEventListener('blur', function () { keys = {}; joy = null; });

  function readInput() {
    var x = 0, y = 0;
    if (keys.arrowleft || keys.a) x -= 1;
    if (keys.arrowright || keys.d) x += 1;
    if (keys.arrowup || keys.w) y -= 1;
    if (keys.arrowdown || keys.s) y += 1;
    if (x || y) { var m = Math.hypot(x, y); return { x: x / m, y: y / m }; }
    if (joy) {
      var dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy);
      if (d < 6) return null;
      var k = Math.min(1, d / JOY_R);
      return { x: dx / d * k, y: dy / d * k };
    }
    return null;
  }

  /* ---------------- Layout ---------------- */

  function layout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);   // 3x screens cost 2.25x the pixels for no visible gain
    var r = canvas.getBoundingClientRect();
    cssW = r.width; cssH = r.height;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // About 10.5 tiles across on a phone, more on wide screens.
    unit = Math.max(26, Math.min(cssW / 10.5, cssH / 13, 64));
  }
  window.addEventListener('resize', layout);

  function sx(x) { return (x - cam.x) * unit + cssW / 2; }
  function sy(y) { return (y - cam.y) * unit + cssH / 2; }

  /* ---------------- Sprites ---------------- */

  var spriteCache = {};
  function emoji(ch) {
    if (spriteCache[ch]) return spriteCache[ch];
    var c = document.createElement('canvas');
    c.width = c.height = 72;
    var g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '56px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    g.fillText(ch, 36, 40);
    spriteCache[ch] = c;
    return c;
  }
  function drawEmoji(ch, x, y, size) {
    ctx.drawImage(emoji(ch), x - size / 2, y - size / 2, size, size);
  }

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function label(text, x, y, size, color, weight, plain) {
    ctx.font = (weight || 700) + ' ' + size + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!plain) {
      ctx.lineWidth = Math.max(2, size / 5); ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color || '#fff'; ctx.fillText(text, x, y);
  }

  /* ---------------- Drawing ---------------- */

  function drawGround() {
    ctx.fillStyle = '#7cbf4f';
    ctx.fillRect(0, 0, cssW, cssH);
    // Mowing stripes.
    ctx.fillStyle = '#76b74a';
    for (var y = 0; y < HH.ROAD_Y; y += 2) ctx.fillRect(sx(0), sy(y), HH.W * unit, unit);
    // Outside the farm.
    ctx.fillStyle = '#5c9a3a';
    ctx.fillRect(0, 0, sx(0), cssH); ctx.fillRect(sx(HH.W), 0, cssW, cssH); ctx.fillRect(0, 0, cssW, sy(0));
    // Fence.
    ctx.strokeStyle = '#b4834f'; ctx.lineWidth = Math.max(2, unit * 0.08);
    ctx.strokeRect(sx(0.1), sy(0.1), (HH.W - 0.2) * unit, (HH.ROAD_Y - 0.2) * unit);
    // Road.
    ctx.fillStyle = '#8b8f99';
    ctx.fillRect(0, sy(HH.ROAD_Y), cssW, cssH);
    ctx.fillStyle = '#c9b48a';
    ctx.fillRect(0, sy(HH.ROAD_Y), cssW, unit * 0.18);
    ctx.fillStyle = '#f2f2f2';
    for (var x = -2; x < HH.W + 2; x += 2) ctx.fillRect(sx(x), sy(HH.ROAD_Y + 1.4), unit * 1.1, unit * 0.12);
  }

  function drawFields(t) {
    for (var i = 0; i < FIELDS.length; i++) {
      var f = FIELDS[i], fs = s.fields[i], c = CROPS[f.crop];
      var x0 = sx(f.x), y0 = sy(f.y), w = f.w * unit, h = f.h * unit;
      if (x0 > cssW || y0 > cssH || x0 + w < 0 || y0 + h < 0) continue;
      if (fs.open) {
        rr(x0, y0, w, h, unit * 0.2); ctx.fillStyle = '#8a5a35'; ctx.fill();
        ctx.fillStyle = '#7a4d2c';
        for (var r = 0; r < f.h; r++) ctx.fillRect(x0 + unit * 0.15, y0 + (r + 0.62) * unit, w - unit * 0.3, unit * 0.14);
        for (var k = 0; k < fs.tiles.length; k++) {
          var tp = HH.tilePos(i, k), g = fs.tiles[k], px = sx(tp.x), py = sy(tp.y);
          if (g >= 1) {
            var bob = Math.sin(t * 3 + k) * unit * 0.03;
            drawEmoji(c.emoji, px, py - unit * 0.1 + bob, unit * 0.85);
          } else if (g > 0.05) {
            // Sprout grows into a leafy bush.
            var sz = unit * (0.12 + 0.3 * g);
            ctx.fillStyle = g > 0.6 ? '#4f9a33' : '#68b23f';
            ctx.beginPath(); ctx.ellipse(px - sz * 0.35, py, sz * 0.5, sz * 0.28, -0.6, 0, 7); ctx.fill();
            ctx.beginPath(); ctx.ellipse(px + sz * 0.35, py, sz * 0.5, sz * 0.28, 0.6, 0, 7); ctx.fill();
          } else {
            ctx.fillStyle = '#6a4226';
            ctx.beginPath(); ctx.arc(px, py, unit * 0.07, 0, 7); ctx.fill();
          }
        }
      } else {
        // Overgrown plot.
        rr(x0, y0, w, h, unit * 0.2); ctx.fillStyle = '#5d8a3a'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.setLineDash([unit * 0.25, unit * 0.18]); ctx.lineWidth = 2;
        ctx.stroke(); ctx.setLineDash([]);
        for (var b = 0; b < 9; b++) {
          var bx = f.x + 0.6 + ((b * 37) % 50) / 50 * (f.w - 1.2), by = f.y + 0.5 + ((b * 23) % 31) / 31 * (f.h - 1);
          drawEmoji(b % 3 ? '🌿' : '🪨', sx(bx), sy(by), unit * 0.7);
        }
        var cx = x0 + w / 2, cy = y0 + h / 2;
        var need = HH.unlockNeed(s, i);
        rr(cx - unit * 2.3, cy - unit * 1.05, unit * 4.6, unit * 2.1, unit * 0.3);
        ctx.fillStyle = need ? 'rgba(40,40,50,.72)' : 'rgba(40,40,50,.82)'; ctx.fill();
        drawEmoji(c.emoji, cx - unit * 1.6, cy - unit * 0.35, unit * 0.8);
        label(c.name, cx + unit * 0.25, cy - unit * 0.55, unit * 0.36, '#ffe9a8');
        label('$' + c.price + ' each', cx + unit * 0.25, cy - unit * 0.15, unit * 0.27, '#fff', 600);
        if (need) {
          label('🔒 ' + need, cx, cy + unit * 0.55, unit * 0.24, '#ffd0d0', 600);
        } else {
          var left = Math.max(0, f.unlock - fs.prog);
          var frac = fs.prog / f.unlock;
          ctx.fillStyle = 'rgba(255,255,255,.2)'; rr(cx - unit * 1.9, cy + unit * 0.3, unit * 3.8, unit * 0.22, unit * 0.11); ctx.fill();
          ctx.fillStyle = '#9be15d'; rr(cx - unit * 1.9, cy + unit * 0.3, unit * 3.8 * frac, unit * 0.22, unit * 0.11); ctx.fill();
          label('Stand here to clear: ' + Math.ceil(left) + 's', cx, cy + unit * 0.72, unit * 0.25, '#fff', 600);
        }
      }
    }
  }

  function drawStand(t) {
    var S = HH.STAND, d = S.drop;
    // Drop zone.
    rr(sx(d.x), sy(d.y), d.w * unit, d.h * unit, unit * 0.2);
    ctx.fillStyle = s.p.carry.length && HH.inRect(s.p.x, s.p.y, d) ? 'rgba(255,240,150,.5)' : 'rgba(255,255,255,.22)'; ctx.fill();
    ctx.setLineDash([unit * 0.2, unit * 0.14]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    label('DROP CROPS HERE', sx(d.x + d.w / 2), sy(d.y + d.h / 2), unit * 0.3, '#fff');
    // Stall.
    var x = sx(S.x), y = sy(S.y), w = S.w * unit, h = S.h * unit;
    ctx.fillStyle = '#a8703f'; rr(x, y + h * 0.3, w, h * 0.7, unit * 0.12); ctx.fill();
    ctx.fillStyle = '#c98d55'; ctx.fillRect(x + unit * 0.15, y + h * 0.36, w - unit * 0.3, h * 0.3);
    // Awning stripes.
    var n = 8;
    for (var i = 0; i < n; i++) {
      ctx.fillStyle = i % 2 ? '#fff4e0' : '#e0483d';
      ctx.beginPath();
      ctx.moveTo(x + i * w / n, y); ctx.lineTo(x + (i + 1) * w / n, y);
      ctx.lineTo(x + (i + 1) * w / n, y + h * 0.32); ctx.arc(x + (i + 0.5) * w / n, y + h * 0.32, w / n / 2, 0, Math.PI); ctx.closePath(); ctx.fill();
    }
    // Shelf crops.
    var show = Math.min(s.shelf.length, 14);
    for (var k = 0; k < show; k++) {
      var cx = x + unit * 0.45 + (k % 7) * (w - unit * 0.9) / 6, cy = y + h * (k < 7 ? 0.5 : 0.62);
      drawEmoji(CROPS[s.shelf[k]].emoji, cx, cy, unit * 0.5);
    }
    label('FARM STAND', x + w / 2, y + h * 0.9, unit * 0.3, '#ffe9a8');
    if (s.shelf.length) label(s.shelf.length + ' to sell', x + w / 2, y + h * 0.72, unit * 0.24, '#fff', 600);
    // Customers on the road side.
    var cust = Math.min(3, Math.ceil(s.shelf.length / 4));
    for (var c = 0; c < cust; c++) {
      var px = sx(S.x + 1 + c * 1.5), py = sy(S.y + S.h + 0.7) + Math.sin(t * 4 + c) * 2;
      person(px, py, ['#5a7bd8', '#d85aa8', '#47b39a'][c], '#f2c9a0', null);
    }
    // Cash pile.
    var C = HH.CASH;
    var cx0 = sx(C.x), cy0 = sy(C.y);
    rr(cx0, cy0, C.w * unit, C.h * unit, unit * 0.25);
    ctx.fillStyle = 'rgba(30,90,40,.35)'; ctx.fill();
    var stacks = Math.min(24, Math.ceil(s.cash / 4));
    for (var b = 0; b < stacks; b++) {
      var bx = cx0 + unit * (0.35 + (b % 4) * 0.42), by = cy0 + C.h * unit - unit * (0.4 + Math.floor(b / 4) * 0.22) - (b % 4) * 1;
      ctx.fillStyle = '#4caf50'; ctx.fillRect(bx - unit * 0.18, by - unit * 0.1, unit * 0.5, unit * 0.22);
      ctx.strokeStyle = '#2e7d32'; ctx.lineWidth = 1; ctx.strokeRect(bx - unit * 0.18, by - unit * 0.1, unit * 0.5, unit * 0.22);
    }
    label(s.cash >= 1 ? '$' + fmt(s.cash) : 'CASH', cx0 + C.w * unit / 2, cy0 - unit * 0.25, unit * 0.32, s.cash >= 1 ? '#c8ffb0' : '#fff');
  }

  function drawBarn() {
    if (s.lv.barn === 0) return;
    var B = HH.BARN, x = sx(B.x), y = sy(B.y), w = B.w * unit, h = B.h * unit;
    ctx.fillStyle = '#b8322c'; ctx.fillRect(x, y + h * 0.3, w, h * 0.7);
    ctx.fillStyle = '#8f2420';
    ctx.beginPath(); ctx.moveTo(x - unit * 0.2, y + h * 0.32); ctx.lineTo(x + w / 2, y - h * 0.05); ctx.lineTo(x + w + unit * 0.2, y + h * 0.32); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f5ead6';
    ctx.fillRect(x + w * 0.3, y + h * 0.5, w * 0.4, h * 0.5);
    ctx.strokeStyle = '#b8322c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + w * 0.3, y + h * 0.5); ctx.lineTo(x + w * 0.7, y + h); ctx.moveTo(x + w * 0.7, y + h * 0.5); ctx.lineTo(x + w * 0.3, y + h); ctx.stroke();
    label('BARN ' + s.barn.length + '/' + HH.barnCap(s.lv.barncap), x + w / 2, y + h * 0.38, unit * 0.3, '#fff');
    var d = B.door;
    rr(sx(d.x), sy(d.y), d.w * unit, d.h * unit, unit * 0.2);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fill();
    if (s.barn.length) label('PICK UP', sx(d.x + d.w / 2), sy(d.y + d.h / 2 + 0.1), unit * 0.24, '#fff', 600);
  }

  var ICONS = { basket: '🧺', boots: '👢', sickle: '🌙', counter: '🛎️', sign: '🪧', barn: '🏚️', hauler: '🛒', barncap: '📦', ribbon: '🏆' };
  function drawPads() {
    var onPad = s.act.padId;
    HH.UPGRADES.forEach(function (u) {
      if (!HH.padVisible(s, u)) return;
      var r = HH.padRect(u), x = sx(r.x), y = sy(r.y), w = r.w * unit, h = r.h * unit;
      if (x > cssW + 50 || y > cssH + 50 || x + w < -50 || y + h < -50) return;
      var cost = HH.padCost(s, u), paid = s.paid[u.id], afford = s.money + paid >= cost;
      rr(x, y, w, h, unit * 0.22);
      ctx.fillStyle = afford ? '#fff6dc' : '#e6e1d4'; ctx.fill();
      // Paid part fills from the bottom.
      if (paid > 0) {
        ctx.save(); rr(x, y, w, h, unit * 0.22); ctx.clip();
        ctx.fillStyle = '#9be15d'; ctx.fillRect(x, y + h * (1 - paid / cost), w, h * paid / cost);
        ctx.restore();
      }
      ctx.lineWidth = Math.max(2, unit * 0.07);
      ctx.strokeStyle = afford ? '#3c9a3c' : '#9a9384'; rr(x, y, w, h, unit * 0.22); ctx.stroke();
      var icon = ICONS[u.id] || (u.id.indexOf('hand') === 0 ? '🧑‍🌾' : '💧');
      drawEmoji(icon, x + w / 2, y + h * 0.42, Math.min(w, h) * 0.5);
      label('$' + fmt(cost - paid), x + w / 2, y + h * 0.82, unit * 0.3, afford ? '#23701f' : '#6a6050', 800, true);
      var lv = s.lv[u.id];
      label(u.name + (lv > 0 ? ' ' + (lv + 1) : ''), x + w / 2, y - unit * 0.18, unit * 0.22, '#fff', 700);
      // Charge-up ring while waiting to start paying.
      if (onPad === u.id && s.act.payT < HH.PAY_DELAY && s.money > 0) {
        ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, Math.max(w, h) * 0.62, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * s.act.payT / HH.PAY_DELAY); ctx.stroke();
      }
    });
  }

  function person(px, py, shirt, skin, hat) {
    var r = unit * 0.3;
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(px, py + r * 0.9, r * 0.9, r * 0.35, 0, 0, 7); ctx.fill();
    ctx.fillStyle = shirt; ctx.beginPath(); ctx.arc(px, py + r * 0.15, r * 0.8, 0, 7); ctx.fill();
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(px, py - r * 0.55, r * 0.55, 0, 7); ctx.fill();
    if (hat) {
      ctx.fillStyle = hat; ctx.beginPath(); ctx.ellipse(px, py - r * 0.85, r * 0.85, r * 0.3, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(px, py - r * 0.95, r * 0.42, Math.PI, 0); ctx.fill();
    }
  }

  function carryStack(px, py, carry, max) {
    var n = Math.min(carry.length, max);
    for (var i = 0; i < n; i++) drawEmoji(CROPS[carry[i]].emoji, px + unit * 0.38, py - unit * (0.2 + i * 0.13), unit * 0.42);
    if (carry.length > max) label('+' + (carry.length - max), px + unit * 0.38, py - unit * (0.45 + n * 0.13), unit * 0.24);
  }

  function drawPeople(t) {
    s.hands.forEach(function (h) {
      if (!h) return;
      var b = h.moving ? Math.abs(Math.sin(t * 10)) * unit * 0.06 : 0;
      person(sx(h.x), sy(h.y) - b, '#3f7fd9', '#e9b98f', '#d9c27a');
      carryStack(sx(h.x), sy(h.y) - b, h.carry, 8);
    });
    s.haulers.forEach(function (h) {
      var b = h.moving ? Math.abs(Math.sin(t * 10)) * unit * 0.06 : 0;
      person(sx(h.x), sy(h.y) - b, '#8c56c9', '#c8916a', '#555');
      drawEmoji('🛒', sx(h.x) + h.dx * unit * 0.45, sy(h.y) + unit * 0.2, unit * 0.5);
      carryStack(sx(h.x), sy(h.y) - b, h.carry, 10);
    });
    var p = s.p, bob = p.moving ? Math.abs(Math.sin(t * 12)) * unit * 0.07 : 0;
    person(sx(p.x), sy(p.y) - bob, '#d9534f', '#f2c9a0', '#f2d06b');
    carryStack(sx(p.x), sy(p.y) - bob, p.carry, 14);
    var cap = HH.basketCap(s.lv.basket);
    if (p.carry.length >= cap) label('FULL', sx(p.x), sy(p.y) + unit * 0.65, unit * 0.26, '#ffd84a');
  }

  /* ---------------- Effects ---------------- */

  function handleEvents() {
    var bought = null, sale = 0, paid = 0, cash = 0;
    s.events.forEach(function (e) {
      if (e.type === 'harvest') {
        if (e.who === 'p') parts.push({ kind: 'crop', crop: e.crop, x: e.x, y: e.y, tx: 'p', t: 0, life: 0.25 });
      } else if (e.type === 'sale') sale += e.amount;
      else if (e.type === 'pay') paid += e.amount;
      else if (e.type === 'cash') cash += e.amount;
      else if (e.type === 'buy') bought = e;
      else if (e.type === 'unlock') {
        var r = HH.fieldRect(e.field);
        floats.push({ text: CROPS[FIELDS[e.field].crop].name + ' unlocked!', x: r.x + r.w / 2, y: r.y + r.h / 2, t: 0, color: '#ffe36b', big: true });
        buzz(40);
      }
    });
    s.events.length = 0;
    if (sale) {
      parts.push({ kind: 'coin', x: 10, y: 23.6, tx: 14.1, ty: 24.4, t: 0, life: 0.45 });
      floats.push({ text: '+$' + fmt(Math.max(1, sale)), x: 12.2, y: 23.2, t: 0, color: '#c8ffb0' });
    }
    if (paid && Math.random() < 0.5) {
      var u = HH.UP_BY_ID[s.act.padId];
      if (u) parts.push({ kind: 'coin', x: s.p.x, y: s.p.y - 0.4, tx: u.x, ty: u.y, t: 0, life: 0.3 });
    }
    if (cash && Math.random() < 0.6) parts.push({ kind: 'coin', x: 14.1, y: 24.6, tx: 'p', t: 0, life: 0.3 });
    if (bought) {
      var bu = HH.UP_BY_ID[bought.id];
      floats.push({ text: bu.name + (bought.level > 1 ? ' ' + bought.level : '') + '!', x: bu.x, y: bu.y - 0.6, t: 0, color: '#ffe36b', big: true });
      toast(bu.name + (bought.level > 1 ? ' level ' + bought.level : '') + ': ' + bu.info(bought.level - 1));
      buzz(30);
      if (s.won && bought.id === 'ribbon') showWin();
    }
  }
  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }

  function drawEffects(dt) {
    parts = parts.filter(function (q) {
      q.t += dt;
      var k = Math.min(1, q.t / q.life);
      var tx = q.tx === 'p' ? s.p.x : q.tx, ty = q.tx === 'p' ? s.p.y - 0.5 : q.ty;
      var x = q.x + (tx - q.x) * k, y = q.y + (ty - q.y) * k - Math.sin(k * Math.PI) * 0.8;
      if (q.kind === 'crop') drawEmoji(CROPS[q.crop].emoji, sx(x), sy(y), unit * 0.5);
      else { ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(sx(x), sy(y), unit * 0.14, 0, 7); ctx.fill(); ctx.strokeStyle = '#c99a1a'; ctx.lineWidth = 1.5; ctx.stroke(); }
      return q.t < q.life;
    });
    floats = floats.filter(function (f) {
      f.t += dt;
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.4);
      label(f.text, sx(f.x), sy(f.y - f.t * 0.8), unit * (f.big ? 0.42 : 0.32), f.color);
      ctx.globalAlpha = 1;
      return f.t < 1.4;
    });
    if (floats.length > 30) floats.splice(0, floats.length - 30);
  }

  function drawGoal(t) {
    var g = HH.goal(s);
    setText('goal', g ? g.text : 'Your farm runs itself now. Enjoy the money!');
    if (!g) return;
    var x = sx(g.x), y = sy(g.y), m = 34;
    if (x > m && x < cssW - m && y > m && y < cssH - m) {
      // Bouncing arrow above the target.
      var by = y - unit * 0.9 - Math.abs(Math.sin(t * 4)) * unit * 0.3;
      ctx.fillStyle = '#ffd84a'; ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, by + unit * 0.35); ctx.lineTo(x - unit * 0.3, by); ctx.lineTo(x - unit * 0.12, by); ctx.lineTo(x - unit * 0.12, by - unit * 0.35);
      ctx.lineTo(x + unit * 0.12, by - unit * 0.35); ctx.lineTo(x + unit * 0.12, by); ctx.lineTo(x + unit * 0.3, by); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      // Edge arrow pointing at the target.
      var cx = cssW / 2, cy = cssH / 2, a = Math.atan2(y - cy, x - cx);
      var ex = Math.max(m, Math.min(cssW - m, cx + Math.cos(a) * 2000)), ey = Math.max(m, Math.min(cssH - m, cy + Math.sin(a) * 2000));
      var k = Math.min((cssW / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (cssH / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
      ex = cx + Math.cos(a) * k; ey = cy + Math.sin(a) * k;
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
      ctx.fillStyle = '#ffd84a'; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -12); ctx.lineTo(-4, 0); ctx.lineTo(-10, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawJoystick() {
    if (!joy) return;
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(joy.ox, joy.oy, JOY_R, 0, 7); ctx.fill();
    ctx.globalAlpha = 0.7;
    var dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy), k = d > JOY_R ? JOY_R / d : 1;
    ctx.beginPath(); ctx.arc(joy.ox + dx * k, joy.oy + dy * k, JOY_R * 0.45, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function hud() {
    setText('money', '$' + fmt(s.money));
    var cap = HH.basketCap(s.lv.basket);
    setText('basket', '🧺 ' + s.p.carry.length + '/' + cap);
  }
  // Writing text into the page every frame makes the browser redo style and layout 60+ times a
  // second even when nothing changed, so only touch the page when the text really changes.
  var shownText = {};
  function setText(id, text) {
    if (shownText[id] === text) return;
    shownText[id] = text;
    $(id).textContent = text;
  }

  /* ---------------- Main loop ---------------- */

  // 120 Hz phones would otherwise run the whole farm twice as often for no gameplay gain.
  // The simulation uses fixed steps, so capping the frame rate doesn't change how it plays.
  var MIN_FRAME_MS = 1000 / 75, pausedDrawn = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (last && now - last < MIN_FRAME_MS) return;
    // Under a menu the game is frozen: draw it once, then stop repainting until it closes.
    if (paused) { if (pausedDrawn) { last = 0; return; } pausedDrawn = true; } else pausedDrawn = false;
    if (!cssW) layout();
    var dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (!paused) {
      // Fixed steps keep the simulation the same at any frame rate.
      var input = readInput(), stepDt = 1 / 60;
      for (var acc = dt; acc > 1e-6; acc -= stepDt) HH.step(s, Math.min(stepDt, acc), input);
    }
    handleEvents();
    // Camera eases toward the player, clamped to the farm.
    var tx = s.p.x, ty = s.p.y;
    var halfW = cssW / 2 / unit, halfH = cssH / 2 / unit;
    tx = HH.W < halfW * 2 ? HH.W / 2 : Math.max(halfW - 0.5, Math.min(HH.W - halfW + 0.5, tx));
    ty = Math.max(halfH - 0.5, Math.min(HH.ROAD_Y + 2.5 - halfH, ty));
    cam.x += (tx - cam.x) * Math.min(1, dt * 8); cam.y += (ty - cam.y) * Math.min(1, dt * 8);
    var t = now / 1000;
    drawGround();
    drawFields(t);
    drawBarn();
    drawPads();
    drawStand(t);
    drawPeople(t);
    drawEffects(dt);
    drawGoal(t);
    drawJoystick();
    hud();
    saveT += dt;
    if (saveT > 3) { saveT = 0; save(); }
  }

  /* ---------------- Overlays ---------------- */

  var toastTimer = null;
  function toast(text) {
    var el = $('toast');
    el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  function overlay(title, html, buttons) {
    $('ov-title').textContent = title;
    $('ov-body').innerHTML = html;
    var box = $('ov-buttons'); box.innerHTML = '';
    buttons.forEach(function (b) {
      var el = document.createElement('button');
      el.textContent = b.text; if (b.primary) el.className = 'primary';
      el.onclick = function () { $('overlay').hidden = true; paused = false; last = 0; if (b.fn) b.fn(); };
      box.appendChild(el);
    });
    $('overlay').hidden = false; paused = true; joy = null;
  }
  function showHelp() {
    overlay('Harvest Hustle',
      '<p>Drag anywhere to walk. Walk through ripe crops to harvest them.</p>' +
      '<p>Carry them to the <b>farm stand</b>. It sells them one by one onto the <b>cash pile</b>; walk over the pile to pick up the money.</p>' +
      '<p>Stand still on an upgrade pad to pay into it. Money flows in over a couple of seconds, so stepping off stops it.</p>' +
      '<p>Stand inside an overgrown plot to clear it. Hire farmhands and a hauler and the farm starts running itself, even while you are away.</p>',
      [{ text: 'Let’s farm', primary: true }]);
  }
  function showWin() {
    overlay('Blue Ribbon!',
      '<p class="big">🏆</p><p>The county fair judges loved your farm. You earned $' + fmt(s.stats.earned) + ' in total and harvested ' + fmt(s.stats.harvested) + ' crops yourself.</p>' +
      '<p>Keep farming, or start a fresh farm from the menu.</p>',
      [{ text: 'Keep farming', primary: true }]);
  }
  $('help').onclick = showHelp;
  $('menu').onclick = function () {
    overlay('Farm', '<p>Total earned: $' + fmt(s.stats.earned) + '<br>Crops sold: ' + fmt(s.stats.sold) + '<br>Harvested by you: ' + fmt(s.stats.harvested) + '</p><p>Starting over erases this farm.</p>',
      [{ text: 'Start over', fn: function () {
        overlay('Start over?', '<p>This erases your farm and all upgrades.</p>', [
          { text: 'Cancel' },
          { text: 'Erase farm', primary: true, fn: function () { s = HH.newState(); parts = []; floats = []; save(); showHelp(); } }
        ]);
      } }, { text: 'Close', primary: true }]);
  };

  load();
  layout();
  cam.x = s.p.x; cam.y = s.p.y;
  requestAnimationFrame(frame);

  // Hooks for the browser test.
  window.__harvest = {
    get state() { return s; },
    reset: function () { s = HH.newState(); },
    give: function (m) { s.money += m; },
    screen: function (x, y) { var r = canvas.getBoundingClientRect(); return { x: r.left + sx(x), y: r.top + sy(y) }; }
  };
})();
