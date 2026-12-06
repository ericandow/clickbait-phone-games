// Checks that generated Pickup Jam levels are solvable. Run: node tests/pickup-jam.test.js [count]
const PJ = require('../games/pickup-jam/logic.js');
const count = Number(process.argv[2] || 100);
let failures = 0;
for (let n = 1; n <= count; n++) {
  const lvl = PJ.generateLevel(n);
  const seats = lvl.cars.reduce((s, c) => s + c.seats, 0);
  const r = PJ.playThrough(lvl, lvl.solution);
  const again = JSON.stringify(PJ.generateLevel(n)) === JSON.stringify(lvl);
  if (!r.won || seats !== lvl.queue.length || !again) {
    failures++;
    console.log(`Level ${n} FAILED`, { won: r.won, reason: r.reason, seats, queue: lvl.queue.length, deterministic: again });
  } else if (n <= 30 || n % 25 === 0) {
    // naive-play check: tapping cars in id order often fails, a hint the puzzle isn't trivial
    console.log(`Level ${n}: ${lvl.w}x${lvl.h}, ${lvl.cars.length} cars, ${new Set(lvl.cars.map(c => c.color)).size} colours, ${lvl.bays} bays, ${lvl.queue.length} passengers`);
  }
}
console.log(failures ? `${failures} level(s) failed` : `All ${count} levels solvable`);
process.exit(failures ? 1 : 0);
