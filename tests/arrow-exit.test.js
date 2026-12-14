// Checks that generated Arrow Exit levels are solvable and match the rules. Run: node tests/arrow-exit.test.js [count]
const AX = require('../games/arrow-exit/logic.js');
const count = Number(process.argv[2] || 100);
let failures = 0;
const t0 = Date.now();
let slowest = 0;
for (let n = 1; n <= count; n++) {
  const t = Date.now();
  const lvl = AX.generateLevel(n);
  slowest = Math.max(slowest, Date.now() - t);
  const problems = [];
  const seen = new Set();
  let filled = 0;
  for (const a of lvl.arrows) {
    if (a.cells.length < 2) problems.push(`arrow ${a.id} too short`);
    for (let i = 0; i < a.cells.length; i++) {
      const [x, y] = a.cells[i];
      if (x < 0 || y < 0 || x >= lvl.cols || y >= lvl.rows) problems.push(`arrow ${a.id} off board`);
      if (seen.has(x + ',' + y)) problems.push(`cell ${x},${y} used twice`);
      seen.add(x + ',' + y);
      if (i && Math.abs(x - a.cells[i - 1][0]) + Math.abs(y - a.cells[i - 1][1]) !== 1) problems.push(`arrow ${a.id} not a right-angle path`);
      filled++;
    }
  }
  if (filled / (lvl.cols * lvl.rows) < 0.7) problems.push('board under 70% full');
  if (AX.freeArrows(lvl, lvl.arrows).length === lvl.arrows.length) problems.push('every arrow free at start');
  const r = AX.playThrough(lvl, lvl.solution);
  if (!r.won || r.bumps) problems.push('solution fails: ' + r.reason + ` (${r.bumps} bumps)`);
  if (!AX.solve(lvl, lvl.arrows).cleared) problems.push('solver stuck');
  if (JSON.stringify(AX.generateLevel(n)) !== JSON.stringify(lvl)) problems.push('not deterministic');
  if (problems.length) { failures++; console.log(`Level ${n} FAILED:`, problems.join(', ')); }
  else if (n <= 12 || n % 25 === 0) console.log(`Level ${n}: ${lvl.cols}x${lvl.rows}, ${lvl.arrows.length} arrows, ${Math.round(filled * 100 / lvl.cols / lvl.rows)}% full, ${lvl.depth} release rounds`);
}
// Rule checks on a hand-made board: B (pointing right) sits in A's way.
const L = { cols: 4, rows: 3 };
const A = { id: 0, cells: [[0, 2], [0, 1], [1, 1]] };   // head at (1,1) pointing right
const B = { id: 1, cells: [[2, 2], [2, 1], [3, 1]] };   // head at (3,1) pointing right, body in A's path
const rules = [
  ['head direction', AX.headDir(A) === 1],
  ['blocked arrow reports blocker', (AX.blocker(L, AX.occupancy(L, [A, B]), A) || {}).id === 1],
  ['steps before blocker', AX.blocker(L, AX.occupancy(L, [A, B]), A).steps === 0],
  ['clear path to edge', AX.blocker(L, AX.occupancy(L, [A, B]), B) === null],
  ['releasing frees others', AX.solve(L, [A, B]).order.join() === '1,0'],
  ['blocked tap counts as a bump', AX.playThrough({ cols: 4, rows: 3, arrows: [A, B] }, [0, 1, 0]).bumps === 1]
];
rules.forEach(([name, ok]) => { if (!ok) { failures++; console.log('Rule FAILED:', name); } });
console.log(`Slowest level build: ${slowest} ms, total ${Date.now() - t0} ms`);
console.log(failures ? `${failures} problem(s)` : `All ${count} levels solvable, rules OK`);
process.exit(failures ? 1 : 0);
