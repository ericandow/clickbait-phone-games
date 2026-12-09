/* Bubble Reef: game rules, level generator and solver.
 * Pure logic, no DOM. Loaded by the page as a plain script (window.BR)
 * and by Node tests via require().
 *
 * Fish float in bubbles. A bubble holds a stack of layers; only the top layer
 * (layers[0]) is visible and tappable. Taking every fish of the top layer
 * reveals the next one; an empty bubble pops.
 * A tapped fish swims to a bowl that wants its type (3 per bowl), otherwise
 * to the tray. A full bowl leaves and the next bowl in the queue takes its
 * place, pulling any matching fish out of the tray. A full tray loses.
 */
(function (root) {
  'use strict';

  var PER_BOWL = 3;
  var FISH_TYPES = 10;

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

  /* ---------------- State ---------------- */

  // level: { bubbles: [[layer, layer...]...] (layer = array of types, first layer on top), queue: [type...], bowls, trayCap }
  function newState(level) {
    var s = {
      bubbles: level.bubbles.map(function (layers) { return layers.map(function (l) { return l.slice(); }); }),
      queue: level.queue,
      bowls: [],
      qi: 0,
      tray: [],
      trayCap: level.trayCap,
      collected: 0,
      total: level.queue.length * PER_BOWL,
      status: 'play'
    };
    for (var k = 0; k < level.bowls; k++) s.bowls.push(s.qi < s.queue.length ? { type: s.queue[s.qi++], n: 0 } : null);
    return s;
  }

  function cloneState(s) {
    return {
      bubbles: s.bubbles.map(function (layers) { return layers.map(function (l) { return l.slice(); }); }),
      queue: s.queue,
      bowls: s.bowls.map(function (b) { return b && { type: b.type, n: b.n }; }),
      qi: s.qi,
      tray: s.tray.slice(),
      trayCap: s.trayCap,
      collected: s.collected,
      total: s.total,
      status: s.status
    };
  }

  // Bowl a fish of this type would swim to (the fullest one that wants it), or -1.
  function bowlFor(s, type) {
    var best = -1;
    for (var k = 0; k < s.bowls.length; k++) {
      var b = s.bowls[k];
      if (b && b.type === type && (best < 0 || b.n > s.bowls[best].n)) best = k;
    }
    return best;
  }

  function canTap(s, b, i) {
    if (s.status !== 'play') return false;
    var layers = s.bubbles[b];
    return !!(layers && layers.length && layers[0][i] != null);
  }

  // Taps fish i of bubble b. Mutates s and returns the list of events, in order:
  //   {e:'bowl', type, bowl, from:{b,i}}   fish swims from the bubble into a bowl
  //   {e:'tray', type, slot, from:{b,i}}   fish swims from the bubble into the tray
  //   {e:'reveal', b} / {e:'pop', b}        top layer emptied: next layer shows / bubble pops
  //   {e:'done', bowl, next}                bowl filled and leaves; next = new bowl type or null
  //   {e:'fromTray', slot, bowl, type}      a tray fish (index in the tray at that moment) swims to a bowl
  function tap(s, b, i) {
    if (!canTap(s, b, i)) return null;
    var ev = [];
    var layer = s.bubbles[b][0];
    var type = layer[i];
    layer[i] = null;
    var k = bowlFor(s, type);
    if (k >= 0) {
      ev.push({ e: 'bowl', type: type, bowl: k, from: { b: b, i: i } });
      s.bowls[k].n++;
      s.collected++;
    } else {
      ev.push({ e: 'tray', type: type, slot: s.tray.length, from: { b: b, i: i } });
      s.tray.push(type);
    }
    if (layer.every(function (x) { return x == null; })) {
      s.bubbles[b].shift();
      ev.push({ e: s.bubbles[b].length ? 'reveal' : 'pop', b: b });
    }
    if (k >= 0) settle(s, k, ev);
    if (s.collected === s.total) s.status = 'won';
    else if (s.tray.length >= s.trayCap) s.status = 'lost';
    return ev;
  }

  // Bowl k just got a fish: if full, it leaves and the next bowl pulls matching fish from the tray.
  function settle(s, k, ev) {
    while (s.bowls[k] && s.bowls[k].n >= PER_BOWL) {
      var next = s.qi < s.queue.length ? s.queue[s.qi++] : null;
      s.bowls[k] = next == null ? null : { type: next, n: 0 };
      ev.push({ e: 'done', bowl: k, next: next });
      if (next == null) return;
      for (var t = 0; t < s.tray.length && s.bowls[k].n < PER_BOWL;) {
        if (s.tray[t] === next) {
          s.tray.splice(t, 1);
          s.bowls[k].n++;
          s.collected++;
          ev.push({ e: 'fromTray', slot: t, bowl: k, type: next });
        } else t++;
      }
    }
  }

  function visibleFish(s) {
    var out = [];
    for (var b = 0; b < s.bubbles.length; b++) {
      var l = s.bubbles[b][0];
      if (!l) continue;
      for (var i = 0; i < l.length; i++) if (l[i] != null) out.push({ b: b, i: i, type: l[i] });
    }
    return out;
  }

  /* ---------------- Solver ---------------- */

  function stateKey(s) {
    var parts = [];
    for (var b = 0; b < s.bubbles.length; b++) {
      var layers = s.bubbles[b];
      var m = layers.length + ':';
      if (layers.length) for (var i = 0; i < layers[0].length; i++) m += layers[0][i] == null ? '0' : '1';
      parts.push(m);
    }
    return parts.join('|') + '/' + s.qi + '/' + s.bowls.map(function (w) { return w ? w.type + '.' + w.n : '-'; }).join(',') +
      '/' + s.tray.slice().sort().join(',');
  }

  // Taking a fish that a bowl wants never hurts (the tray is untouched), so the solver always does that first.
  function greedy(s, moves) {
    for (;;) {
      if (s.status !== 'play') return;
      var vis = visibleFish(s), found = null;
      for (var v = 0; v < vis.length; v++) if (bowlFor(s, vis[v].type) >= 0) { found = vis[v]; break; }
      if (!found) return;
      tap(s, found.b, found.i);
      moves.push([found.b, found.i]);
    }
  }

  // Finds a full winning sequence of taps from state s. Returns [[b,i]...] or null.
  function solve(start, maxNodes) {
    maxNodes = maxNodes || 60000;
    var seen = Object.create(null), nodes = 0;
    function dfs(s, moves) {
      greedy(s, moves);
      if (s.status === 'won') return moves;
      if (s.status === 'lost') return null;
      if (++nodes > maxNodes) return null;
      var key = stateKey(s);
      if (seen[key]) return null;
      seen[key] = 1;
      if (s.tray.length + 1 >= s.trayCap) return null;   // any tray move would fill it
      // Candidate tray moves: one per (bubble, type) pair.
      var soon = {};
      for (var q = s.qi; q < s.queue.length; q++) if (soon[s.queue[q]] == null) soon[s.queue[q]] = q - s.qi;
      var inTray = {};
      s.tray.forEach(function (t) { inTray[t] = (inTray[t] || 0) + 1; });
      var cands = [];
      for (var b = 0; b < s.bubbles.length; b++) {
        var l = s.bubbles[b][0];
        if (!l) continue;
        var left = 0, seenT = {};
        for (var i = 0; i < l.length; i++) if (l[i] != null) left++;
        for (i = 0; i < l.length; i++) {
          var t = l[i];
          if (t == null || seenT[t]) continue;
          seenT[t] = 1;
          var score = (inTray[t] || 0) * 4 - (soon[t] == null ? 99 : soon[t]) + (left === 1 ? 2.5 : 0) + (s.bubbles[b].length > 1 && left === 1 ? 1 : 0);
          cands.push({ b: b, i: i, score: score });
        }
      }
      cands.sort(function (x, y) { return y.score - x.score; });
      for (var c = 0; c < cands.length; c++) {
        var s2 = cloneState(s);
        tap(s2, cands[c].b, cands[c].i);
        var r = dfs(s2, moves.concat([[cands[c].b, cands[c].i]]));
        if (r) return r;
        if (nodes > maxNodes) return null;
      }
      return null;
    }
    return dfs(cloneState(start), []);
  }

  // Replays a move list on a fresh level state. Returns {won, reason, peakTray}.
  function playThrough(level, moves) {
    var s = newState(level), peak = 0;
    for (var m = 0; m < moves.length; m++) {
      if (!tap(s, moves[m][0], moves[m][1])) return { won: false, reason: 'bad tap at move ' + m };
      peak = Math.max(peak, s.tray.length);
      if (s.status === 'lost') return { won: false, reason: 'tray filled at move ' + m };
    }
    return { won: s.status === 'won', reason: s.status === 'won' ? '' : 'not finished', peakTray: peak };
  }

  /* ---------------- Levels ---------------- */

  function levelParams(n) {
    var d = Math.min(n, 30);
    return {
      types: Math.min(3 + Math.floor((d + 1) / 3), FISH_TYPES),
      bowls: n < 3 ? 2 : n < 7 ? 3 : 4,
      sets: Math.min(5 + Math.round(d * 1.15), 36),        // bowls to fill = fish / 3
      depth: n < 3 ? 1 : Math.min(1.25 + d * 0.03, 2),    // average layers per bubble
      maxStack: n < 10 ? 3 : 4,                            // most layers in one bubble
      maxPer: n < 4 ? 3 : 4,                               // most fish in one layer
      trayCap: 5,
      noise: n < 4 ? 0.6 : Math.min(0.8 + d * 0.06, 2.2)   // how loosely the bowl order follows fish depth
    };
  }

  function generateLevel(n) {
    var p = levelParams(n);
    var rng = mulberry32(n * 7919 + 1234567);
    for (var attempt = 0; attempt < 400; attempt++) {
      var types = shuffle(rng, Array.from({ length: FISH_TYPES }, function (_, i) { return i; })).slice(0, p.types);
      // Sets per type: everyone gets one, the rest spread at random.
      var setsOf = types.map(function () { return 1; });
      for (var x = types.length; x < p.sets; x++) setsOf[randInt(rng, types.length)]++;
      var fish = [];
      types.forEach(function (t, ti) { for (var k = 0; k < setsOf[ti] * PER_BOWL; k++) fish.push(t); });
      shuffle(rng, fish);
      // Cut into layers of 1..maxPer fish (mostly 2-3).
      var layers = [], pos = 0;
      while (pos < fish.length) {
        var r = rng(), size = r < 0.15 ? 1 : r < 0.55 ? 2 : r < 0.85 ? 3 : 4;
        size = Math.min(size, p.maxPer, fish.length - pos);
        layers.push(fish.slice(pos, pos + size));
        pos += size;
      }
      var nb = Math.max(3, Math.ceil(layers.length / p.depth), Math.ceil(layers.length / p.maxStack));
      if (nb > layers.length) nb = layers.length;
      var bubbles = [];
      for (var b = 0; b < nb; b++) bubbles.push([layers[b]]);
      for (var l = nb; l < layers.length; l++) {
        var pick = randInt(rng, nb);
        while (bubbles[pick].length >= p.maxStack) pick = (pick + 1) % nb;
        bubbles[pick].push(layers[l]);
      }
      // Bowl order: shallow fish are wanted first, loosely.
      var depthOf = {};
      bubbles.forEach(function (bl) {
        bl.forEach(function (layer, li) {
          layer.forEach(function (t) { (depthOf[t] = depthOf[t] || []).push(li + rng() * 0.5); });
        });
      });
      var entries = [];
      types.forEach(function (t) {
        var ds = depthOf[t].sort(function (a, c) { return a - c; });
        for (var k = 0; k < ds.length; k += PER_BOWL) {
          entries.push({ t: t, score: (ds[k] + ds[k + 1] + ds[k + 2]) / 3 + rng() * p.noise });
        }
      });
      entries.sort(function (a, c) { return a.score - c.score; });
      var level = {
        n: n,
        bubbles: bubbles,
        queue: entries.map(function (e) { return e.t; }),
        bowls: p.bowls,
        trayCap: p.trayCap,
        types: types.slice().sort(function (a, c) { return a - c; })
      };
      var sol = solve(newState(level), 40000);
      if (!sol) continue;
      var check = playThrough(level, sol);
      if (!check.won) continue;
      // Early levels can be easy; later ones should need the tray at least a little.
      if (n >= 6 && check.peakTray < 2 && attempt < 200) continue;
      level.solution = sol;
      level.peakTray = check.peakTray;
      return level;
    }
    throw new Error('could not build level ' + n);
  }

  var api = {
    PER_BOWL: PER_BOWL,
    FISH_TYPES: FISH_TYPES,
    newState: newState,
    cloneState: cloneState,
    tap: tap,
    canTap: canTap,
    bowlFor: bowlFor,
    visibleFish: visibleFish,
    solve: solve,
    playThrough: playThrough,
    levelParams: levelParams,
    generateLevel: generateLevel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BR = api;
})(this);
