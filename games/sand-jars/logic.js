/* Sand Jars: game rules, level generator and solver.
 * Pure logic, no DOM. Loaded by the page as a plain script (window.SJ)
 * and by Node tests via require().
 *
 * A jar is an array of colour indexes, bottom first, at most CAP long.
 * Pouring moves the whole top layer of one colour from one jar into another
 * jar with room (as much as fits). Any colour may go on any colour.
 * A jar that holds CAP of a single colour seals itself and is out of play.
 */
(function (root) {
  'use strict';

  var CAP = 4;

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

  function isSealed(jar) {
    if (jar.length !== CAP) return false;
    for (var i = 1; i < CAP; i++) if (jar[i] !== jar[0]) return false;
    return true;
  }

  // Length of the single-colour layer on top of a jar.
  function topRun(jar) {
    var n = jar.length;
    if (!n) return 0;
    var c = jar[n - 1], k = 1;
    while (k < n && jar[n - 1 - k] === c) k++;
    return k;
  }

  // How many units a pour from jar a to jar b would move (0 = not allowed).
  function pourAmount(jars, a, b) {
    if (a === b) return 0;
    var from = jars[a], to = jars[b];
    if (!from.length || isSealed(from) || isSealed(to)) return 0;
    return Math.min(topRun(from), CAP - to.length);
  }

  // Applies a pour in place. Returns the number of units moved.
  function pour(jars, a, b) {
    var k = pourAmount(jars, a, b);
    for (var i = 0; i < k; i++) jars[b].push(jars[a].pop());
    return k;
  }

  function isWon(jars) {
    for (var i = 0; i < jars.length; i++) if (jars[i].length && !isSealed(jars[i])) return false;
    return true;
  }

  function cloneJars(jars) { return jars.map(function (j) { return j.slice(); }); }

  /* ---------------- Solver ---------------- */

  // The solver works on jars as short strings (one character per unit, bottom first): much faster to copy and hash.
  function toStrs(jars) {
    return jars.map(function (j) { return j.map(function (c) { return String.fromCharCode(97 + c); }).join(''); });
  }
  function strSealed(s) { return s.length === CAP && s[0] === s[1] && s[1] === s[2] && s[2] === s[3]; }
  function strTopRun(s) {
    var n = s.length, k = 1;
    if (!n) return 0;
    while (k < n && s[n - 1 - k] === s[n - 1]) k++;
    return k;
  }
  function strWon(js) {
    for (var i = 0; i < js.length; i++) if (js[i].length && !strSealed(js[i])) return false;
    return true;
  }
  function stateKey(js) { return js.slice().sort().join('|'); }

  // Lower is closer to solved.
  function heuristic(js) {
    var h = 0;
    for (var i = 0; i < js.length; i++) {
      var j = js[i], n = j.length;
      if (!n || strSealed(j)) continue;
      var k = 1;
      while (k < n && j[k] === j[0]) k++;
      h += 3 * (n - k) + 1;                          // sand sitting on a different colour, and an unfinished jar
      for (var m = 1; m < n; m++) if (j[m] !== j[m - 1]) h += 2;   // each layer boundary has to be undone
    }
    return h;
  }

  function sensibleMoves(js) {
    var moves = [], n = js.length, firstEmpty = -1;
    for (var b = 0; b < n; b++) if (!js[b].length) { firstEmpty = b; break; }
    for (var a = 0; a < n; a++) {
      var from = js[a];
      if (!from.length || strSealed(from)) continue;
      var run = strTopRun(from);
      for (var t = 0; t < n; t++) {
        if (t === a) continue;
        var to = js[t];
        if (to.length === CAP || strSealed(to)) continue;
        if (!to.length) {
          if (t !== firstEmpty) continue;              // all empty jars are alike
          if (run === from.length) continue;            // moving a whole one-colour jar into an empty one is pointless
        }
        moves.push(a, t, Math.min(run, CAP - to.length));
      }
    }
    return moves;
  }

  // Heap of [priority, node]
  function Heap() { this.a = []; }
  Heap.prototype.push = function (p, v) {
    var a = this.a; a.push([p, v]);
    var i = a.length - 1;
    while (i > 0) {
      var q = (i - 1) >> 1;
      if (a[q][0] <= a[i][0]) break;
      var t = a[q]; a[q] = a[i]; a[i] = t; i = q;
    }
  };
  Heap.prototype.pop = function () {
    var a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      var i = 0;
      for (;;) {
        var l = 2 * i + 1, r = l + 1, m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        var t = a[m]; a[m] = a[i]; a[i] = t; i = m;
      }
    }
    return top[1];
  };

  /* Greedy best-first search. Jars are interchangeable, so states are
   * deduplicated on the sorted list of jars. Used to prove every generated
   * level solvable, to set its par, and for the in-game hint.
   * Returns a list of [from, to] moves that solves the jars, or null if none
   * was found within `budget` expanded states.
   */
  function solve(startJars, budget) {
    budget = budget || 4000;
    var start = { js: toStrs(startJars), parent: null, move: null, g: 0 };
    if (strWon(start.js)) return [];
    var seen = Object.create(null);
    seen[stateKey(start.js)] = 1;
    var heap = new Heap();
    heap.push(0, start);
    var expanded = 0;
    while (heap.a.length && expanded < budget) {
      var node = heap.pop();
      expanded++;
      var mv = sensibleMoves(node.js);
      for (var i = 0; i < mv.length; i += 3) {
        var a = mv[i], b = mv[i + 1], k = mv[i + 2];
        var js = node.js.slice();
        var moved = js[a].slice(js[a].length - k);
        js[a] = js[a].slice(0, js[a].length - k);
        js[b] = js[b] + moved;
        var key = stateKey(js);
        if (seen[key]) continue;
        seen[key] = 1;
        var child = { js: js, parent: node, move: [a, b], g: node.g + 1 };
        if (strWon(js)) {
          var path = [];
          for (var p = child; p.parent; p = p.parent) path.push(p.move);
          solve.lastExpanded = expanded;
          return path.reverse();
        }
        // mostly greedy, with a small pull toward shorter solutions
        heap.push(heuristic(js) * 4 + child.g, child);
      }
    }
    solve.lastExpanded = expanded;
    return null;
  }

  function playThrough(jars, moves) {
    var s = cloneJars(jars);
    for (var i = 0; i < moves.length; i++) {
      if (!pour(s, moves[i][0], moves[i][1])) return { won: false, reason: 'illegal move ' + i };
    }
    return { won: isWon(s), reason: isWon(s) ? null : 'not finished' };
  }

  /* ---------------- Levels ---------------- */

  var MAX_COLORS = 10;

  function levelParams(n) {
    // 12 jars at level 1, two more per level up to three dozen.
    var jars = Math.min(36, 10 + 2 * n);
    var empty = n <= 2 ? 3 : 2;
    var filled = jars - empty;
    var colors = Math.min(MAX_COLORS, filled, 4 + Math.floor((n + 1) / 2));
    return { jars: jars, empty: empty, filled: filled, colors: colors };
  }

  function generateLevel(n) {
    var p = levelParams(n);
    for (var attempt = 0; attempt < 50; attempt++) {
      var rng = mulberry32(n * 7919 + attempt * 104729 + 13);
      // Each filled jar's worth of sand is one colour; spread jars across colours evenly.
      var palette = shuffle(rng, Array.from({ length: MAX_COLORS }, function (_, i) { return i; })).slice(0, p.colors);
      var units = [];
      for (var i = 0; i < p.filled; i++) for (var k = 0; k < CAP; k++) units.push(palette[i % p.colors]);
      shuffle(rng, units);
      var jars = [];
      for (i = 0; i < p.filled; i++) jars.push(units.slice(i * CAP, i * CAP + CAP));
      if (jars.some(isSealed)) continue;
      // empty jars go in random spots
      for (i = 0; i < p.empty; i++) jars.splice(randInt(rng, jars.length + 1), 0, []);
      var sol = solve(jars, 2500);
      if (!sol) continue;
      return { n: n, jars: jars, colors: palette.slice().sort(function (a, b) { return a - b; }), solution: sol, par: sol.length };
    }
    throw new Error('could not build level ' + n);
  }

  var api = {
    CAP: CAP,
    isSealed: isSealed,
    topRun: topRun,
    pourAmount: pourAmount,
    pour: pour,
    isWon: isWon,
    cloneJars: cloneJars,
    solve: solve,
    playThrough: playThrough,
    levelParams: levelParams,
    generateLevel: generateLevel
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SJ = api;
})(this);
