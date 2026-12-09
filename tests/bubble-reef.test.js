// Checks that generated Bubble Reef levels are solvable and match the rules. Run: node tests/bubble-reef.test.js [count]
const BR = require('../games/bubble-reef/logic.js');
const count = Number(process.argv[2] || 100);
let failures = 0, slowest = 0;
const t0 = Date.now();
for (let n = 1; n <= count; n++) {
  const t = Date.now();
  const lvl = BR.generateLevel(n);
  slowest = Math.max(slowest, Date.now() - t);
  const problems = [];
  const counts = {};
  lvl.bubbles.flat(2).forEach((f) => { counts[f] = (counts[f] || 0) + 1; });
  const q = {};
  lvl.queue.forEach((f) => { q[f] = (q[f] || 0) + 1; });
  if (Object.keys(counts).some((f) => counts[f] !== q[f] * BR.PER_BOWL)) problems.push('fish counts do not match the bowls');
  if (lvl.bubbles.some((b) => !b.length || b.some((l) => !l.length || l.length > 4))) problems.push('bad layer size');
  const r = BR.playThrough(lvl, lvl.solution);
  if (!r.won) problems.push('solution fails: ' + r.reason);
  if (r.peakTray >= lvl.trayCap) problems.push('solution fills the tray');
  if (JSON.stringify(BR.generateLevel(n)) !== JSON.stringify(lvl)) problems.push('not deterministic');
  if (problems.length) { failures++; console.log(`Level ${n} FAILED:`, problems.join(', ')); }
  else if (n <= 12 || n % 25 === 0) console.log(`Level ${n}: ${lvl.bubbles.length} bubbles, ${lvl.queue.length * 3} fish, ${lvl.types.length} kinds, ${lvl.bowls} bowls, tray peak ${r.peakTray}`);
}
// Rule checks on a hand-made level.
const L = { bubbles: [[[0, 1], [2]], [[0, 0]], [[1, 1, 2, 2]]], queue: [0, 1, 2], bowls: 2, trayCap: 3 };
const s = BR.newState(L);
const e1 = BR.tap(s, 0, 1);   // fish 1 goes to bowl 1
const rules = [
  ['fish goes to its bowl', e1[0].e === 'bowl' && e1[0].bowl === 1 && s.bowls[1].n === 1],
];
BR.tap(s, 2, 2);              // fish 2 has no bowl yet -> tray
rules.push(['unmatched fish goes to the tray', s.tray.length === 1 && s.tray[0] === 2]);
BR.tap(s, 0, 0); BR.tap(s, 1, 0);
const e2 = BR.tap(s, 1, 1);   // third 0 fills bowl 0 -> next bowl is 2, pulls the tray fish
rules.push(['full bowl leaves and the next pulls from the tray', e2.some((e) => e.e === 'done') && e2.some((e) => e.e === 'fromTray') && s.tray.length === 0 && s.bowls[0].type === 2 && s.bowls[0].n === 1]);
rules.push(['emptied top layer reveals the next', s.bubbles[0].length === 1 && s.bubbles[0][0][0] === 2]);
const s2 = BR.newState({ bubbles: [[[2, 2, 2]]], queue: [0, 1, 0, 1, 2], bowls: 2, trayCap: 3 });
BR.tap(s2, 0, 0); BR.tap(s2, 0, 1);
rules.push(['full tray loses', s2.status === 'play' && BR.tap(s2, 0, 2) && s2.status === 'lost']);
rules.forEach(([name, ok]) => { if (!ok) { failures++; console.log('Rule FAILED:', name); } });
console.log(`Slowest level build: ${slowest} ms, total ${Date.now() - t0} ms`);
console.log(failures ? `${failures} problem(s)` : `All ${count} levels solvable, rules OK`);
process.exit(failures ? 1 : 0);
