// Harvest Hustle balance check: a simple autoplay bot plays the farm from scratch
// and must win the Blue Ribbon within a time limit. Prints when each milestone happened.
//   node tests/harvest-hustle.test.js [maxMinutes]
const HH = require('../games/harvest-hustle/logic.js');
const maxMin = +process.argv[2] || 60;
const s = HH.newState();
const dt = 1 / 20;
const log = [];
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const STAND = { x: 10, y: 22.6 }, CASHP = { x: 14.1, y: 24.6 }, BARN = { x: 10, y: 14.0 };

// Best ripe crop to walk to: valuable and close. Skips fields a farmhand already covers
// once a better field is available.
function bestRipe() {
  let best = null, bv = -1e9;
  HH.FIELDS.forEach((f, i) => {
    if (!s.fields[i].open) return;
    if (s.lv['hand' + i] > 0 && HH.FIELDS.some((g, j) => j > i && s.fields[j].open)) return;
    s.fields[i].tiles.forEach((g, k) => {
      if (g < 1) return;
      const tp = HH.tilePos(i, k);
      const v = HH.CROPS[f.crop].price * 3 - Math.hypot(tp.x - s.p.x, tp.y - s.p.y);
      if (v > bv) { bv = v; best = tp; }
    });
  });
  return best;
}

function decide() {
  const p = s.p, cap = HH.basketCap(s.lv.basket);
  const pads = HH.UPGRADES.filter((u) => HH.padVisible(s, u))
    .map((u) => ({ u, need: HH.padCost(s, u) - s.paid[u.id] }))
    .sort((a, b) => a.need - b.need);
  if (p.carry.length >= cap || (p.carry.length && !bestRipe())) return STAND;
  const cheap = pads[0];
  if (cheap && s.money >= cheap.need) return { x: cheap.u.x, y: cheap.u.y };
  if (cheap && s.money + s.cash >= cheap.need && s.cash > 0) return p.carry.length ? STAND : CASHP;
  for (let i = 1; i < HH.FIELDS.length; i++) {
    if (!s.fields[i].open && HH.canUnlock(s, i)) {
      if (s.lv.basket >= 1) { const r = HH.fieldRect(i); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
      break;
    }
  }
  const r = bestRipe();
  if (r) return r;
  if (s.barn.length && p.carry.length < cap) return BARN;
  if (s.cash > 0) return CASHP;
  return STAND;
}

// Steer around the stand and barn: if the straight line hits one, aim for a corner first.
function hits(r, a, b, m = 0.4) {
  for (let k = 0; k <= 20; k++) {
    const x = a.x + (b.x - a.x) * k / 20, y = a.y + (b.y - a.y) * k / 20;
    if (x > r.x - m && x < r.x + r.w + m && y > r.y - m && y < r.y + r.h + m) return true;
  }
  return false;
}
function route(t) {
  const blocks = [HH.STAND].concat(s.lv.barn ? [HH.BARN] : []);
  for (const r of blocks) {
    if (!hits(r, s.p, t)) continue;
    const corners = [[r.x - 0.6, r.y - 0.6], [r.x + r.w + 0.6, r.y - 0.6], [r.x - 0.6, r.y + r.h + 0.6], [r.x + r.w + 0.6, r.y + r.h + 0.6]]
      .map(([x, y]) => ({ x, y })).filter((c) => Math.hypot(c.x - s.p.x, c.y - s.p.y) > 0.3 && !hits(r, s.p, c, 0.05));
    const direct = corners.filter((c) => !hits(r, c, t, 0.05));
    const pool = direct.length ? direct : corners;
    pool.sort((a, b) => (Math.hypot(a.x - s.p.x, a.y - s.p.y) + Math.hypot(t.x - a.x, t.y - a.y)) - (Math.hypot(b.x - s.p.x, b.y - s.p.y) + Math.hypot(t.x - b.x, t.y - b.y)));
    if (pool.length) return pool[0];
  }
  return t;
}

let target = STAND, n = 0;
while (!s.won && s.t < maxMin * 60) {
  if (n++ % 4 === 0) target = route(decide());
  const dx = target.x - s.p.x, dy = target.y - s.p.y, d = Math.hypot(dx, dy);
  HH.step(s, dt, d > 0.08 ? { x: dx / d, y: dy / d } : null);
  for (const e of s.events) {
    if (e.type === 'buy') log.push(`${fmt(s.t)} bought ${e.id} L${e.level}  ($${Math.round(s.stats.earned)} earned so far)`);
    if (e.type === 'unlock') log.push(`${fmt(s.t)} unlocked ${HH.CROPS[HH.FIELDS[e.field].crop].name}`);
  }
  s.events.length = 0;
}
console.log(log.join('\n'));
console.log(`\nfinal ${fmt(s.t)}  won=${s.won}  earned=$${Math.round(s.stats.earned)}  harvested=${s.stats.harvested}`);

// Save/load round trip, then the farm running while the player is away.
const copy = HH.deserialize(HH.serialize(s));
const gain = HH.simulateAway(copy, 600);
console.log(`10 min away earned $${Math.round(gain)}`);
if (!s.won) { console.error('FAIL: bot did not win in time'); process.exit(1); }
console.log('PASS');
