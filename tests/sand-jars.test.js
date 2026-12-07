// Checks that generated Sand Jars levels are solvable and match the rules. Run: node tests/sand-jars.test.js [count]
const SJ = require('../games/sand-jars/logic.js');
const count = Number(process.argv[2] || 100);
let failures = 0;
const t0 = Date.now();
let slowest = 0;
for (let n = 1; n <= count; n++) {
  const t = Date.now();
  const lvl = SJ.generateLevel(n);
  slowest = Math.max(slowest, Date.now() - t);
  const p = SJ.levelParams(n);
  const problems = [];
  if (lvl.jars.length !== p.jars || lvl.jars.length < 12 || lvl.jars.length > 36) problems.push('jar count ' + lvl.jars.length);
  if (!lvl.jars.some((j) => j.length === 0)) problems.push('no empty jar');
  if (lvl.jars.some(SJ.isSealed)) problems.push('starts with a sealed jar');
  if (lvl.jars.some((j) => j.length > SJ.CAP)) problems.push('overfull jar');
  const counts = {};
  lvl.jars.flat().forEach((c) => { counts[c] = (counts[c] || 0) + 1; });
  if (Object.values(counts).some((v) => v % SJ.CAP)) problems.push('a colour does not fill whole jars');
  const r = SJ.playThrough(lvl.jars, lvl.solution);
  if (!r.won) problems.push('solution fails: ' + r.reason);
  if (lvl.par !== lvl.solution.length) problems.push('par mismatch');
  if (JSON.stringify(SJ.generateLevel(n)) !== JSON.stringify(lvl)) problems.push('not deterministic');
  if (problems.length) { failures++; console.log(`Level ${n} FAILED:`, problems.join(', ')); }
  else if (n <= 15 || n % 25 === 0) console.log(`Level ${n}: ${lvl.jars.length} jars, ${p.empty} empty, ${Object.keys(counts).length} colours, par ${lvl.par}`);
}
// Rule checks on hand-made jars.
const J = [[0, 1, 1], [1], [], [2, 2, 2, 2]];
const rules = [
  ['pours whole top layer', SJ.pourAmount(J, 0, 2) === 2],
  ['any colour onto any colour', SJ.pourAmount([[0], [1]], 0, 1) === 1],
  ['only as much as fits', SJ.pourAmount([[1, 1, 1], [0, 0, 0]], 0, 1) === 1],
  ['sealed jars are out of play', SJ.pourAmount(J, 3, 2) === 0 && SJ.pourAmount(J, 1, 3) === 0],
  ['win when all non-empty jars sealed', SJ.isWon([[1, 1, 1, 1], [], [0, 0, 0, 0]]) && !SJ.isWon([[1, 1, 1], [1]])]
];
rules.forEach(([name, ok]) => { if (!ok) { failures++; console.log('Rule FAILED:', name); } });
console.log(`Slowest level build: ${slowest} ms, total ${Date.now() - t0} ms`);
console.log(failures ? `${failures} problem(s)` : `All ${count} levels solvable, rules OK`);
process.exit(failures ? 1 : 0);
