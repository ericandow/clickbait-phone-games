/* Pixel Sift: rules, sand simulation, level generator and solver. No DOM here, so tests can run it in node.
 *
 * The top of the screen is a pixel picture made of sand grains (grid IW x IH, IW = BW * K).
 * The bottom is a BW x BH sliding-block board. A block with any cell in the board's top row
 * sucks grains of its own colour out of the bottom row of the picture, from the K picture
 * columns above each of those cells. Sand falls (straight down, or diagonally like real sand)
 * to fill the gaps. A block that has taken its full capacity disappears. Empty the picture to win.
 */
(function (root) {
  'use strict';

  var K = 8;                 // picture columns per board column
  var REACH = 3;             // rows a block can reach up into the picture

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randInt(rng, n) { return Math.floor(rng() * n); }
  function shuffle(rng, arr) {
    for (var i = arr.length - 1; i > 0; i--) { var j = randInt(rng, i + 1), t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }

  /* ---------------- Block shapes ---------------- */

  function norm(cells) {
    var mx = Math.min.apply(null, cells.map(function (c) { return c[0]; }));
    var my = Math.min.apply(null, cells.map(function (c) { return c[1]; }));
    return cells.map(function (c) { return [c[0] - mx, c[1] - my]; })
      .sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  }
  function rotations(cells) {
    var out = [], seen = {}, cur = cells;
    for (var r = 0; r < 4; r++) {
      var n = norm(cur), key = JSON.stringify(n);
      if (!seen[key]) { seen[key] = 1; out.push(n); }
      cur = cur.map(function (c) { return [-c[1], c[0]]; });
    }
    return out;
  }
  // Shapes by size. Bars are what the ads mostly show; the four-cell pieces add tetromino variety.
  var SHAPES = {
    1: rotations([[0, 0]]),
    2: rotations([[0, 0], [1, 0]]),
    3: rotations([[0, 0], [1, 0], [2, 0]]).concat(rotations([[0, 0], [1, 0], [0, 1]])),
    4: [].concat(
      rotations([[0, 0], [1, 0], [2, 0], [3, 0]]),            // I
      rotations([[0, 0], [1, 0], [0, 1], [1, 1]]),            // O
      rotations([[0, 0], [1, 0], [2, 0], [1, 1]]),            // T
      rotations([[0, 0], [1, 0], [2, 0], [2, 1]]),            // L
      rotations([[0, 0], [1, 0], [2, 0], [0, 1]]),            // J
      rotations([[1, 0], [2, 0], [0, 1], [1, 1]]),            // S
      rotations([[0, 0], [1, 0], [1, 1], [2, 1]])             // Z
    )
  };

  /* ---------------- Pictures ----------------
   * Each scene paints a W x H picture into palette indexes. Coordinates are jittered a little per
   * grain so the edges between colours look dithered, like a sand painting.
   */

  function inCircle(x, y, cx, cy, r) { var dx = x - cx, dy = y - cy; return dx * dx + dy * dy <= r * r; }
  function inEllipse(x, y, cx, cy, rx, ry) { var dx = (x - cx) / rx, dy = (y - cy) / ry; return dx * dx + dy * dy <= 1; }
  function pick(rng, arr) { return arr[randInt(rng, arr.length)]; }

  var SKIES = ['#7ec8f2', '#9ad7f5', '#f6b38f', '#c4a7ef'];

  var SCENES = [
    function hills(W, H, rng) {
      var sky = pick(rng, SKIES), sunX = W * (0.2 + rng() * 0.6), sunY = H * 0.24, sunR = H * 0.14;
      var ph1 = rng() * 6, ph2 = rng() * 6;
      return {
        palette: [sky, '#ffd23f', '#2f8f4e', '#7ccf52', '#ffffff'],
        px: function (x, y) {
          if (y > H * (0.74 + 0.07 * Math.sin(x / W * 5 + ph2))) return 3;
          if (y > H * (0.5 + 0.1 * Math.sin(x / W * 3.4 + ph1))) return 2;
          if (inCircle(x, y, sunX, sunY, sunR)) return 1;
          if (inEllipse(x, y, W - sunX, H * 0.2, W * 0.14, H * 0.06)) return 4;
          return 0;
        }
      };
    },
    function sailboat(W, H, rng) {
      var sky = pick(rng, ['#9ad7f5', '#f6b38f', '#ffd0dc']), horizon = H * (0.56 + rng() * 0.06);
      var bx = W * (0.3 + rng() * 0.4), sunX = bx < W / 2 ? W * 0.78 : W * 0.22;
      return {
        palette: [sky, '#f9c22e', '#2a6fd6', '#8a4b2a', '#ffffff', '#e8504a'],
        px: function (x, y) {
          var hullTop = horizon - H * 0.02, hullBot = horizon + H * 0.1;
          if (y >= hullTop && y <= hullBot) {
            var t = (y - hullTop) / (hullBot - hullTop), half = W * (0.2 - 0.07 * t);
            if (Math.abs(x - bx) <= half) return 3;
          }
          if (y > horizon) return 2;
          if (y < hullTop && y > H * 0.12) {
            var s = (hullTop - y) / (hullTop - H * 0.12);                      // 0 at boom, 1 at mast top
            if (x >= bx - W * 0.01 && x <= bx + W * 0.17 * (1 - s)) return 4;
            if (x < bx - W * 0.02 && x >= bx - W * 0.12 * (1 - s)) return 5;
          }
          if (inCircle(x, y, sunX, H * 0.22, H * 0.13)) return 1;
          return 0;
        }
      };
    },
    function mushroom(W, H, rng) {
      var cx = W * (0.4 + rng() * 0.2), capY = H * 0.5, capRx = W * 0.36, capRy = H * 0.36;
      var spots = [];
      for (var i = 0; i < 5; i++) spots.push([cx + (rng() - 0.5) * capRx * 1.3, capY - capRy * (0.25 + rng() * 0.55), H * (0.06 + rng() * 0.04)]);
      var cap = pick(rng, ['#e8504a', '#8a5bd6', '#f39237']);
      return {
        palette: ['#bfeee6', cap, '#ffffff', '#f4dfb5', '#5cb84e'],
        px: function (x, y) {
          if (y > H * 0.86) return 4;
          if (y <= capY && inEllipse(x, y, cx, capY, capRx, capRy)) {
            for (var i = 0; i < spots.length; i++) if (inCircle(x, y, spots[i][0], spots[i][1], spots[i][2])) return 2;
            return 1;
          }
          if (y > capY && Math.abs(x - cx) < W * 0.11) return 3;
          return 0;
        }
      };
    },
    function flower(W, H, rng) {
      var cx = W * (0.35 + rng() * 0.3), cy = H * 0.36, petals = 5 + randInt(rng, 3), pr = H * 0.13, ph = rng() * 6;
      var petal = pick(rng, ['#f07ab0', '#8a5bd6', '#e8504a', '#3d7be0']);
      return {
        palette: ['#d8f1ff', petal, '#ffd23f', '#2f8f4e', '#9b6b43'],
        px: function (x, y) {
          if (y > H * 0.88) return 4;
          if (inCircle(x, y, cx, cy, pr * 0.9)) return 2;
          for (var i = 0; i < petals; i++) {
            var a = ph + i * Math.PI * 2 / petals;
            if (inCircle(x, y, cx + Math.cos(a) * pr * 1.5, cy + Math.sin(a) * pr * 1.5, pr * 1.05)) return 1;
          }
          if (y > cy && Math.abs(x - cx) < W * 0.03) return 3;
          if (inEllipse(x, y, cx + W * 0.1, H * 0.7, W * 0.1, H * 0.05)) return 3;
          return 0;
        }
      };
    },
    function house(W, H, rng) {
      var hx = W * (0.3 + rng() * 0.4), hw = W * 0.24, top = H * 0.48, roofTop = H * 0.2, ground = H * 0.82;
      var roof = pick(rng, ['#e8504a', '#3d7be0', '#8a5bd6']);
      return {
        palette: ['#9ad7f5', '#f4dfb5', roof, '#8a4b2a', '#5cb84e', '#ffd23f'],
        px: function (x, y) {
          if (y > ground) return 4;
          if (y > top && Math.abs(x - hx) <= hw) {
            if (y > ground - H * 0.2 && Math.abs(x - hx) < W * 0.05) return 3;
            if (y > top + H * 0.06 && y < top + H * 0.15 && Math.abs(Math.abs(x - hx) - hw * 0.6) < W * 0.05) return 5;
            return 1;
          }
          if (y > roofTop && y <= top) {
            var half = (hw + W * 0.05) * (y - roofTop) / (top - roofTop);
            if (Math.abs(x - hx) <= half) return 2;
          }
          if (inCircle(x, y, hx < W / 2 ? W * 0.82 : W * 0.18, H * 0.18, H * 0.1)) return 5;
          return 0;
        }
      };
    },
    function appleTree(W, H, rng) {
      var tx = W * (0.35 + rng() * 0.3), cy = H * 0.36, r = H * 0.3, apples = [];
      for (var i = 0; i < 6; i++) { var a = rng() * 6.28, d = rng() * r * 0.75; apples.push([tx + Math.cos(a) * d, cy + Math.sin(a) * d]); }
      return {
        palette: [pick(rng, SKIES), '#2f8f4e', '#e8504a', '#8a4b2a', '#a3cf3e'],
        px: function (x, y) {
          if (y > H * 0.84) return 4;
          if (inCircle(x, y, tx, cy, r) || inCircle(x, y, tx - r * 0.7, cy + r * 0.3, r * 0.6) || inCircle(x, y, tx + r * 0.7, cy + r * 0.3, r * 0.6)) {
            for (var i = 0; i < apples.length; i++) if (inCircle(x, y, apples[i][0], apples[i][1], H * 0.055)) return 2;
            return 1;
          }
          if (y > cy && Math.abs(x - tx) < W * 0.06) return 3;
          return 0;
        }
      };
    },
    function desert(W, H, rng) {
      var cx = W * (0.3 + rng() * 0.4), ph = rng() * 6;
      return {
        palette: ['#f6b38f', '#fff1a8', '#e8b75a', '#2f8f4e', '#c4703a'],
        px: function (x, y) {
          var dune = H * (0.72 + 0.06 * Math.sin(x / W * 4 + ph));
          var cactus = (Math.abs(x - cx) < W * 0.05 && y > H * 0.25) ||
            (Math.abs(x - (cx - W * 0.13)) < W * 0.04 && y > H * 0.38 && y < H * 0.56) ||
            (y > H * 0.52 && y < H * 0.58 && x > cx - W * 0.17 && x < cx) ||
            (Math.abs(x - (cx + W * 0.12)) < W * 0.04 && y > H * 0.32 && y < H * 0.5) ||
            (y > H * 0.46 && y < H * 0.52 && x < cx + W * 0.16 && x > cx);
          if (cactus && y < H * 0.86) return 3;
          if (y > H * 0.88) return 4;
          if (y > dune) return 2;
          if (inCircle(x, y, cx < W / 2 ? W * 0.78 : W * 0.22, H * 0.25, H * 0.15)) return 1;
          return 0;
        }
      };
    },
    function snowyNight(W, H, rng) {
      var mx = W * (0.15 + rng() * 0.2), tx = W * (0.6 + rng() * 0.2), ph = rng() * 6;
      return {
        palette: ['#24305e', '#fff4b8', '#f4f7ff', '#1f6b45', '#5a3a28'],
        px: function (x, y) {
          var snow = H * (0.78 + 0.04 * Math.sin(x / W * 5 + ph));
          if (y > snow) return 2;
          var tierW = function (t, b) { return (y - t) / (b - t); };
          for (var i = 0; i < 3; i++) {
            var t = H * (0.15 + i * 0.17), b = t + H * 0.26;
            if (y >= t && y <= b && Math.abs(x - tx) <= W * (0.1 + i * 0.04) * tierW(t, b)) return 3;
          }
          if (y > H * 0.66 && Math.abs(x - tx) < W * 0.03) return 4;
          if (inCircle(x, y, mx, H * 0.24, H * 0.13) && !inCircle(x, y, mx + H * 0.07, H * 0.2, H * 0.12)) return 1;
          return 0;
        }
      };
    }
  ];

  // Paint a picture: returns { palette, cells: Uint8Array of palette index + 1 }.
  function paint(W, H, rng, sceneIdx, maxColors) {
    var scene = SCENES[sceneIdx % SCENES.length](W, H, rng);
    var cells = new Uint8Array(W * H);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var jx = x + 0.5 + (rng() - 0.5) * 1.2, jy = y + 0.5 + (rng() - 0.5) * 1.2;
      cells[y * W + x] = scene.px(jx, jy) + 1;
    }
    var palette = scene.palette.slice();
    // Merge colours that are too small to be worth a block, and the smallest ones past maxColors,
    // into the colour they touch most.
    var minCount = Math.max(30, Math.round(W * H * 0.025));
    for (;;) {
      var counts = palette.map(function () { return 0; });
      for (var i = 0; i < cells.length; i++) counts[cells[i] - 1]++;
      var alive = [], smallest = -1;
      counts.forEach(function (c, ci) { if (c > 0) { alive.push(ci); if (smallest < 0 || c < counts[smallest]) smallest = ci; } });
      if (alive.length <= 1 || (counts[smallest] >= minCount && alive.length <= maxColors)) break;
      var touch = palette.map(function () { return 0; });
      for (var p = 0; p < cells.length; p++) {
        if (cells[p] - 1 !== smallest) continue;
        var px = p % W, py = (p / W) | 0;
        [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]].forEach(function (d) {
          var nx = px + d[0], ny = py + d[1];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
          var c = cells[ny * W + nx] - 1;
          if (c !== smallest) touch[c]++;
        });
      }
      var into = -1;
      touch.forEach(function (t, ci) { if (ci !== smallest && counts[ci] > 0 && (into < 0 || t > touch[into])) into = ci; });
      if (into < 0) into = alive.filter(function (a) { return a !== smallest; })[0];
      for (var q = 0; q < cells.length; q++) if (cells[q] - 1 === smallest) cells[q] = into + 1;
    }
    // Re-index to the colours still in use.
    var used = [], map = {};
    for (var u = 0; u < cells.length; u++) { var c = cells[u] - 1; if (!(c in map)) { map[c] = -1; } }
    palette.forEach(function (col, ci) { if (ci in map) { map[ci] = used.length; used.push(col); } });
    for (var v = 0; v < cells.length; v++) cells[v] = map[cells[v] - 1] + 1;
    return { palette: used, cells: cells };
  }

  /* ---------------- Game state ----------------
   * grid value: 0 = empty, otherwise ((colour << 2) | shade) + 1. Shade (0-3) is a per-grain tint
   * that travels with the grain so the sand sparkles as it falls.
   */
  function colorOf(v) { return (v - 1) >> 2; }

  function newState(level) {
    return {
      BW: level.BW, BH: level.BH, IW: level.IW, IH: level.IH,
      grid: Uint8Array.from(level.grid),
      blocks: level.blocks.map(function (b) { return { id: b.id, color: b.color, cells: b.cells, x: b.x, y: b.y, cap: b.cap, rem: b.cap }; }),
      tick: 0
    };
  }
  function cloneState(s) {
    return {
      BW: s.BW, BH: s.BH, IW: s.IW, IH: s.IH, grid: Uint8Array.from(s.grid), tick: s.tick,
      blocks: s.blocks.map(function (b) { return { id: b.id, color: b.color, cells: b.cells, x: b.x, y: b.y, cap: b.cap, rem: b.rem }; })
    };
  }
  function blockById(s, id) { for (var i = 0; i < s.blocks.length; i++) if (s.blocks[i].id === id) return s.blocks[i]; return null; }

  // Board occupancy: block id + 1 per cell, 0 for empty.
  function occupancy(s, skipId) {
    var occ = new Int16Array(s.BW * s.BH);
    for (var i = 0; i < s.blocks.length; i++) {
      var b = s.blocks[i];
      if (b.id === skipId) continue;
      for (var j = 0; j < b.cells.length; j++) occ[(b.y + b.cells[j][1]) * s.BW + b.x + b.cells[j][0]] = b.id + 1;
    }
    return occ;
  }
  // Can block b sit with its anchor at (x, y)? Cells holding b itself count as free.
  function fits(s, occ, b, x, y) {
    var self = b.id + 1;
    for (var i = 0; i < b.cells.length; i++) {
      var cx = x + b.cells[i][0], cy = y + b.cells[i][1];
      if (cx < 0 || cy < 0 || cx >= s.BW || cy >= s.BH) return false;
      var o = occ[cy * s.BW + cx];
      if (o && o !== self) return false;
    }
    return true;
  }
  // Every anchor position the block can slide to in one drag (other blocks stay put).
  var DIRS = [1, 0, -1, 0, 0, 1, 0, -1];
  function reachable(s, b, occ) {
    occ = occ || occupancy(s);
    var BW = s.BW, seen = new Uint8Array(BW * s.BH), out = [[b.x, b.y]];
    seen[b.y * BW + b.x] = 1;
    for (var h = 0; h < out.length; h++) {
      var px = out[h][0], py = out[h][1];
      for (var d = 0; d < 8; d += 2) {
        var nx = px + DIRS[d], ny = py + DIRS[d + 1];
        if (nx < 0 || ny < 0 || nx >= BW || ny >= s.BH || seen[ny * BW + nx]) continue;
        seen[ny * BW + nx] = 1;
        if (fits(s, occ, b, nx, ny)) out.push([nx, ny]);
      }
    }
    return out;
  }
  // Picture columns a block drinks from at anchor (x, y): K columns above each of its top-row cells.
  function intakeColumns(s, b, x, y) {
    var cols = [];
    b.cells.forEach(function (c) {
      if (y + c[1] !== 0) return;
      for (var k = 0; k < K; k++) cols.push((x + c[0]) * K + k);
    });
    return cols;
  }

  // One simulation step: blocks in the top row take one grain per intake column, then sand falls one row.
  // Returns null when nothing happened, else { taken: [{x, block}], gone: [block] }.
  function tick(s) {
    var IW = s.IW, IH = s.IH, g = s.grid, bottom = (IH - 1) * IW, taken = [], gone = [], moved = false;
    for (var i = 0; i < s.blocks.length; i++) {
      var b = s.blocks[i];
      if (b.rem <= 0) continue;
      var cols = intakeColumns(s, b, b.x, b.y);
      for (var j = 0; j < cols.length && b.rem > 0; j++) {
        // Reach a few grains up past odd colours, so a stray speck doesn't plug a column.
        for (var r = 0; r < REACH; r++) {
          var at = bottom - r * IW + cols[j], v = g[at];
          if (v && colorOf(v) === b.color) { g[at] = 0; b.rem--; taken.push({ x: cols[j], y: IH - 1 - r, v: v, block: b }); break; }
        }
      }
    }
    for (var gi = s.blocks.length - 1; gi >= 0; gi--) if (s.blocks[gi].rem <= 0) { gone.push(s.blocks[gi]); s.blocks.splice(gi, 1); }
    // Sand: bottom-up so a whole column drops a row per step; diagonal side alternates per step.
    var flip = s.tick & 1;
    for (var y = IH - 2; y >= 0; y--) {
      var row = y * IW, below = row + IW;
      for (var n = 0; n < IW; n++) {
        var x = flip ? IW - 1 - n : n, v2 = g[row + x];
        if (!v2) continue;
        if (!g[below + x]) { g[below + x] = v2; g[row + x] = 0; moved = true; continue; }
        var d1 = flip ? 1 : -1, x1 = x + d1, x2 = x - d1;
        if (x1 >= 0 && x1 < IW && !g[below + x1] && !g[row + x1]) { g[below + x1] = v2; g[row + x] = 0; moved = true; }
        else if (x2 >= 0 && x2 < IW && !g[below + x2] && !g[row + x2]) { g[below + x2] = v2; g[row + x] = 0; moved = true; }
      }
    }
    s.tick++;
    if (!moved && !taken.length) return null;
    return { taken: taken, gone: gone };
  }
  function settle(s) {
    var steps = 0, took = 0;
    for (var r; steps < 20000 && (r = tick(s)); steps++) took += r.taken.length;
    return took;
  }
  function moveBlock(s, id, x, y) { var b = blockById(s, id); b.x = x; b.y = y; }
  function isWon(s) { for (var i = 0; i < s.grid.length; i++) if (s.grid[i]) return false; return true; }
  function grainsLeft(s) { var n = 0; for (var i = 0; i < s.grid.length; i++) if (s.grid[i]) n++; return n; }

  /* ---------------- Solver ----------------
   * Greedy: each turn, drag the block that can drink the most grains right now (counting the matching
   * run at the bottom of each intake column). If nothing can drink, move one other block out of the
   * way first. Used to check every generated level, to set par, and for the Hint button.
   */
  function runAt(s, col, color) {
    var n = 0, miss = 0;
    for (var y = s.IH - 1; y >= 0 && miss < REACH; y--) {
      var v = s.grid[y * s.IW + col];
      if (!v) break;
      if (colorOf(v) === color) n++; else miss++;
    }
    return n;
  }
  // gains[color * BW + boardCol]: grains of that colour a top-row cell in that board column can drink now.
  function gainTable(s) {
    var colors = 0;
    s.blocks.forEach(function (b) { colors = Math.max(colors, b.color + 1); });
    var t = new Int32Array(colors * s.BW);
    for (var c = 0; c < colors; c++) for (var bc = 0; bc < s.BW; bc++) {
      var sum = 0;
      for (var k = 0; k < K; k++) sum += runAt(s, bc * K + k, c);
      t[c * s.BW + bc] = sum;
    }
    return t;
  }
  function bestDirect(s, table) {
    table = table || gainTable(s);
    var best = null, occ = null, BW = s.BW;
    for (var i = 0; i < s.blocks.length; i++) {
      var b = s.blocks[i], any = false;
      for (var bc = 0; bc < BW && !any; bc++) if (table[b.color * BW + bc]) any = true;
      if (!any) continue;
      occ = occ || occupancy(s);
      var ps = reachable(s, b, occ);
      for (var j = 1; j < ps.length; j++) {          // ps[0] is where it already is
        var x = ps[j][0], y = ps[j][1], gain = 0, top = 0;
        for (var c = 0; c < b.cells.length; c++) {
          if (y + b.cells[c][1] !== 0) continue;
          top++;
          gain += table[b.color * BW + x + b.cells[c][0]];
        }
        if (!gain) continue;
        gain = Math.min(gain, b.rem);
        // Prefer big gains; among equals prefer finishing the block, then fewer top-row cells used.
        var score = gain * 100 + (gain >= b.rem ? 50 : 0) - top;
        if (!best || score > best.score) best = { id: b.id, x: x, y: y, score: score };
      }
    }
    return best;
  }
  function unjam(s, limit) {
    var start = s.blocks.map(function (b) { return [b.x, b.y]; });
    var key = function (pos) { return pos.map(function (p) { return p[0] + ',' + p[1]; }).join(';'); };
    var seen = {}, queue = [{ pos: start, path: [] }], head = 0, best = null, table = gainTable(s);
    seen[key(start)] = 1;
    var setPos = function (pos) { s.blocks.forEach(function (b, i) { b.x = pos[i][0]; b.y = pos[i][1]; }); };
    while (head < queue.length && head < limit && !best) {
      var node = queue[head++];
      setPos(node.pos);
      var occ = occupancy(s);
      for (var i = 0; i < s.blocks.length && !best; i++) {
        var b = s.blocks[i], ox = b.x, oy = b.y, ps = reachable(s, b, occ);
        for (var j = 0; j < ps.length; j++) {
          if (ps[j][0] === ox && ps[j][1] === oy) continue;
          var pos = node.pos.slice(); pos[i] = ps[j];
          var k = key(pos);
          if (seen[k]) continue;
          seen[k] = 1;
          b.x = ps[j][0]; b.y = ps[j][1];
          var path = node.path.concat([[b.id, b.x, b.y]]);
          if (bestDirect(s, table)) { best = path; break; }
          queue.push({ pos: pos, path: path });
        }
        b.x = ox; b.y = oy;
      }
    }
    setPos(start);
    return best;
  }
  function solve(state, maxMoves) {
    var s = cloneState(state), moves = [];
    settle(s);
    maxMoves = maxMoves || 400;
    while (!isWon(s)) {
      if (moves.length >= maxMoves) { return null; }
      var m = bestDirect(s);
      if (m) { moveBlock(s, m.id, m.x, m.y); settle(s); moves.push([m.id, m.x, m.y]); continue; }
      // Make room: breadth-first search over block rearrangements (sand ignored) for the
      // shortest run of drags after which some block can drink.
      var path = unjam(s, 1500);
      if (!path) return null;
      for (var pi = 0; pi < path.length; pi++) {
        if (!blockById(s, path[pi][0])) break;
        moveBlock(s, path[pi][0], path[pi][1], path[pi][2]); settle(s); moves.push(path[pi]);
      }
    }
    return moves;
  }
  // Replays moves from the start of a level; returns { won, state }.
  function playThrough(level, moves) {
    var s = newState(level);
    settle(s);
    for (var i = 0; i < moves.length; i++) {
      var b = blockById(s, moves[i][0]);
      if (!b) return { won: false, reason: 'move ' + i + ' uses a finished block' };
      var ok = reachable(s, b).some(function (p) { return p[0] === moves[i][1] && p[1] === moves[i][2]; });
      if (!ok) return { won: false, reason: 'move ' + i + ' is not reachable' };
      moveBlock(s, b.id, moves[i][1], moves[i][2]);
      settle(s);
    }
    return { won: isWon(s), reason: isWon(s) ? '' : 'grains left: ' + grainsLeft(s), state: s };
  }

  /* ---------------- Levels ---------------- */

  function levelParams(n) {
    if (n <= 1) return { BW: 5, BH: 4, colors: 3, fill: 0.45 };
    if (n <= 3) return { BW: 5, BH: 5, colors: 4, fill: 0.5 };
    if (n <= 6) return { BW: 6, BH: 5, colors: 4, fill: 0.55 };
    if (n <= 10) return { BW: 6, BH: 6, colors: 5, fill: 0.6 };
    if (n <= 16) return { BW: 7, BH: 6, colors: 5, fill: 0.66 };
    if (n <= 25) return { BW: 7, BH: 6, colors: 6, fill: 0.72 };
    return { BW: 7, BH: 7, colors: 6, fill: 0.76 };
  }

  function tryLevel(n, attempt) {
    var p = levelParams(n), rng = mulberry32(n * 7919 + attempt * 104729 + 17);
    var IW = p.BW * K, IH = Math.round(IW * 0.82);
    var pic = paint(IW, IH, rng, (n - 1 + attempt) % SCENES.length, p.colors);
    var colors = pic.palette.length, counts = pic.palette.map(function () { return 0; });
    var grid = new Uint8Array(IW * IH);
    for (var i = 0; i < grid.length; i++) {
      var c = pic.cells[i] - 1;
      counts[c]++;
      grid[i] = ((c << 2) | randInt(rng, 4)) + 1;
    }
    // Blocks per colour, roughly in proportion to how much sand of that colour there is.
    var area = p.BW * (p.BH - 1), target = Math.max(colors, Math.round(area * p.fill / 3.4));
    var total = IW * IH, specs = [];
    counts.forEach(function (cnt, ci) {
      var nb = Math.max(1, Math.round(cnt * target / total)), sizes = [];
      var share = cnt / nb / (total / target);
      for (var k = 0; k < nb; k++) sizes.push(share < 0.55 ? 2 : share < 0.85 ? 3 : 4);
      var cellSum = sizes.reduce(function (a, b) { return a + b; }, 0), given = 0;
      sizes.forEach(function (sz, k) {
        var cap = k === sizes.length - 1 ? cnt - given : Math.round(cnt * sz / cellSum);
        given += cap;
        specs.push({ color: ci, size: sz, cap: cap });
      });
    });
    // Place them on the board below the intake row, biggest first.
    specs.sort(function (a, b) { return b.size - a.size || a.color - b.color; });
    var s = { BW: p.BW, BH: p.BH, blocks: [] };
    for (var si = 0; si < specs.length; si++) {
      var sp = specs[si], placed = false;
      for (var t = 0; t < 300 && !placed; t++) {
        var shape = pick(rng, SHAPES[sp.size]);
        var b = { id: si, color: sp.color, cells: shape, cap: sp.cap };
        var x = randInt(rng, p.BW), y = 1 + randInt(rng, p.BH - 1);
        if (fits(s, occupancy(s), b, x, y)) { b.x = x; b.y = y; s.blocks.push(b); placed = true; }
      }
      if (!placed) return null;
    }
    // A free row 0 plus some empty cells is needed to move at all.
    var level = { n: n, BW: p.BW, BH: p.BH, IW: IW, IH: IH, palette: pic.palette, grid: grid,
      blocks: s.blocks.map(function (b, i) { return { id: i, color: b.color, cells: b.cells, x: b.x, y: b.y, cap: b.cap }; }) };
    var sol = solve(newState(level));
    if (!sol || sol.length > 30 + 9 * level.blocks.length + attempt * 4) return null;
    var check = playThrough(level, sol);
    if (!check.won) return null;
    level.solution = sol;
    level.par = sol.length;
    return level;
  }

  var cache = {};
  function generateLevel(n) {
    if (cache[n]) return cache[n];
    for (var attempt = 0; attempt < 120; attempt++) {
      var lvl = tryLevel(n, attempt);
      if (lvl) { cache[n] = lvl; return lvl; }
    }
    throw new Error('Could not generate level ' + n);
  }

  var api = {
    K: K, REACH: REACH, SHAPES: SHAPES, SCENES: SCENES, levelParams: levelParams, generateLevel: generateLevel,
    newState: newState, cloneState: cloneState, occupancy: occupancy, fits: fits, reachable: reachable,
    intakeColumns: intakeColumns, tick: tick, settle: settle, moveBlock: moveBlock, blockById: blockById,
    isWon: isWon, grainsLeft: grainsLeft, colorOf: colorOf, solve: solve, unjam: unjam, bestDirect: bestDirect, playThrough: playThrough
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PS = api;
})(this);
