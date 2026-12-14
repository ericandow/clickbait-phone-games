/* Arrow Exit: game rules, level generator and solver.
 * Pure logic, no DOM. Loaded by the page as a plain script (window.AX)
 * and by Node tests via require().
 *
 * The board is a cols x rows grid. Each arrow is a chain of neighbouring cells,
 * tail first, head last; it bends only at right angles (cells are grid
 * neighbours). The head points away from the cell before it. Tapping an arrow
 * releases it if every cell from its head straight to the edge of the board is
 * empty: it then slides out head first, its body following its own path.
 * Removing an arrow only ever frees cells, so any free arrow is a safe move.
 */
(function (root) {
  'use strict';

  var DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // up, right, down, left
  var COLORS = 8;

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

  // Board size and arrow lengths grow with the level number.
  function levelParams(n) {
    var cols = Math.min(5 + Math.floor((n - 1) / 3), 12);
    var rows = Math.min(Math.round(cols * 1.4), 17);
    return {
      cols: cols,
      rows: rows,
      minLen: n < 4 ? 2 : 3,
      maxLen: Math.min(4 + Math.floor(n / 2), 14),
      turn: Math.min(0.3 + n * 0.02, 0.6),        // chance to bend at each step
      hearts: 3
    };
  }

  // Direction index the head points in.
  function headDir(arrow) {
    var c = arrow.cells, h = c[c.length - 1], p = c[c.length - 2];
    for (var d = 0; d < 4; d++) if (p[0] + DIRS[d][0] === h[0] && p[1] + DIRS[d][1] === h[1]) return d;
    return -1;
  }

  // Grid of arrow ids (-1 = empty) for the arrows still on the board.
  function occupancy(level, arrows) {
    var g = new Array(level.cols * level.rows).fill(-1);
    arrows.forEach(function (a) { a.cells.forEach(function (c) { g[c[1] * level.cols + c[0]] = a.id; }); });
    return g;
  }

  // Cells from just past the head to the edge, in order.
  function rayCells(level, arrow) {
    var d = DIRS[headDir(arrow)], h = arrow.cells[arrow.cells.length - 1], out = [];
    for (var x = h[0] + d[0], y = h[1] + d[1]; x >= 0 && y >= 0 && x < level.cols && y < level.rows; x += d[0], y += d[1]) out.push([x, y]);
    return out;
  }

  // First arrow in the way of this one, as { id, steps } (steps = free cells before it), or null if it can leave.
  function blocker(level, grid, arrow) {
    var ray = rayCells(level, arrow);
    for (var i = 0; i < ray.length; i++) {
      var id = grid[ray[i][1] * level.cols + ray[i][0]];
      if (id >= 0 && id !== arrow.id) return { id: id, steps: i };
    }
    return null;
  }

  function freeArrows(level, arrows) {
    var g = occupancy(level, arrows);
    return arrows.filter(function (a) { return !blocker(level, g, a); }).map(function (a) { return a.id; });
  }

  // Releases free arrows until none are left. Any order works, since releasing never blocks anything.
  // Returns { order, depth, cleared } where depth = number of rounds of simultaneous releases.
  function solve(level, arrows) {
    var left = arrows.slice(), order = [], depth = 0;
    while (left.length) {
      var free = freeArrows(level, left);
      if (!free.length) break;
      depth++;
      order = order.concat(free);
      left = left.filter(function (a) { return free.indexOf(a.id) < 0; });
    }
    return { order: order, depth: depth, cleared: !left.length };
  }

  // Builds one candidate board. Arrows are placed one at a time and each new arrow's
  // path to the edge must be clear of the arrows placed before it, so releasing them
  // in reverse order always works. Later arrows may sit on earlier arrows' paths,
  // which is what makes the order matter.
  function buildBoard(rng, p) {
    var cols = p.cols, rows = p.rows, grid = new Array(cols * rows).fill(-1), arrows = [];
    var empty = function (x, y) { return x >= 0 && y >= 0 && x < cols && y < rows && grid[y * cols + x] < 0; };
    for (var pass = 0; pass < 3; pass++) {
      var cells = [];
      for (var y = 0; y < rows; y++) for (var x = 0; x < cols; x++) if (grid[y * cols + x] < 0) cells.push([x, y]);
      shuffle(rng, cells);
      cells.forEach(function (h) {
        if (!empty(h[0], h[1])) return;
        var dirs = shuffle(rng, [0, 1, 2, 3]);
        for (var k = 0; k < 4; k++) {
          var d = DIRS[dirs[k]], ray = {}, ok = true;
          for (var x = h[0] + d[0], y = h[1] + d[1]; x >= 0 && y >= 0 && x < cols && y < rows; x += d[0], y += d[1]) {
            if (grid[y * cols + x] >= 0) { ok = false; break; }
            ray[x + ',' + y] = true;
          }
          if (!ok) continue;
          var neck = [h[0] - d[0], h[1] - d[1]];
          if (!empty(neck[0], neck[1])) continue;
          // Grow the body backwards from the neck as a self-avoiding walk with right-angle turns.
          var body = [h, neck], used = {}, want = p.minLen + randInt(rng, p.maxLen - p.minLen + 1), dir = (dirs[k] + 2) % 4;
          used[h[0] + ',' + h[1]] = used[neck[0] + ',' + neck[1]] = true;
          while (body.length < want) {
            var last = body[body.length - 1], opts = [];
            var turn = rng() < p.turn;
            var order = turn ? shuffle(rng, [(dir + 1) % 4, (dir + 3) % 4]).concat([dir]) : [dir].concat(shuffle(rng, [(dir + 1) % 4, (dir + 3) % 4]));
            for (var o = 0; o < order.length; o++) {
              var nx = last[0] + DIRS[order[o]][0], ny = last[1] + DIRS[order[o]][1], key = nx + ',' + ny;
              if (empty(nx, ny) && !used[key] && !ray[key]) { opts.push([nx, ny, order[o]]); break; }
            }
            if (!opts.length) break;
            body.push([opts[0][0], opts[0][1]]); used[opts[0][0] + ',' + opts[0][1]] = true; dir = opts[0][2];
          }
          if (body.length < Math.min(p.minLen, 2) || (pass === 0 && body.length < p.minLen)) continue;
          var id = arrows.length;
          body.reverse();                                 // tail first, head last
          body.forEach(function (c) { grid[c[1] * cols + c[0]] = id; });
          arrows.push({ id: id, cells: body, color: 0 });
          break;
        }
      });
    }
    return arrows;
  }

  // Gives touching arrows different colours where possible.
  function paint(rng, level, arrows) {
    var g = occupancy(level, arrows), offset = randInt(rng, COLORS);
    arrows.forEach(function (a) {
      var near = {};
      a.cells.forEach(function (c) {
        DIRS.forEach(function (d) {
          var x = c[0] + d[0], y = c[1] + d[1];
          if (x < 0 || y < 0 || x >= level.cols || y >= level.rows) return;
          var o = g[y * level.cols + x];
          if (o >= 0 && o < a.id) near[arrows[o].color] = true;
        });
      });
      for (var k = 0; k < COLORS; k++) { var col = (offset + a.id * 3 + k) % COLORS; if (!near[col]) { a.color = col; return; } }
      a.color = (offset + a.id) % COLORS;
    });
  }

  function generateLevel(n) {
    var p = levelParams(n), rng = mulberry32(n * 7919 + 1234), best = null;
    for (var t = 0; t < 30; t++) {
      var arrows = buildBoard(rng, p);
      var lvl = { cols: p.cols, rows: p.rows };
      var s = solve(lvl, arrows);
      if (!s.cleared) continue;                         // can't happen by construction, but be safe
      var filled = 0; arrows.forEach(function (a) { filled += a.cells.length; });
      var free0 = freeArrows(lvl, arrows).length;
      // Prefer full boards with long dependency chains and few arrows free at the start.
      var score = filled / (p.cols * p.rows) * 10 + s.depth * 1.5 - free0 / arrows.length * 6;
      if (!best || score > best.score) best = { score: score, arrows: arrows, depth: s.depth, solution: s.order };
    }
    var level = { n: n, cols: p.cols, rows: p.rows, hearts: p.hearts, arrows: best.arrows, depth: best.depth, solution: best.solution };
    paint(rng, level, level.arrows);
    return level;
  }

  function cloneArrows(arrows) { return arrows.map(function (a) { return { id: a.id, cells: a.cells.map(function (c) { return c.slice(); }), color: a.color }; }); }

  // Plays a list of arrow ids in order. Returns { won, bumps, reason }.
  function playThrough(level, ids) {
    var left = cloneArrows(level.arrows), bumps = 0;
    for (var i = 0; i < ids.length; i++) {
      var a = left.filter(function (x) { return x.id === ids[i]; })[0];
      if (!a) return { won: false, bumps: bumps, reason: 'arrow ' + ids[i] + ' not on board' };
      if (blocker(level, occupancy(level, left), a)) { bumps++; continue; }
      left = left.filter(function (x) { return x !== a; });
    }
    return { won: !left.length, bumps: bumps, reason: left.length ? left.length + ' arrows left' : '' };
  }

  var AX = {
    DIRS: DIRS, COLORS: COLORS, levelParams: levelParams, generateLevel: generateLevel, headDir: headDir,
    occupancy: occupancy, rayCells: rayCells, blocker: blocker, freeArrows: freeArrows, solve: solve,
    cloneArrows: cloneArrows, playThrough: playThrough
  };
  if (typeof module === 'object' && module.exports) module.exports = AX;
  else root.AX = AX;
})(this);
