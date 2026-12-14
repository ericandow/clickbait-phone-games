// Checks that generated Pixel Sift levels are solvable and match the rules. Run: node tests/pixel-sift.test.js [count]
const PS = require('../games/pixel-sift/logic.js');
const count = Number(process.argv[2] || 60);
let failures = 0, slowest = 0;
for (let n = 1; n <= count; n++) {
  const t = Date.now();
  const lvl = PS.generateLevel(n);
  slowest = Math.max(slowest, Date.now() - t);
  const problems = [];
  if (lvl.IW !== lvl.BW * PS.K) problems.push('picture width does not match board');
  // Every colour's sand must exactly fill that colour's blocks.
  const sand = {}, caps = {};
  lvl.grid.forEach((v) => { if (v) { const c = PS.colorOf(v); sand[c] = (sand[c] || 0) + 1; } });
  lvl.blocks.forEach((b) => { caps[b.color] = (caps[b.color] || 0) + b.cap; });
  if (JSON.stringify(Object.entries(sand).sort()) !== JSON.stringify(Object.entries(caps).sort())) problems.push('sand and block capacity differ');
  if (lvl.grid.some((v) => !v)) problems.push('picture has holes');
  if (lvl.blocks.some((b) => b.y === 0)) problems.push('block starts in the intake row');
  if (lvl.blocks.some((b) => b.cap <= 0)) problems.push('empty block');
  const occ = PS.occupancy({ BW: lvl.BW, BH: lvl.BH, blocks: lvl.blocks });
  if (occ.filter(Boolean).length !== lvl.blocks.reduce((a, b) => a + b.cells.length, 0)) problems.push('blocks overlap');
  const r = PS.playThrough(lvl, lvl.solution);
  if (!r.won) problems.push('solution fails: ' + r.reason);
  if (lvl.par !== lvl.solution.length) problems.push('par mismatch');
  if (problems.length) { failures++; console.log(`Level ${n} FAILED:`, problems.join(', ')); }
  else if (n <= 12 || n % 10 === 0) console.log(`Level ${n}: board ${lvl.BW}x${lvl.BH}, picture ${lvl.IW}x${lvl.IH}, ${lvl.palette.length} colours, ${lvl.blocks.length} blocks, par ${lvl.par}`);
}
// Rule checks on a tiny hand-made board.
const K = PS.K;
const mk = (colors) => ({ BW: 2, BH: 3, IW: 2 * K, IH: 2, palette: ['#f00', '#00f'],
  grid: Uint8Array.from(colors.map((c) => (c << 2) + 1)),
  blocks: [{ id: 0, color: 0, cells: [[0, 0]], x: 0, y: 1, cap: K }, { id: 1, color: 1, cells: [[0, 0], [1, 0]], x: 0, y: 2, cap: K * 3 }] });
// Top row of picture all blue, bottom row: left half red, right half blue.
const lvl = mk([...Array(2 * K).fill(1), ...Array(K).fill(0), ...Array(K).fill(1)]);
const s = PS.newState(lvl);
const rules = [];
rules.push(['nothing drinks off the intake row', PS.settle(s) === 0]);
PS.moveBlock(s, 0, 0, 0); PS.settle(s);
rules.push(['red block drinks red sand above it and disappears when full', !PS.blockById(s, 0) && PS.grainsLeft(s) === 3 * K]);
rules.push(['blue sand fell into the gap', s.grid.slice(2 * K, 3 * K).every((v) => v && PS.colorOf(v) === 1)]);
rules.push(['blue block can now slide up', PS.reachable(s, PS.blockById(s, 1)).some((p) => p[1] === 0)]);
PS.moveBlock(s, 1, 0, 0); PS.settle(s);
rules.push(['blue block clears the rest and the picture is empty', PS.isWon(s) && s.blocks.length === 0]);
rules.forEach(([name, ok]) => { if (!ok) { failures++; console.log('Rule FAILED:', name); } });
console.log(`${count} levels + ${rules.length} rule checks, slowest level ${slowest} ms: ${failures ? failures + ' FAILED' : 'all passed'}`);
process.exit(failures ? 1 : 0);
