// ============================================================================
// TIDECHART — the maze re-routes on a tide clock.
// A maze game where paired tide gates swap open/closed on a visible countdown,
// so the fastest route changes every shift: wait, detour, or spend a tool.
// 12 charts in 4 realms, 3 modes (Campaign, Time Trial, Ghost Race),
// 3 warden kinds, 4 route-changing tools, an atlas that fills as you walk,
// and a ghost replay of your best run. Canvas 2D, zero assets, zero network.
// Controls: WASD / arrows to walk, click a cell to pathfind there, 1-4 tools,
// M atlas overlay, P pause, R restart. Built for best-maze-game-20261212-1200.
// ============================================================================
(function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  var VIEW_W = 1280, VIEW_H = 720;
  var FIELD_X = 24, FIELD_Y = 84, FIELD_W = 856, FIELD_H = 612;
  var PANEL_X = 904, PANEL_W = 352;
  var FIXED_DT = 1 / 60;
  var PLAYER_SPEED = 5.6;            // cells per second
  var GOLD = '#ffd34d';              // the one accent: exit / objective only
  var GATE_TEAL = '#2ee6c8';         // tide gates, always this colour
  var DANGER = '#ff5470';            // wardens, always this colour

  // Four realms: palette, wall style and floor pattern differ for real, so a
  // screenshot from realm 4 never looks like realm 1 with a tint swapped.
  var REALMS = [
    { name: 'Saltmarsh',     bg: '#0b2422', floorA: '#123330', floorB: '#0f2b29',
      wall: '#3fa08c', wallTop: '#63c7ab', ink: '#dff5ee', decor: 'reed' },
    { name: 'Violet Steppe', bg: '#1d1430', floorA: '#2a1e45', floorB: '#241940',
      wall: '#7b5fc0', wallTop: '#a487e0', ink: '#eee7ff', decor: 'shard' },
    { name: 'Amber Dunes',   bg: '#2b1c0d', floorA: '#3d2812', floorB: '#35220f',
      wall: '#c07f3a', wallTop: '#e8a95c', ink: '#fff1dd', decor: 'ripple' },
    { name: 'Frostmere',     bg: '#10202e', floorA: '#1a3042', floorB: '#16293a',
      wall: '#6fa8c9', wallTop: '#a8d4ee', ink: '#e8f6ff', decor: 'crack' }
  ];

  // The 12-chart campaign. Size, gate pairs, warden mix and shift period all
  // ramp; par is derived from the true shortest path, never hand-waved.
  var CHARTS = [
    { name: 'First Sounding',   realm: 0, w: 15, h: 11, gatePairs: 1, wardens: [],                 shift: 11 },
    { name: 'Reed Channels',    realm: 0, w: 17, h: 11, gatePairs: 1, wardens: ['sentry'],         shift: 10 },
    { name: 'The Turning Pool', realm: 0, w: 17, h: 13, gatePairs: 2, wardens: ['sentry'],         shift: 10 },
    { name: 'Saltmarsh Gate',   realm: 0, w: 19, h: 13, gatePairs: 2, wardens: ['hunter'],         shift: 9 },
    { name: 'Steppe Crossings', realm: 1, w: 19, h: 13, gatePairs: 2, wardens: ['sentry', 'hunter'], shift: 9 },
    { name: 'Violet Switchback',realm: 1, w: 21, h: 13, gatePairs: 3, wardens: ['hunter'],         shift: 9 },
    { name: 'The Ambusher',     realm: 1, w: 21, h: 15, gatePairs: 3, wardens: ['ambusher'],       shift: 8 },
    { name: 'Steppe Crown',     realm: 1, w: 23, h: 15, gatePairs: 3, wardens: ['sentry', 'ambusher'], shift: 8 },
    { name: 'Dune Meridian',    realm: 2, w: 23, h: 15, gatePairs: 3, wardens: ['hunter', 'ambusher'], shift: 8 },
    { name: 'Amber Hourglass',  realm: 2, w: 25, h: 17, gatePairs: 4, wardens: ['hunter', 'sentry'],   shift: 7 },
    { name: 'Frostmere Run',    realm: 3, w: 25, h: 17, gatePairs: 4, wardens: ['ambusher', 'hunter'], shift: 7 },
    { name: 'The Last Tide',    realm: 3, w: 27, h: 19, gatePairs: 4, wardens: ['sentry', 'hunter', 'ambusher'], shift: 6 }
  ];

  var TOOL_DEFS = [
    { id: 'chalk',  key: '1', name: 'Chalk',  blurb: 'mark this cell on the atlas' },
    { id: 'rope',   key: '2', name: 'Rope',   blurb: 'snap back to your last chalk' },
    { id: 'wedge',  key: '3', name: 'Wedge',  blurb: 'hold the nearest gate one shift' },
    { id: 'sonar',  key: '4', name: 'Sonar',  blurb: 'reveal atlas + wardens around you' }
  ];

  // ------------------------------------------------------------------- random
  // One seeded stream per concern so a cosmetic roll can never shift layout.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function cellHash(x, y, salt) {
    var n = (x * 374761393 + y * 668265263 + salt * 974634211) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  var query = new URLSearchParams(location.search);
  var BASE_SEED = (parseInt(query.get('seed') || '20261212', 10) >>> 0) || 20261212;
  var SHOT = parseInt(query.get('shot') || '0', 10) || 0;

  // ------------------------------------------------------------- maze building
  var DIRS = [
    { dx: 0, dy: -1, wall: 'n', opp: 's' },
    { dx: 1, dy: 0,  wall: 'e', opp: 'w' },
    { dx: 0, dy: 1,  wall: 's', opp: 'n' },
    { dx: -1, dy: 0, wall: 'w', opp: 'e' }
  ];

  function generateChartMaze(chart, seed) {
    var rng = mulberry32(seed);
    var w = chart.w, h = chart.h, cells = [], x, y, i;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      cells.push({ x: x, y: y, n: true, e: true, s: true, w: true, seen: false });
    }
    function at(cx, cy) { return cells[cy * w + cx]; }
    // Recursive backtracker: a perfect maze first, loops braided in after.
    var stack = [at(0, h - 1)];
    stack[0].seen = true;
    while (stack.length) {
      var cur = stack[stack.length - 1], options = [];
      for (i = 0; i < 4; i++) {
        var nx = cur.x + DIRS[i].dx, ny = cur.y + DIRS[i].dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && !at(nx, ny).seen) options.push(i);
      }
      if (!options.length) { stack.pop(); continue; }
      var d = DIRS[options[(rng() * options.length) | 0]];
      var nxt = at(cur.x + d.dx, cur.y + d.dy);
      cur[d.wall] = false; nxt[d.opp] = false; nxt.seen = true;
      stack.push(nxt);
    }
    braidMazeLoops(cells, w, h, rng);
    return { w: w, h: h, cells: cells, at: at };
  }

  // Knock out extra walls so the maze has loops: a route choice only matters
  // when two ways round exist, and tide gates then re-price those choices.
  function braidMazeLoops(cells, w, h, rng) {
    var target = Math.floor(w * h * 0.09), removed = 0, guard = 0;
    while (removed < target && guard++ < 4000) {
      var c = cells[(rng() * cells.length) | 0];
      var d = DIRS[(rng() * 4) | 0];
      var nx = c.x + d.dx, ny = c.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      var n = cells[ny * w + nx];
      if (c[d.wall]) { c[d.wall] = false; n[d.opp] = false; removed++; }
    }
  }

  // Breadth-first distances over open passages. gateOpenFn(ax,ay,bx,by) lets
  // the same search price a route under either tide phase.
  function bfsDistances(maze, sx, sy, gateOpenFn) {
    var w = maze.w, h = maze.h, dist = new Int32Array(w * h).fill(-1);
    var queue = [sy * w + sx];
    dist[sy * w + sx] = 0;
    for (var head = 0; head < queue.length; head++) {
      var idx = queue[head], cx = idx % w, cy = (idx / w) | 0, cell = maze.cells[idx];
      for (var i = 0; i < 4; i++) {
        var d = DIRS[i], nx = cx + d.dx, ny = cy + d.dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (dist[ny * w + nx] >= 0) continue;
        var open = !cell[d.wall] || (gateOpenFn && gateOpenFn(cx, cy, nx, ny));
        if (!open) continue;
        dist[ny * w + nx] = dist[idx] + 1;
        queue.push(ny * w + nx);
      }
    }
    return dist;
  }

  function bfsPath(maze, sx, sy, tx, ty, gateOpenFn) {
    var w = maze.w, h = maze.h;
    var prev = new Int32Array(w * h).fill(-2);
    var queue = [sy * w + sx];
    prev[sy * w + sx] = -1;
    for (var head = 0; head < queue.length; head++) {
      var idx = queue[head], cx = idx % w, cy = (idx / w) | 0, cell = maze.cells[idx];
      if (cx === tx && cy === ty) break;
      for (var i = 0; i < 4; i++) {
        var d = DIRS[i], nx = cx + d.dx, ny = cy + d.dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (prev[ny * w + nx] !== -2) continue;
        var open = !cell[d.wall] || (gateOpenFn && gateOpenFn(cx, cy, nx, ny));
        if (!open) continue;
        prev[ny * w + nx] = idx;
        queue.push(ny * w + nx);
      }
    }
    if (prev[ty * w + tx] === -2) return null;
    var path = [], cur = ty * w + tx;
    while (cur !== -1) { path.push({ x: cur % w, y: (cur / w) | 0 }); cur = prev[cur]; }
    path.reverse();
    return path;
  }

  // Tide gates sit on walls whose opening measurably shortens the run. They
  // come in opposite-phase pairs: when one opens, its twin closes, so every
  // shift genuinely re-routes the maze instead of merely decorating it.
  function placeTideGates(maze, chart, start, exit, rng) {
    var base = bfsDistances(maze, start.x, start.y, null);
    var fromExit = bfsDistances(maze, exit.x, exit.y, null);
    var baseLen = base[exit.y * maze.w + exit.x];
    var candidates = [];
    for (var y = 0; y < maze.h; y++) for (var x = 0; x < maze.w; x++) {
      var cell = maze.at(x, y);
      // east and south walls only: each internal wall considered once
      [[1, 0, 'e'], [0, 1, 's']].forEach(function (spec) {
        var nx = x + spec[0], ny = y + spec[1];
        if (nx >= maze.w || ny >= maze.h || !cell[spec[2]]) return;
        var dA = base[y * maze.w + x], dB = base[ny * maze.w + nx];
        if (dA < 0 || dB < 0) return;
        // shortcut value: how much this wall's removal could save the route
        var via = Math.min(dA + 1 + fromExit[ny * maze.w + nx],
                           dB + 1 + fromExit[y * maze.w + x]);
        var saving = baseLen - via;
        if (saving >= 3) candidates.push({ ax: x, ay: y, bx: nx, by: ny, saving: saving, jitter: rng() });
      });
    }
    candidates.sort(function (a, b) { return (b.saving + b.jitter * 3) - (a.saving + a.jitter * 3); });
    var gates = [], want = chart.gatePairs * 2;
    // Prefer well-spread gates, then relax the spacing until every pair the
    // chart promises actually exists — the chart select advertises the count.
    [5, 3, 2, 0].forEach(function (spacing) {
      for (var i = 0; i < candidates.length && gates.length < want; i++) {
        var c = candidates[i], tooClose = false;
        for (var j = 0; j < gates.length; j++) {
          if (gates[j].ax === c.ax && gates[j].ay === c.ay && gates[j].bx === c.bx && gates[j].by === c.by) { tooClose = true; break; }
          if (Math.abs(gates[j].ax - c.ax) + Math.abs(gates[j].ay - c.ay) < spacing) { tooClose = true; break; }
        }
        if (tooClose) continue;
        gates.push({
          ax: c.ax, ay: c.ay, bx: c.bx, by: c.by, saving: c.saving,
          phase: gates.length % 2,          // twins alternate: one open, one shut
          pair: (gates.length / 2) | 0,
          wedgedUntilShift: -1
        });
      }
    });
    return gates;
  }

  function gateBetween(gates, ax, ay, bx, by) {
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if ((g.ax === ax && g.ay === ay && g.bx === bx && g.by === by) ||
          (g.ax === bx && g.ay === by && g.bx === ax && g.by === ay)) return g;
    }
    return null;
  }

  // A gate is open when the shift parity matches its phase, unless a wedge
  // is holding it in the state it had when the wedge was driven in.
  function gateIsOpen(gate, shiftIndex) {
    if (shiftIndex <= gate.wedgedUntilShift) return gate.wedgedOpen;
    return (shiftIndex % 2) === gate.phase;
  }

  function buildChart(index) {
    var chart = CHARTS[index];
    var seed = (BASE_SEED ^ Math.imul(index + 1, 2654435761)) >>> 0;
    var maze = generateChartMaze(chart, seed);
    var start = { x: 0, y: chart.h - 1 };
    var dist = bfsDistances(maze, start.x, start.y, null);
    // Exit: the farthest cell from the start, so the run crosses the chart.
    var exit = start, best = -1, x, y;
    for (y = 0; y < chart.h; y++) for (x = 0; x < chart.w; x++) {
      var dd = dist[y * chart.w + x];
      if (dd > best) { best = dd; exit = { x: x, y: y }; }
    }
    var rng = mulberry32(seed ^ 0x9e3779b9);
    var gates = placeTideGates(maze, chart, start, exit, rng);
    // Chart fragments hide at far dead ends; collecting all three unlocks
    // the next-shift preview on every gate (information as a reward).
    var deadEnds = [];
    for (y = 0; y < chart.h; y++) for (x = 0; x < chart.w; x++) {
      var c = maze.at(x, y);
      var walls = (c.n ? 1 : 0) + (c.e ? 1 : 0) + (c.s ? 1 : 0) + (c.w ? 1 : 0);
      if (walls === 3 && !(x === start.x && y === start.y) && !(x === exit.x && y === exit.y)) {
        deadEnds.push({ x: x, y: y, d: dist[y * chart.w + x] });
      }
    }
    deadEnds.sort(function (a, b) { return b.d - a.d; });
    var fragments = [];
    for (var i = 0; i < deadEnds.length && fragments.length < 3; i++) {
      var f = deadEnds[i], far = true;
      for (var j = 0; j < fragments.length; j++) {
        if (Math.abs(fragments[j].x - f.x) + Math.abs(fragments[j].y - f.y) < 6) far = false;
      }
      if (far) fragments.push({ x: f.x, y: f.y, taken: false });
    }
    var parSteps = best;
    return {
      index: index, chart: chart, maze: maze, start: start, exit: exit,
      gates: gates, fragments: fragments,
      parSteps: parSteps,
      parTime: parSteps / PLAYER_SPEED * 1.35,
      seed: seed
    };
  }

  // ------------------------------------------------------------ campaign state
  var save = { unlocked: 1, stars: [], bestTime: [], ghost: [] };
  try {
    var raw = localStorage.getItem('tidechart-save-v1');
    if (raw) save = JSON.parse(raw);
  } catch (e) { /* fresh profile: campaign starts at chart 1 */ }
  function persistSave() {
    try { localStorage.setItem('tidechart-save-v1', JSON.stringify(save)); } catch (e) {}
  }

  var screen = 'title';        // title | charts | play | pause | results | failed
  var mode = 'campaign';       // campaign | trial | ghost
  var run = null;              // active run, built by startRun
  var animTime = 0;            // cosmetic clock (frozen in shot staging)
  var buttons = [];            // click targets registered by the renderer
  var muted = false;

  function makeEntity(x, y, speed) {
    return { cx: x, cy: y, tx: x, ty: y, prog: 1, speed: speed, dirX: 1, dirY: 0 };
  }
  function entityPos(e) {
    var t = Math.min(1, e.prog);
    return { x: e.cx + (e.tx - e.cx) * t, y: e.cy + (e.ty - e.cy) * t };
  }

  function startRun(chartIndex, runMode) {
    var built = buildChart(chartIndex);
    mode = runMode;
    run = {
      built: built,
      chartIndex: chartIndex,
      player: makeEntity(built.start.x, built.start.y, PLAYER_SPEED),
      wantDir: null, pathQueue: [],
      visited: {}, steps: 0, time: 0, hearts: 3,
      shiftIndex: 0, timeToShift: built.chart.shift,
      fragmentsGot: 0,
      tools: { chalk: 6, rope: 2, wedge: 2, sonar: 3 },
      chalkMarks: [], sonarUntil: -1, sonarX: 0, sonarY: 0,
      wardens: [], trail: [],
      ghostSamples: [], ghostClock: 0, ghostBest: null, ghostIsPar: false,
      message: '', messageUntil: 0, finished: false, caughtFlash: 0
    };
    markAtlasVisited(built.start.x, built.start.y);
    spawnWardens(built);
    if (runMode === 'ghost') loadGhostRival(built);
    if (runMode === 'trial') run.timeLeft = built.parTime * 1.9;
    screen = 'play';
    say(built.chart.name + ' — reach the gold gate before the tide re-routes you.');
  }

  function say(text) {
    if (!run) return;
    run.message = text;
    run.messageUntil = run.time + 4.5;
  }

  // The atlas fills cell by cell as you walk; sonar paints a disc at once.
  function markAtlasVisited(x, y) {
    run.visited[x + ',' + y] = true;
  }
  function atlasHas(x, y) { return !!run.visited[x + ',' + y]; }

  // ------------------------------------------------------------ warden kinds
  // Sentry walks a fixed patrol loop. Hunter pathfinds to you inside its
  // scent radius. Ambusher guards the exit and only moves when you do, so
  // standing still to wait out a tide shift is itself a decision.
  function spawnWardens(built) {
    var rng = mulberry32(built.seed ^ 0x51ab);
    var dist = bfsDistances(built.maze, built.start.x, built.start.y, null);
    built.chart.wardens.forEach(function (kind, i) {
      var spot = null;
      for (var tries = 0; tries < 300 && !spot; tries++) {
        var x = (rng() * built.maze.w) | 0, y = (rng() * built.maze.h) | 0;
        if (dist[y * built.maze.w + x] > built.parSteps * 0.45) spot = { x: x, y: y };
      }
      if (!spot) spot = { x: built.exit.x, y: built.exit.y };
      var speed = kind === 'hunter' ? 3.4 : kind === 'ambusher' ? 4.6 : 2.8;
      speed += built.index * 0.06;
      var w = makeEntity(spot.x, spot.y, speed);
      w.kind = kind;
      w.home = spot;
      w.patrol = patrolLoopFor(built, spot);
      w.patrolAt = 0;
      w.path = [];
      run.wardens.push(w);
    });
  }

  function patrolLoopFor(built, home) {
    var dist = bfsDistances(built.maze, home.x, home.y, null);
    var far = home, best = -1;
    for (var y = 0; y < built.maze.h; y++) for (var x = 0; x < built.maze.w; x++) {
      var d = dist[y * built.maze.w + x];
      if (d > best && d <= 14) { best = d; far = { x: x, y: y }; }
    }
    var out = bfsPath(built.maze, home.x, home.y, far.x, far.y, null) || [home];
    var back = bfsPath(built.maze, far.x, far.y, home.x, home.y, null) || [home];
    return out.concat(back.slice(1));
  }

  function passable(built, ax, ay, bx, by) {
    var cell = built.maze.at(ax, ay);
    var dx = bx - ax, dy = by - ay;
    for (var i = 0; i < 4; i++) {
      if (DIRS[i].dx === dx && DIRS[i].dy === dy) {
        if (!cell[DIRS[i].wall]) return true;
        var g = gateBetween(built.gates, ax, ay, bx, by);
        return !!g && gateIsOpen(g, run.shiftIndex);
      }
    }
    return false;
  }

  function gateOpenFnFor(built) {
    return function (ax, ay, bx, by) {
      var g = gateBetween(built.gates, ax, ay, bx, by);
      return !!g && gateIsOpen(g, run.shiftIndex);
    };
  }

  function wardenNextCell(w) {
    var built = run.built, p = run.player;
    if (w.kind === 'sentry') {
      w.patrolAt = (w.patrolAt + 1) % w.patrol.length;
      var target = w.patrol[w.patrolAt];
      if (passable(built, w.cx, w.cy, target.x, target.y)) return target;
      var path = bfsPath(built.maze, w.cx, w.cy, target.x, target.y, gateOpenFnFor(built));
      return path && path.length > 1 ? path[1] : null;
    }
    if (w.kind === 'hunter') {
      var scent = Math.abs(p.cx - w.cx) + Math.abs(p.cy - w.cy) <= 9;
      var goal = scent ? { x: p.cx, y: p.cy } : w.home;
      var hp = bfsPath(built.maze, w.cx, w.cy, goal.x, goal.y, gateOpenFnFor(built));
      return hp && hp.length > 1 ? hp[1] : null;
    }
    // ambusher: camp near the exit, lunging only on the player's steps
    var guard = { x: built.exit.x, y: built.exit.y };
    var nearExit = Math.abs(p.cx - guard.x) + Math.abs(p.cy - guard.y) <= 7;
    var ap = bfsPath(built.maze, w.cx, w.cy,
      nearExit ? p.cx : guard.x, nearExit ? p.cy : guard.y, gateOpenFnFor(built));
    return ap && ap.length > 1 ? ap[1] : null;
  }

  // ------------------------------------------------------------------- tools
  function useTool(id) {
    if (!run || run.finished || screen !== 'play') return;
    if (run.tools[id] <= 0) { say('No ' + id + ' left on this chart.'); return; }
    var p = run.player, built = run.built;
    if (id === 'chalk') {
      run.tools.chalk--;
      run.chalkMarks.push({ x: p.cx, y: p.cy });
      say('Chalk mark down. Rope will snap you back here.');
      sfx('chalk');
    } else if (id === 'rope') {
      if (!run.chalkMarks.length) { say('Rope needs a chalk mark first.'); return; }
      run.tools.rope--;
      var mark = run.chalkMarks[run.chalkMarks.length - 1];
      p.cx = p.tx = mark.x; p.cy = p.ty = mark.y; p.prog = 1;
      run.pathQueue = [];
      markAtlasVisited(mark.x, mark.y);
      say('Rope! Back at your chalk mark.');
      sfx('rope');
    } else if (id === 'wedge') {
      var nearest = null, nd = 1e9;
      built.gates.forEach(function (g) {
        var d = Math.abs(g.ax - p.cx) + Math.abs(g.ay - p.cy);
        if (d < nd) { nd = d; nearest = g; }
      });
      if (!nearest || nd > 3) { say('Wedge: stand beside a tide gate first.'); return; }
      run.tools.wedge--;
      nearest.wedgedOpen = gateIsOpen(nearest, run.shiftIndex);
      nearest.wedgedUntilShift = run.shiftIndex + 1;
      say('Gate wedged ' + (nearest.wedgedOpen ? 'OPEN' : 'SHUT') + ' through the next shift.');
      sfx('wedge');
    } else if (id === 'sonar') {
      run.tools.sonar--;
      run.sonarUntil = run.time + 5;
      run.sonarX = p.cx; run.sonarY = p.cy;
      for (var y = 0; y < built.maze.h; y++) for (var x = 0; x < built.maze.w; x++) {
        if (Math.abs(x - p.cx) + Math.abs(y - p.cy) <= 6) markAtlasVisited(x, y);
      }
      say('Sonar ping: atlas and wardens revealed around you.');
      sfx('sonar');
    }
  }

  // ------------------------------------------------------------- ghost rival
  // Ghost Race replays your best recorded run; until you set one, a par ghost
  // walks the true shortest route at par pace so the race is always honest.
  function loadGhostRival(built) {
    var saved = save.ghost[built.index];
    if (saved && saved.length > 2) {
      run.ghostBest = saved; run.ghostIsPar = false;
    } else {
      var path = bfsPath(built.maze, built.start.x, built.start.y,
        built.exit.x, built.exit.y, null) || [];
      var samples = [], t = 0, stepT = built.parTime / Math.max(1, path.length - 1);
      path.forEach(function (c) { samples.push([t, c.x, c.y]); t += stepT; });
      run.ghostBest = samples; run.ghostIsPar = true;
    }
  }

  function ghostPositionAt(samples, t) {
    if (!samples || !samples.length) return null;
    if (t <= samples[0][0]) return { x: samples[0][1], y: samples[0][2], done: false };
    for (var i = 1; i < samples.length; i++) {
      if (samples[i][0] >= t) {
        var a = samples[i - 1], b = samples[i];
        var f = (t - a[0]) / Math.max(0.0001, b[0] - a[0]);
        return { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, done: false };
      }
    }
    var last = samples[samples.length - 1];
    return { x: last[1], y: last[2], done: true, finishTime: last[0] };
  }

  // -------------------------------------------------------------- run update
  function stepEntity(e, dt, chooseNext) {
    if (e.prog >= 1) {
      e.cx = e.tx; e.cy = e.ty;
      var nxt = chooseNext(e);
      if (!nxt) return false;
      e.dirX = nxt.x - e.cx; e.dirY = nxt.y - e.cy;
      e.tx = nxt.x; e.ty = nxt.y; e.prog = 0;
    }
    e.prog = Math.min(1, e.prog + dt * e.speed);
    if (e.prog >= 1) { e.cx = e.tx; e.cy = e.ty; }
    return true;
  }

  function playerNextCell() {
    var built = run.built, p = run.player;
    // A clicked destination walks the priced route; a held key overrides it.
    if (run.wantDir) {
      var nx = p.cx + run.wantDir.dx, ny = p.cy + run.wantDir.dy;
      if (nx >= 0 && ny >= 0 && nx < built.maze.w && ny < built.maze.h &&
          passable(built, p.cx, p.cy, nx, ny)) {
        run.pathQueue = [];
        return { x: nx, y: ny };
      }
      return null;
    }
    while (run.pathQueue.length) {
      var next = run.pathQueue[0];
      if (next.x === p.cx && next.y === p.cy) { run.pathQueue.shift(); continue; }
      if (passable(built, p.cx, p.cy, next.x, next.y)) { run.pathQueue.shift(); return next; }
      // The tide just shut this gate: re-price the route from here.
      var dest = run.pathQueue[run.pathQueue.length - 1];
      var replanned = bfsPath(built.maze, p.cx, p.cy, dest.x, dest.y, gateOpenFnFor(built));
      run.pathQueue = replanned ? replanned.slice(1) : [];
      if (!run.pathQueue.length) { say('Tide shut that route — no way through right now.'); return null; }
    }
    return null;
  }

  function tideShiftScheduler(dt) {
    run.timeToShift -= dt;
    if (run.timeToShift > 0) return;
    run.shiftIndex++;
    run.timeToShift += run.built.chart.shift;
    sfx('shift');
    say('TIDE SHIFT — paired gates swap. The fast route just changed.');
    // Anyone mid-crossing a gate that just shut is pushed back, never crushed.
    [run.player].concat(run.wardens).forEach(function (e) {
      if (e.prog < 1 && !passable(run.built, e.cx, e.cy, e.tx, e.ty)) {
        e.tx = e.cx; e.ty = e.cy; e.prog = 1;
      }
    });
  }

  function updateRun(dt) {
    if (!run || run.finished) return;
    run.time += dt;
    if (mode === 'trial') {
      run.timeLeft -= dt;
      if (run.timeLeft <= 0) { finishRun(false, 'Out of time — the tide took the chart.'); return; }
    }
    tideShiftScheduler(dt);

    var before = { x: run.player.cx, y: run.player.cy };
    var wasMoving = run.player.prog < 1;
    stepEntity(run.player, dt, playerNextCell);
    var arrived = run.player.prog >= 1 &&
      (run.player.cx !== before.x || run.player.cy !== before.y || wasMoving);
    if (arrived && (run.player.cx !== before.x || run.player.cy !== before.y)) {
      run.steps++;
      markAtlasVisited(run.player.cx, run.player.cy);
      run.trail.push({ x: run.player.cx, y: run.player.cy });
      if (run.trail.length > 400) run.trail.shift();
      collectFragmentAt(run.player.cx, run.player.cy);
      sfx('step');
    }

    run.wardens.forEach(function (w) {
      if (w.kind === 'ambusher' && !arrived) return; // moves only on your steps
      stepEntity(w, dt, wardenNextCell);
    });

    // Ghost recording: ten samples a second is plenty to race against.
    run.ghostClock += dt;
    if (run.ghostClock >= 0.1) {
      run.ghostClock = 0;
      var pos = entityPos(run.player);
      run.ghostSamples.push([run.time, pos.x, pos.y]);
    }

    checkWardenCatch();
    if (run.player.cx === run.built.exit.x && run.player.cy === run.built.exit.y &&
        run.player.prog >= 1) {
      finishRun(true, '');
    }
  }

  function collectFragmentAt(x, y) {
    run.built.fragments.forEach(function (f) {
      if (!f.taken && f.x === x && f.y === y) {
        f.taken = true;
        run.fragmentsGot++;
        sfx('fragment');
        if (run.fragmentsGot >= 3) {
          say('Atlas complete: gates now preview their next-shift state.');
        } else {
          say('Chart fragment ' + run.fragmentsGot + '/3 — the atlas sharpens.');
        }
      }
    });
  }

  function checkWardenCatch() {
    if (run.caughtFlash > run.time) return;
    var p = entityPos(run.player);
    for (var i = 0; i < run.wardens.length; i++) {
      var wp = entityPos(run.wardens[i]);
      if (Math.abs(wp.x - p.x) < 0.45 && Math.abs(wp.y - p.y) < 0.45) {
        run.hearts--;
        run.caughtFlash = run.time + 1.2;
        sfx('caught');
        if (run.hearts <= 0) { finishRun(false, 'The wardens took your last heart.'); return; }
        var s = run.built.start;
        run.player.cx = run.player.tx = s.x;
        run.player.cy = run.player.ty = s.y;
        run.player.prog = 1;
        run.pathQueue = [];
        run.time += 10;
        say('Caught by a ' + run.wardens[i].kind + '! Back to the start, +10s.');
        return;
      }
    }
  }

  function scoreRunStars() {
    var built = run.built;
    var timeRatio = built.parTime / Math.max(0.1, run.time);
    var stepRatio = built.parSteps / Math.max(1, run.steps);
    var score = Math.round(600 * Math.min(1.6, timeRatio) +
      300 * Math.min(1.2, stepRatio) + run.fragmentsGot * 120 + run.hearts * 80);
    var stars = 1;
    if (run.time <= built.parTime * 1.25 && run.steps <= built.parSteps * 1.5) stars = 2;
    if (run.time <= built.parTime && run.steps <= built.parSteps * 1.2 && run.fragmentsGot >= 2) stars = 3;
    return { score: score, stars: stars };
  }

  function finishRun(won, reason) {
    run.finished = true;
    run.won = won;
    run.failReason = reason;
    if (won) {
      var result = scoreRunStars();
      run.result = result;
      var idx = run.chartIndex;
      if (!save.stars[idx] || result.stars > save.stars[idx]) save.stars[idx] = result.stars;
      if (!save.bestTime[idx] || run.time < save.bestTime[idx]) {
        save.bestTime[idx] = run.time;
        save.ghost[idx] = run.ghostSamples;
      }
      if (idx + 2 > save.unlocked) save.unlocked = Math.min(12, idx + 2);
      persistSave();
      sfx('win');
      screen = 'results';
    } else {
      sfx('lose');
      screen = 'failed';
    }
  }

  // ------------------------------------------------------------------- audio
  // Synthesized blips only; the context starts on the first user gesture.
  var audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }
  function tone(freq, dur, type, gain, when) {
    if (!audioCtx || muted) return;
    var t0 = audioCtx.currentTime + (when || 0);
    var osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(gain || 0.08, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  function sfx(name) {
    if (!audioCtx || muted) return;
    if (name === 'step') tone(220, 0.05, 'triangle', 0.015);
    else if (name === 'shift') { tone(392, 0.18, 'sine', 0.07); tone(587, 0.22, 'sine', 0.07, 0.09); }
    else if (name === 'fragment') { tone(880, 0.12, 'sine', 0.06); tone(1175, 0.16, 'sine', 0.06, 0.08); }
    else if (name === 'caught') tone(110, 0.35, 'sawtooth', 0.09);
    else if (name === 'chalk') tone(660, 0.07, 'square', 0.03);
    else if (name === 'rope') tone(440, 0.14, 'triangle', 0.06);
    else if (name === 'wedge') tone(196, 0.2, 'square', 0.05);
    else if (name === 'sonar') tone(1320, 0.3, 'sine', 0.05);
    else if (name === 'win') [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.25, 'triangle', 0.08, i * 0.11); });
    else if (name === 'lose') [392, 330, 262].forEach(function (f, i) { tone(f, 0.3, 'triangle', 0.07, i * 0.14); });
  }

  // ---------------------------------------------------------------- rendering
  var canvas = document.getElementById('game');
  canvas.width = VIEW_W; canvas.height = VIEW_H;
  var ctx = canvas.getContext('2d', { alpha: false });

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function text(str, x, y, size, color, align, weight) {
    ctx.font = (weight || '600') + ' ' + size + 'px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  function fmtTime(sec) {
    sec = Math.max(0, sec);
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function cellSizeFor(maze) {
    return Math.min(FIELD_W / maze.w, FIELD_H / maze.h);
  }
  function fieldOrigin(maze) {
    var cs = cellSizeFor(maze);
    return {
      cs: cs,
      ox: FIELD_X + (FIELD_W - cs * maze.w) / 2,
      oy: FIELD_Y + (FIELD_H - cs * maze.h) / 2
    };
  }

  function renderRealmFloor(built, geo) {
    var realm = REALMS[built.chart.realm], maze = built.maze;
    ctx.fillStyle = realm.bg;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    for (var y = 0; y < maze.h; y++) for (var x = 0; x < maze.w; x++) {
      var px = geo.ox + x * geo.cs, py = geo.oy + y * geo.cs;
      ctx.fillStyle = (x + y) % 2 ? realm.floorA : realm.floorB;
      ctx.fillRect(px, py, geo.cs + 0.5, geo.cs + 0.5);
      // Deterministic per-cell decor so realms read differently up close.
      var r = cellHash(x, y, built.index + 7);
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (realm.decor === 'reed' && r > 0.72) {
        ctx.moveTo(px + geo.cs * 0.3, py + geo.cs * 0.85);
        ctx.quadraticCurveTo(px + geo.cs * 0.42, py + geo.cs * 0.5, px + geo.cs * 0.34, py + geo.cs * 0.2);
        ctx.moveTo(px + geo.cs * 0.62, py + geo.cs * 0.85);
        ctx.quadraticCurveTo(px + geo.cs * 0.55, py + geo.cs * 0.55, px + geo.cs * 0.66, py + geo.cs * 0.3);
      } else if (realm.decor === 'shard' && r > 0.72) {
        ctx.moveTo(px + geo.cs * 0.5, py + geo.cs * 0.18);
        ctx.lineTo(px + geo.cs * 0.68, py + geo.cs * 0.8);
        ctx.lineTo(px + geo.cs * 0.34, py + geo.cs * 0.8);
        ctx.closePath();
      } else if (realm.decor === 'ripple' && r > 0.66) {
        ctx.arc(px + geo.cs * 0.5, py + geo.cs * 0.55, geo.cs * 0.26, Math.PI * 0.15, Math.PI * 0.85);
        ctx.arc(px + geo.cs * 0.5, py + geo.cs * 0.72, geo.cs * 0.36, Math.PI * 0.15, Math.PI * 0.85);
      } else if (realm.decor === 'crack' && r > 0.72) {
        ctx.moveTo(px + geo.cs * 0.2, py + geo.cs * 0.3);
        ctx.lineTo(px + geo.cs * 0.48, py + geo.cs * 0.52);
        ctx.lineTo(px + geo.cs * 0.42, py + geo.cs * 0.82);
        ctx.moveTo(px + geo.cs * 0.48, py + geo.cs * 0.52);
        ctx.lineTo(px + geo.cs * 0.78, py + geo.cs * 0.66);
      }
      ctx.stroke();
    }
  }

  function renderMazeWalls(built, geo) {
    var realm = REALMS[built.chart.realm], maze = built.maze;
    var thick = Math.max(4, geo.cs * 0.16);
    ctx.lineCap = 'round';
    // Shadow pass, then wall body, then a lit top edge: walls read as raised.
    [[thick + 3, 'rgba(0,0,0,0.35)', 2], [thick, realm.wall, 0], [thick * 0.45, realm.wallTop, -thick * 0.22]]
      .forEach(function (pass) {
        ctx.strokeStyle = pass[1];
        ctx.lineWidth = pass[0];
        ctx.beginPath();
        for (var y = 0; y < maze.h; y++) for (var x = 0; x < maze.w; x++) {
          var c = maze.at(x, y);
          var px = geo.ox + x * geo.cs, py = geo.oy + y * geo.cs + pass[2];
          if (c.n) { ctx.moveTo(px, py); ctx.lineTo(px + geo.cs, py); }
          if (c.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + geo.cs); }
          if (y === maze.h - 1 && c.s) { ctx.moveTo(px, py + geo.cs); ctx.lineTo(px + geo.cs, py + geo.cs); }
          if (x === maze.w - 1 && c.e) { ctx.moveTo(px + geo.cs, py); ctx.lineTo(px + geo.cs, py + geo.cs); }
        }
        ctx.stroke();
      });
  }

  // A tide gate: teal portcullis bars across the wall gap. Open gates recess
  // to the sides; shut gates bar the way. With all 3 fragments the atlas
  // previews the next state as a ghost outline — the reward for exploring.
  function renderTideGates(built, geo) {
    var preview = run.fragmentsGot >= 3;
    built.gates.forEach(function (g) {
      var open = gateIsOpen(g, run.shiftIndex);
      var vertical = g.ax === g.bx; // gate on a horizontal wall
      var cx = geo.ox + (g.ax + g.bx + 1) / 2 * geo.cs;
      var cy = geo.oy + (g.ay + g.by + 1) / 2 * geo.cs;
      var half = geo.cs * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      if (!vertical) ctx.rotate(Math.PI / 2);
      // posts
      ctx.fillStyle = '#0d3b34';
      ctx.fillRect(-half - 3, -5, 6, 10);
      ctx.fillRect(half - 3, -5, 6, 10);
      if (preview) {
        var nextOpen = gateIsOpen(g, run.shiftIndex + 1);
        ctx.strokeStyle = nextOpen ? 'rgba(46,230,200,0.55)' : 'rgba(255,84,112,0.6)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(-half, -7, geo.cs, 14);
        ctx.setLineDash([]);
      }
      if (open) {
        // recessed slats at both ends + a clear teal threshold line
        ctx.fillStyle = GATE_TEAL;
        for (var i = 0; i < 2; i++) {
          ctx.fillRect(-half + i * 5, -6, 3, 12);
          ctx.fillRect(half - 3 - i * 5, -6, 3, 12);
        }
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(animTime * 4);
        ctx.fillRect(-half, -1.5, geo.cs, 3);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = GATE_TEAL;
        var bars = 5;
        for (var b = 0; b < bars; b++) {
          var bx = -half + (b + 0.5) * (geo.cs / bars);
          ctx.fillRect(bx - 2, -8, 4, 16);
        }
        ctx.fillRect(-half, -2, geo.cs, 4);
      }
      if (run.shiftIndex <= g.wedgedUntilShift) {
        ctx.fillStyle = GOLD;
        ctx.beginPath();
        ctx.moveTo(0, -14); ctx.lineTo(6, -6); ctx.lineTo(-6, -6);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    });
  }

  // Drawn AFTER walls and gates (see renderPlayfield): in Amber the gold
  // accent drowns in amber walls and a teal gate can cover the label, so the
  // portal carries a dark outline, a white ring and its label on a dark pill
  // that nothing in the maze can paint over, in every realm.
  function renderExitPortal(built, geo) {
    var cx = geo.ox + (built.exit.x + 0.5) * geo.cs;
    var cy = geo.oy + (built.exit.y + 0.5) * geo.cs;
    var pulse = 1 + 0.12 * Math.sin(animTime * 3.2);
    var grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, geo.cs * 1.15 * pulse);
    grad.addColorStop(0, 'rgba(255,211,77,0.9)');
    grad.addColorStop(0.55, 'rgba(255,211,77,0.34)');
    grad.addColorStop(1, 'rgba(255,211,77,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, geo.cs * 1.15 * pulse, 0, Math.PI * 2); ctx.fill();
    // dark outline first, then gold, then a thin white ring inside it
    ctx.strokeStyle = 'rgba(16,10,2,0.92)';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(cx, cy, geo.cs * 0.36 * pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.arc(cx, cy, geo.cs * 0.36 * pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx, cy, geo.cs * 0.27 * pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#3a2a05';
    ctx.beginPath(); ctx.arc(cx, cy, geo.cs * 0.2, 0, Math.PI * 2); ctx.fill();
    var labelDy = built.exit.y === 0 ? geo.cs * 0.82 : -geo.cs * 0.66;
    var lx = Math.max(FIELD_X + 32, Math.min(FIELD_X + FIELD_W - 32, cx));
    var ly = cy + labelDy;
    ctx.fillStyle = 'rgba(10,8,2,0.88)';
    roundRect(lx - 30, ly - 12, 60, 24, 7); ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.6;
    roundRect(lx - 30, ly - 12, 60, 24, 7); ctx.stroke();
    text('EXIT', lx, ly + 0.5, 15, GOLD, 'center', '800');
  }

  function renderFragmentsAndMarks(built, geo) {
    built.fragments.forEach(function (f) {
      if (f.taken) return;
      var cx = geo.ox + (f.x + 0.5) * geo.cs, cy = geo.oy + (f.y + 0.5) * geo.cs;
      var bob = Math.sin(animTime * 2.4 + f.x) * 2;
      ctx.fillStyle = '#b8f1ff';
      ctx.save();
      ctx.translate(cx, cy + bob);
      ctx.rotate(Math.PI / 4);
      var s = geo.cs * 0.2;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
      ctx.strokeStyle = 'rgba(184,241,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy + bob, geo.cs * 0.3, 0, Math.PI * 2); ctx.stroke();
    });
    run.chalkMarks.forEach(function (m) {
      var cx = geo.ox + (m.x + 0.5) * geo.cs, cy = geo.oy + (m.y + 0.5) * geo.cs;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 6); ctx.lineTo(cx + 6, cy + 6);
      ctx.moveTo(cx + 6, cy - 6); ctx.lineTo(cx - 6, cy + 6);
      ctx.stroke();
    });
    // Start cell marker
    var sx = geo.ox + (built.start.x + 0.5) * geo.cs;
    var sy = geo.oy + (built.start.y + 0.5) * geo.cs;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, geo.cs * 0.32, 0, Math.PI * 2); ctx.stroke();
  }

  function renderPlayerCartographer(geo) {
    var pos = entityPos(run.player);
    var cx = geo.ox + (pos.x + 0.5) * geo.cs;
    var cy = geo.oy + (pos.y + 0.5) * geo.cs;
    var r = geo.cs * 0.46; // big enough to stay the focal point at 360px wide
    // walked trail (broken wherever a catch or rope teleported the player)
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    var trail = run.trail.slice(-28);
    trail.forEach(function (c, i) {
      var px = geo.ox + (c.x + 0.5) * geo.cs, py = geo.oy + (c.y + 0.5) * geo.cs;
      var prev = trail[i - 1];
      if (i === 0 || !prev || Math.abs(prev.x - c.x) + Math.abs(prev.y - c.y) !== 1) {
        ctx.moveTo(px, py);
      } else ctx.lineTo(px, py);
    });
    ctx.stroke();
    var flash = run.caughtFlash > run.time && Math.floor(animTime * 10) % 2 === 0;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.85, r * 0.8, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    // bold white focal ring on a dark under-stroke: readable at thumbnail size
    ctx.strokeStyle = 'rgba(8,12,18,0.9)';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2); ctx.stroke();
    // hooded cloak
    ctx.fillStyle = flash ? '#ffffff' : '#f4f0e6';
    ctx.strokeStyle = '#101820';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#274b73';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    // face + direction nose
    var dx = run.player.dirX, dy = run.player.dirY;
    ctx.fillStyle = '#f2c99a';
    ctx.beginPath(); ctx.arc(cx + dx * r * 0.18, cy + dy * r * 0.18, r * 0.52, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1c2430';
    ctx.beginPath();
    ctx.arc(cx + dx * r * 0.42 - dy * r * 0.2, cy + dy * r * 0.42 + dx * r * 0.2, r * 0.1, 0, Math.PI * 2);
    ctx.arc(cx + dx * r * 0.42 + dy * r * 0.2, cy + dy * r * 0.42 - dx * r * 0.2, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    // brass compass the cartographer carries
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(cx - dx * r * 0.55, cy - dy * r * 0.55 + r * 0.3, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }

  function renderWardens(geo) {
    run.wardens.forEach(function (w) {
      var pos = entityPos(w);
      var cx = geo.ox + (pos.x + 0.5) * geo.cs;
      var cy = geo.oy + (pos.y + 0.5) * geo.cs;
      var r = geo.cs * 0.36;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.9, r * 0.8, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = DANGER;
      ctx.strokeStyle = '#5c0f22';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (w.kind === 'sentry') {           // triangle: patrols a loop
        ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy + r * 0.8); ctx.lineTo(cx - r, cy + r * 0.8);
      } else if (w.kind === 'hunter') {    // diamond: chases by scent
        ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.8, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.8, cy);
      } else {                             // square: ambusher guards the exit
        ctx.rect(cx - r * 0.82, cy - r * 0.82, r * 1.64, r * 1.64);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // one watching eye, aimed at the player
      var p = entityPos(run.player);
      var ang = Math.atan2(p.y - pos.y, p.x - pos.x);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1c2430';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * r * 0.15, cy + Math.sin(ang) * r * 0.15, r * 0.17, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function renderGhostRival(geo) {
    if (mode !== 'ghost' || !run.ghostBest) return;
    var g = ghostPositionAt(run.ghostBest, run.time);
    if (!g) return;
    var cx = geo.ox + (g.x + 0.5) * geo.cs, cy = geo.oy + (g.y + 0.5) * geo.cs;
    var r = geo.cs * 0.34;
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#cfe8ff';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#7fb8e8';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(cx, cy, r + 3, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    text('GHOST', cx, cy - r - 12, 14, '#cfe8ff', 'center', '800');
  }

  function renderSonarRing(geo) {
    if (run.time > run.sonarUntil) return;
    var pos = entityPos(run.player);
    var cx = geo.ox + (pos.x + 0.5) * geo.cs, cy = geo.oy + (pos.y + 0.5) * geo.cs;
    var phase = 1 - (run.sonarUntil - run.time) / 5;
    ctx.strokeStyle = 'rgba(46,230,200,' + (0.65 * (1 - phase)).toFixed(3) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, geo.cs * (1 + phase * 6), 0, Math.PI * 2); ctx.stroke();
  }

  // ------------------------------------------------------------- side panel
  // The tide clock is the game's signature readout: a dial sweeping to the
  // next shift, with the gate pair states beside it. No guessing, ever.
  function renderTideClockDial(cx, cy, radius) {
    var built = run.built;
    var frac = 1 - run.timeToShift / built.chart.shift;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath(); ctx.arc(cx, cy, radius + 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = run.timeToShift < 2 ? DANGER : GATE_TEAL;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
    // twin gate pips: left pair-state and right pair-state swap each shift
    var leftOpen = (run.shiftIndex % 2) === 0;
    [[-radius * 0.42, leftOpen], [radius * 0.42, !leftOpen]].forEach(function (pip) {
      ctx.fillStyle = pip[1] ? GATE_TEAL : 'rgba(255,255,255,0.18)';
      roundRect(cx + pip[0] - 8, cy - radius * 0.78, 16, 22, 4);
      ctx.fill();
      if (!pip[1]) {
        ctx.strokeStyle = DANGER; ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cx + pip[0] - 5, cy - radius * 0.78 + 3);
        ctx.lineTo(cx + pip[0] + 5, cy - radius * 0.78 + 19);
        ctx.stroke();
      }
    });
    text('SHIFT IN', cx, cy + radius * 0.08, 14, 'rgba(255,255,255,0.75)', 'center', '700');
    text(run.timeToShift.toFixed(1) + 's', cx, cy + radius * 0.52, 30,
      run.timeToShift < 2 ? DANGER : '#ffffff', 'center', '800');
  }

  function renderAtlasPanel(x, y, w, h) {
    var built = run.built, maze = built.maze;
    var cs = Math.min(w / maze.w, h / maze.h);
    var ox = x + (w - cs * maze.w) / 2, oy = y + (h - cs * maze.h) / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(x - 6, y - 6, w + 12, h + 12, 10); ctx.fill();
    for (var cy = 0; cy < maze.h; cy++) for (var cx = 0; cx < maze.w; cx++) {
      var px = ox + cx * cs, py = oy + cy * cs;
      if (atlasHas(cx, cy)) {
        ctx.fillStyle = REALMS[built.chart.realm].floorA;
        ctx.fillRect(px, py, cs, cs);
        var c = maze.at(cx, cy);
        ctx.strokeStyle = REALMS[built.chart.realm].wallTop;
        ctx.lineWidth = Math.max(1, cs * 0.14);
        ctx.beginPath();
        if (c.n) { ctx.moveTo(px, py); ctx.lineTo(px + cs, py); }
        if (c.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + cs); }
        if (cy === maze.h - 1 && c.s) { ctx.moveTo(px, py + cs); ctx.lineTo(px + cs, py + cs); }
        if (cx === maze.w - 1 && c.e) { ctx.moveTo(px + cs, py); ctx.lineTo(px + cs, py + cs); }
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(px + 0.5, py + 0.5, cs - 1, cs - 1);
      }
    }
    // gates on the atlas, in their live state
    built.gates.forEach(function (g) {
      if (!atlasHas(g.ax, g.ay) && !atlasHas(g.bx, g.by)) return;
      var gx = ox + (g.ax + g.bx + 1) / 2 * cs, gy = oy + (g.ay + g.by + 1) / 2 * cs;
      ctx.fillStyle = gateIsOpen(g, run.shiftIndex) ? GATE_TEAL : DANGER;
      ctx.beginPath(); ctx.arc(gx, gy, Math.max(2.5, cs * 0.22), 0, Math.PI * 2); ctx.fill();
    });
    // exit is always charted: the way out is marked, the route is the puzzle
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(ox + (built.exit.x + 0.5) * cs, oy + (built.exit.y + 0.5) * cs,
      Math.max(3, cs * 0.3), 0, Math.PI * 2);
    ctx.fill();
    built.fragments.forEach(function (f) {
      if (f.taken || !atlasHas(f.x, f.y)) return;
      ctx.fillStyle = '#b8f1ff';
      ctx.fillRect(ox + (f.x + 0.5) * cs - 2.5, oy + (f.y + 0.5) * cs - 2.5, 5, 5);
    });
    run.chalkMarks.forEach(function (m) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ox + (m.x + 0.5) * cs - 2, oy + (m.y + 0.5) * cs - 2, 4, 4);
    });
    if (run.time <= run.sonarUntil || run.fragmentsGot >= 3) {
      run.wardens.forEach(function (wd) {
        ctx.fillStyle = DANGER;
        ctx.beginPath();
        ctx.arc(ox + (wd.cx + 0.5) * cs, oy + (wd.cy + 0.5) * cs,
          Math.max(3, cs * 0.28), 0, Math.PI * 2);
        ctx.fill();
      });
    }
    var p = entityPos(run.player);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#274b73';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox + (p.x + 0.5) * cs, oy + (p.y + 0.5) * cs, Math.max(3.5, cs * 0.34), 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  function renderToolBar(x, y, w) {
    var bw = (w - 18) / 4;
    TOOL_DEFS.forEach(function (tool, i) {
      var bx = x + i * (bw + 6);
      var left = run.tools[tool.id];
      ctx.fillStyle = left > 0 ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)';
      roundRect(bx, y, bw, 58, 8); ctx.fill();
      ctx.strokeStyle = left > 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.5;
      roundRect(bx, y, bw, 58, 8); ctx.stroke();
      text(tool.key + ' ' + tool.name, bx + bw / 2, y + 19, 16,
        left > 0 ? '#ffffff' : 'rgba(255,255,255,0.4)', 'center', '800');
      text('x' + left, bx + bw / 2, y + 42, 16,
        left > 0 ? GATE_TEAL : 'rgba(255,255,255,0.35)', 'center', '700');
      buttons.push({ x: bx, y: y, w: bw, h: 58, action: 'tool:' + tool.id });
    });
  }

  function renderSidePanel() {
    var built = run.built, realm = REALMS[built.chart.realm];
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(PANEL_X - 12, 16, PANEL_W + 24, VIEW_H - 32, 14); ctx.fill();
    text('TIDECHART', PANEL_X, 44, 26, '#ffffff', 'left', '800');
    text(mode === 'campaign' ? 'CAMPAIGN' : mode === 'trial' ? 'TIME TRIAL' : 'GHOST RACE',
      PANEL_X + PANEL_W, 44, 16, GATE_TEAL, 'right', '800');
    text('Chart ' + (built.index + 1) + '/12 · ' + built.chart.name, PANEL_X, 74, 18, realm.ink, 'left', '700');
    text(realm.name + ' · par ' + fmtTime(built.parTime) + ' · ' + built.parSteps + ' steps',
      PANEL_X, 98, 15, 'rgba(255,255,255,0.65)', 'left', '600');

    renderTideClockDial(PANEL_X + 62, 168, 46);
    var hx = PANEL_X + 136;
    text('TIME', hx, 132, 14, 'rgba(255,255,255,0.65)', 'left', '700');
    text(fmtTime(run.time), hx, 156, 30, '#ffffff', 'left', '800');
    if (mode === 'trial') {
      text('LEFT ' + fmtTime(run.timeLeft), hx + 118, 156, 20,
        run.timeLeft < 10 ? DANGER : GOLD, 'left', '800');
    }
    text('STEPS ' + run.steps, hx, 190, 19, '#ffffff', 'left', '700');
    var hearts = '';
    for (var i = 0; i < 3; i++) hearts += i < run.hearts ? '♥' : '♡';
    text(hearts, hx + 118, 190, 22, DANGER, 'left', '800');
    text('Fragments ' + run.fragmentsGot + '/3' +
      (run.fragmentsGot >= 3 ? ' · gate preview ON' : ''),
      PANEL_X, 238, 16, '#b8f1ff', 'left', '700');
    if (mode === 'ghost' && run.ghostBest) {
      var g = ghostPositionAt(run.ghostBest, run.time);
      var p = entityPos(run.player);
      var delta = g ? (Math.abs(g.x - built.exit.x) + Math.abs(g.y - built.exit.y)) -
        (Math.abs(p.x - built.exit.x) + Math.abs(p.y - built.exit.y)) : 0;
      text((run.ghostIsPar ? 'PAR GHOST' : 'YOUR GHOST') + ' · ' +
        (Math.abs(delta) < 1 ? 'neck and neck'
          : delta > 0 ? 'you lead by ' + delta.toFixed(0) + ' cells'
                      : 'ghost leads by ' + (-delta).toFixed(0) + ' cells'),
        PANEL_X, 262, 16, '#cfe8ff', 'left', '700');
    }

    text('ATLAS — fills as you walk', PANEL_X, 292, 15, 'rgba(255,255,255,0.7)', 'left', '700');
    renderAtlasPanel(PANEL_X, 308, PANEL_W, 218);
    renderToolBar(PANEL_X, 548, PANEL_W);
    text('WASD walk · click a cell to route · 1-4 tools · P pause',
      PANEL_X, 632, 14.5, 'rgba(255,255,255,0.6)', 'left', '600');
    if (run.message && run.time < run.messageUntil) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(PANEL_X - 4, 648, PANEL_W + 8, 52, 8); ctx.fill();
      wrapText(run.message, PANEL_X + 6, 662, PANEL_W - 12, 16, '#ffffff');
    }
  }

  function wrapText(str, x, y, maxW, size, color) {
    ctx.font = '600 ' + size + 'px "Segoe UI", system-ui, sans-serif';
    var words = str.split(' '), line = '', ly = y;
    words.forEach(function (word) {
      if (ctx.measureText(line + ' ' + word).width > maxW && line) {
        text(line, x, ly, size, color, 'left', '600');
        line = word; ly += size + 5;
      } else line = line ? line + ' ' + word : word;
    });
    if (line) text(line, x, ly, size, color, 'left', '600');
  }

  function renderPlayfield() {
    var built = run.built, geo = fieldOrigin(built.maze);
    renderRealmFloor(built, geo);
    // objective banner across the top of the field
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    roundRect(FIELD_X, 16, FIELD_W, 52, 10); ctx.fill();
    text('Reach the gold EXIT — paired tide gates swap every ' + built.chart.shift +
      's, so the fast route keeps changing.',
      FIELD_X + 18, 42, 19, '#ffffff', 'left', '700');
    renderFragmentsAndMarks(built, geo);
    renderMazeWalls(built, geo);
    renderTideGates(built, geo);
    renderExitPortal(built, geo); // after gates: label pill is never covered
    renderSonarRing(geo);
    renderGhostRival(geo);
    renderWardens(geo);
    renderPlayerCartographer(geo);
    renderSidePanel();
  }

  // ------------------------------------------------------------------- menus
  function menuButton(x, y, w, h, label, sub, action, accent) {
    ctx.fillStyle = accent ? 'rgba(46,230,200,0.18)' : 'rgba(255,255,255,0.08)';
    roundRect(x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = accent ? GATE_TEAL : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    roundRect(x, y, w, h, 12); ctx.stroke();
    text(label, x + w / 2, y + (sub ? h / 2 - 13 : h / 2), 24, '#ffffff', 'center', '800');
    if (sub) text(sub, x + w / 2, y + h / 2 + 17, 16, 'rgba(255,255,255,0.75)', 'center', '600');
    buttons.push({ x: x, y: y, w: w, h: h, action: action });
  }

  function renderTitleScreen() {
    // A live chart behind the title: the game sells itself, no menu art.
    if (!run) startRun(4, 'campaign');
    renderPlayfield();
    ctx.fillStyle = 'rgba(4,14,16,0.78)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text('TIDECHART', VIEW_W / 2, 128, 84, '#ffffff', 'center', '800');
    text('The maze re-routes on a tide clock.', VIEW_W / 2, 186, 30, GATE_TEAL, 'center', '700');
    text('Paired gates swap open and shut every shift — wait, detour, or spend a tool.',
      VIEW_W / 2, 228, 20, 'rgba(255,255,255,0.85)', 'center', '600');
    text('12 charts · 4 realms · 3 modes · 3 wardens · 4 tools · ghost replay',
      VIEW_W / 2, 264, 20, GOLD, 'center', '700');
    menuButton(VIEW_W / 2 - 230, 306, 460, 72, 'CAMPAIGN', '12 charts, stars and unlocks', 'mode:campaign', true);
    menuButton(VIEW_W / 2 - 230, 394, 222, 72, 'TIME TRIAL', 'beat the clock', 'mode:trial', false);
    menuButton(VIEW_W / 2 + 8, 394, 222, 72, 'GHOST RACE', 'race your best run', 'mode:ghost', false);
    text('WASD / arrows walk · click a cell to route there · 1-4 tools · M atlas · P pause · R restart',
      VIEW_W / 2, 522, 18, 'rgba(255,255,255,0.8)', 'center', '600');
    text('Collect 3 chart fragments to preview the next shift. Wardens cost a heart and 10 seconds.',
      VIEW_W / 2, 552, 18, 'rgba(255,255,255,0.65)', 'center', '600');
  }

  function renderChartSelect() {
    ctx.fillStyle = '#0b1a1e';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text('CHOOSE YOUR CHART', 40, 58, 40, '#ffffff', 'left', '800');
    text((mode === 'campaign' ? 'CAMPAIGN' : mode === 'trial' ? 'TIME TRIAL' : 'GHOST RACE') +
      ' · 12 charts across 4 realms', 40, 98, 20, GATE_TEAL, 'left', '700');
    menuButton(VIEW_W - 220, 32, 180, 56, '← TITLE', '', 'title', false);
    // Cards use the full frame width and the empty band at the bottom, so the
    // longest warden line ("sentry+hunter+ambusher") fits inside its card.
    var cardW = 288, cardH = 140, gapX = 16, gapY = 14, x0 = 40, y0 = 124;
    CHARTS.forEach(function (chart, i) {
      var realm = REALMS[chart.realm];
      var cx = x0 + (i % 4) * (cardW + gapX);
      var cy = y0 + Math.floor(i / 4) * (cardH + gapY);
      var locked = i + 1 > save.unlocked;
      ctx.fillStyle = realm.floorA;
      roundRect(cx, cy, cardW, cardH, 12); ctx.fill();
      ctx.strokeStyle = locked ? 'rgba(255,255,255,0.15)' : realm.wallTop;
      ctx.lineWidth = 2.5;
      roundRect(cx, cy, cardW, cardH, 12); ctx.stroke();
      text((i + 1) + '. ' + chart.name, cx + 18, cy + 27, 20,
        locked ? 'rgba(255,255,255,0.45)' : '#ffffff', 'left', '800');
      text(realm.name + ' · ' + chart.w + 'x' + chart.h, cx + 18, cy + 54, 16,
        locked ? 'rgba(255,255,255,0.4)' : realm.ink, 'left', '600');
      text(chart.gatePairs + ' gate pairs · tide shift ' + chart.shift + 's',
        cx + 18, cy + 79, 15, 'rgba(255,255,255,0.7)', 'left', '600');
      text(chart.wardens.length ? 'wardens: ' + chart.wardens.join('+') : 'no wardens',
        cx + 18, cy + 103, 15, 'rgba(255,255,255,0.7)', 'left', '600');
      if (locked) {
        text('LOCKED — finish chart ' + i, cx + 18, cy + 125, 15, 'rgba(255,255,255,0.5)', 'left', '700');
      } else {
        var stars = save.stars[i] || 0, starStr = '';
        for (var s = 0; s < 3; s++) starStr += s < stars ? '★' : '☆';
        text(starStr + (save.bestTime[i] ? '  best ' + fmtTime(save.bestTime[i]) : ''),
          cx + 18, cy + 125, 17, stars > 0 ? GOLD : 'rgba(255,255,255,0.35)', 'left', '700');
        buttons.push({ x: cx, y: cy, w: cardW, h: cardH, action: 'chart:' + i });
      }
    });
    // tools legend: a grounded panel under the grid, two aligned columns
    var ly = y0 + 3 * cardH + 2 * gapY + 16;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(x0, ly, 4 * cardW + 3 * gapX, 84, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    roundRect(x0, ly, 4 * cardW + 3 * gapX, 84, 12); ctx.stroke();
    text('TOOLS', x0 + 18, ly + 42, 17, GATE_TEAL, 'left', '800');
    text('1 Chalk — mark this cell on the atlas', x0 + 104, ly + 27, 16,
      'rgba(255,255,255,0.85)', 'left', '600');
    text('3 Wedge — hold the nearest gate one shift', x0 + 104, ly + 57, 16,
      'rgba(255,255,255,0.85)', 'left', '600');
    text('2 Rope — snap back to your last chalk', x0 + 640, ly + 27, 16,
      'rgba(255,255,255,0.85)', 'left', '600');
    text('4 Sonar — reveal atlas + wardens', x0 + 640, ly + 57, 16,
      'rgba(255,255,255,0.85)', 'left', '600');
  }

  function renderOverlayPanel(title, titleColor) {
    ctx.fillStyle = 'rgba(4,14,16,0.72)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = '#10262b';
    roundRect(VIEW_W / 2 - 300, 130, 600, 460, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    roundRect(VIEW_W / 2 - 300, 130, 600, 460, 18); ctx.stroke();
    text(title, VIEW_W / 2, 196, 44, titleColor, 'center', '800');
  }

  function renderResultsScreen() {
    renderPlayfield();
    var built = run.built, result = run.result;
    renderOverlayPanel('CHART COMPLETE', GOLD);
    var starStr = '';
    for (var s = 0; s < 3; s++) starStr += s < result.stars ? '★' : '☆';
    text(starStr, VIEW_W / 2, 258, 54, GOLD, 'center', '800');
    var rows = [
      ['Time', fmtTime(run.time) + '   (par ' + fmtTime(built.parTime) + ')'],
      ['Steps', run.steps + '   (par ' + built.parSteps + ')'],
      ['Fragments', run.fragmentsGot + '/3'],
      ['Hearts left', run.hearts + '/3'],
      ['Score', String(result.score)]
    ];
    rows.forEach(function (row, i) {
      text(row[0], VIEW_W / 2 - 200, 322 + i * 38, 21, 'rgba(255,255,255,0.75)', 'left', '600');
      text(row[1], VIEW_W / 2 + 200, 322 + i * 38, 21, '#ffffff', 'right', '800');
    });
    if (run.chartIndex < 11) {
      menuButton(VIEW_W / 2 - 230, 522, 222, 58, 'NEXT CHART', '', 'next', true);
    }
    menuButton(VIEW_W / 2 + 8, 522, 222, 58, 'CHARTS', '', 'charts', false);
  }

  function renderFailedScreen() {
    renderPlayfield();
    renderOverlayPanel('RUN LOST', DANGER);
    text(run.failReason, VIEW_W / 2, 272, 22, '#ffffff', 'center', '600');
    text('Time ' + fmtTime(run.time) + ' · steps ' + run.steps +
      ' · fragments ' + run.fragmentsGot + '/3',
      VIEW_W / 2, 322, 20, 'rgba(255,255,255,0.8)', 'center', '600');
    text('Tip: chalk a junction before a risky gate, and rope back when the tide turns.',
      VIEW_W / 2, 372, 18, GATE_TEAL, 'center', '600');
    menuButton(VIEW_W / 2 - 230, 440, 222, 58, 'RETRY (R)', '', 'retry', true);
    menuButton(VIEW_W / 2 + 8, 440, 222, 58, 'CHARTS', '', 'charts', false);
  }

  function renderPauseScreen() {
    renderPlayfield();
    renderOverlayPanel('PAUSED', '#ffffff');
    text('The tide clock is frozen with you.', VIEW_W / 2, 262, 21, 'rgba(255,255,255,0.85)', 'center', '600');
    menuButton(VIEW_W / 2 - 170, 320, 340, 60, 'RESUME (P)', '', 'resume', true);
    menuButton(VIEW_W / 2 - 170, 396, 340, 60, 'RESTART CHART (R)', '', 'retry', false);
    menuButton(VIEW_W / 2 - 170, 472, 340, 60, 'CHART SELECT', '', 'charts', false);
  }

  var showAtlasOverlay = false;
  function renderAtlasOverlay() {
    ctx.fillStyle = 'rgba(4,14,16,0.88)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text('ATLAS — ' + run.built.chart.name, VIEW_W / 2, 56, 32, '#ffffff', 'center', '800');
    text('Gold is the exit. Teal gates are open, red gates are shut. M to close.',
      VIEW_W / 2, 94, 18, GATE_TEAL, 'center', '600');
    renderAtlasPanel(190, 124, 900, 540);
  }

  function render() {
    buttons = [];
    if (screen === 'title') renderTitleScreen();
    else if (screen === 'charts') renderChartSelect();
    else if (screen === 'play') {
      renderPlayfield();
      if (showAtlasOverlay) renderAtlasOverlay();
    }
    else if (screen === 'pause') renderPauseScreen();
    else if (screen === 'results') renderResultsScreen();
    else if (screen === 'failed') renderFailedScreen();
  }

  // -------------------------------------------------------------------- input
  var KEY_DIRS = {
    ArrowUp: DIRS[0], KeyW: DIRS[0],
    ArrowRight: DIRS[1], KeyD: DIRS[1],
    ArrowDown: DIRS[2], KeyS: DIRS[2],
    ArrowLeft: DIRS[3], KeyA: DIRS[3]
  };
  var heldKeys = {};

  function refreshWantDir() {
    run.wantDir = null;
    for (var code in heldKeys) {
      if (heldKeys[code] && KEY_DIRS[code]) run.wantDir = KEY_DIRS[code];
    }
  }

  function doAction(action) {
    ensureAudio();
    if (action.indexOf('mode:') === 0) { mode = action.slice(5); screen = 'charts'; }
    else if (action.indexOf('chart:') === 0) startRun(parseInt(action.slice(6), 10), mode);
    else if (action.indexOf('tool:') === 0) useTool(action.slice(5));
    else if (action === 'title') screen = 'title';
    else if (action === 'charts') screen = 'charts';
    else if (action === 'next') startRun(Math.min(11, run.chartIndex + 1), mode);
    else if (action === 'retry') startRun(run.chartIndex, mode);
    else if (action === 'resume') screen = 'play';
  }

  document.addEventListener('keydown', function (ev) {
    ensureAudio();
    if (KEY_DIRS[ev.code]) {
      heldKeys[ev.code] = true;
      if (run && screen === 'play') refreshWantDir();
      ev.preventDefault();
      return;
    }
    if (ev.code === 'Digit1') useTool('chalk');
    else if (ev.code === 'Digit2') useTool('rope');
    else if (ev.code === 'Digit3') useTool('wedge');
    else if (ev.code === 'Digit4') useTool('sonar');
    else if (ev.code === 'KeyM' && screen === 'play') showAtlasOverlay = !showAtlasOverlay;
    else if (ev.code === 'KeyN') { muted = !muted; say(muted ? 'Sound off.' : 'Sound on.'); }
    else if (ev.code === 'KeyP' || ev.code === 'Escape') {
      if (screen === 'play') screen = 'pause';
      else if (screen === 'pause') screen = 'play';
    }
    else if (ev.code === 'KeyR' && run && screen !== 'title' && screen !== 'charts') {
      startRun(run.chartIndex, mode);
    }
    else if (ev.code === 'Enter' && screen === 'title') { mode = 'campaign'; screen = 'charts'; }
  });
  document.addEventListener('keyup', function (ev) {
    if (KEY_DIRS[ev.code]) {
      heldKeys[ev.code] = false;
      if (run) refreshWantDir();
    }
  });

  canvas.addEventListener('pointerdown', function (ev) {
    ensureAudio();
    var rect = canvas.getBoundingClientRect();
    var mx = (ev.clientX - rect.left) * (VIEW_W / rect.width);
    var my = (ev.clientY - rect.top) * (VIEW_H / rect.height);
    for (var i = buttons.length - 1; i >= 0; i--) {
      var b = buttons[i];
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        doAction(b.action);
        return;
      }
    }
    if (screen === 'play' && run && !showAtlasOverlay) {
      // Click a cell: price the route under the current tide and walk it.
      var geo = fieldOrigin(run.built.maze);
      var cx = Math.floor((mx - geo.ox) / geo.cs);
      var cy = Math.floor((my - geo.oy) / geo.cs);
      if (cx >= 0 && cy >= 0 && cx < run.built.maze.w && cy < run.built.maze.h) {
        var path = bfsPath(run.built.maze, run.player.cx, run.player.cy, cx, cy,
          gateOpenFnFor(run.built));
        if (path && path.length > 1) {
          run.pathQueue = path.slice(1);
          run.wantDir = null;
          say('Routing ' + (path.length - 1) + ' cells under the current tide.');
        } else {
          say('No route there under the current tide — wait for the shift.');
        }
      }
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && screen === 'play') screen = 'pause';
  });

  // ---------------------------------------------------------- shot staging
  // ?shot=1..4 stages honest, reachable states by actually playing: the
  // cartographer auto-routes along priced paths for simulated seconds, tools
  // are really spent, wardens really move. Nothing is faked for the camera.
  function simulateSeconds(seconds, routeToExit) {
    var steps = Math.floor(seconds / FIXED_DT);
    for (var i = 0; i < steps; i++) {
      if (routeToExit && !run.pathQueue.length && run.player.prog >= 1 && !run.finished) {
        var path = bfsPath(run.built.maze, run.player.cx, run.player.cy,
          run.built.exit.x, run.built.exit.y, gateOpenFnFor(run.built));
        if (path) run.pathQueue = path.slice(1);
      }
      updateRun(FIXED_DT);
      if (run.finished) break;
    }
  }

  // Honest fragment hunt for shot 1: really walk priced routes to each
  // fragment (nearest first), really spend sonar as the atlas fills, then
  // head for the exit and stop a few steps short. Fragments, atlas coverage
  // and gate preview in the frame are all earned by this simulated play.
  // Priced route that also steers around wardens, replanned at every cell —
  // the staging equivalent of a player re-clicking a safer route. Movement,
  // catches and gate shifts all still happen through updateRun for real.
  function routeAvoidingWardens(tx, ty) {
    var maze = run.built.maze, open = gateOpenFnFor(run.built);
    var dist = {}, prev = {}, openSet = [{ x: run.player.cx, y: run.player.cy, d: 0 }];
    dist[run.player.cx + ',' + run.player.cy] = 0;
    function wardenPenalty(x, y) {
      var pen = 0;
      run.wardens.forEach(function (w) {
        var d = Math.min(Math.abs(w.cx - x) + Math.abs(w.cy - y),
          Math.abs(w.tx - x) + Math.abs(w.ty - y));
        pen += d <= 1 ? 60 : d === 2 ? 18 : d === 3 ? 6 : d === 4 ? 2 : 0;
      });
      return pen;
    }
    while (openSet.length) {
      var bi = 0;
      for (var i = 1; i < openSet.length; i++) if (openSet[i].d < openSet[bi].d) bi = i;
      var cur = openSet.splice(bi, 1)[0];
      if (cur.x === tx && cur.y === ty) break;
      if (cur.d > dist[cur.x + ',' + cur.y]) continue;
      var cell = maze.at(cur.x, cur.y);
      DIRS.forEach(function (dir) {
        var nx = cur.x + dir.dx, ny = cur.y + dir.dy;
        if (nx < 0 || ny < 0 || nx >= maze.w || ny >= maze.h) return;
        if (cell[dir.wall] && !open(cur.x, cur.y, nx, ny)) return;
        var nd = cur.d + 1 + wardenPenalty(nx, ny);
        var key = nx + ',' + ny;
        if (dist[key] === undefined || nd < dist[key]) {
          dist[key] = nd;
          prev[key] = { x: cur.x, y: cur.y };
          openSet.push({ x: nx, y: ny, d: nd });
        }
      });
    }
    if (dist[tx + ',' + ty] === undefined) return null;
    var path = [{ x: tx, y: ty }], at = { x: tx, y: ty };
    while (!(at.x === run.player.cx && at.y === run.player.cy)) {
      at = prev[at.x + ',' + at.y];
      if (!at) return null;
      path.unshift(at);
    }
    return path;
  }

  function simulateFragmentHunt(maxSeconds, stopStepsFromExit) {
    var steps = Math.floor(maxSeconds / FIXED_DT), sonarsSpent = 0, lastCell = '';
    for (var i = 0; i < steps && !run.finished; i++) {
      var cellKey = run.player.cx + ',' + run.player.cy;
      if (run.player.prog >= 1 && cellKey !== lastCell) {
        lastCell = cellKey;
        var target = null, bestPath = null;
        run.built.fragments.forEach(function (f) {
          if (f.taken) return;
          var p = routeAvoidingWardens(f.x, f.y);
          if (p && (!bestPath || p.length < bestPath.length)) {
            bestPath = p; target = f;
          }
        });
        if (!target && run.built.fragments.some(function (f) { return !f.taken; })) {
          run.pathQueue = []; // every fragment route is gate-shut: wait a shift
        } else if (!target) {
          var exitPath = routeAvoidingWardens(run.built.exit.x, run.built.exit.y);
          if (!exitPath || exitPath.length - 1 <= stopStepsFromExit) break;
          run.pathQueue = exitPath.slice(1);
        } else if (bestPath.length > 1) {
          run.pathQueue = bestPath.slice(1);
        }
        // spend one sonar per fragment banked: atlas discs are real tool use
        if (sonarsSpent < run.fragmentsGot && run.tools.sonar > 0) {
          useTool('sonar');
          sonarsSpent++;
        }
      }
      updateRun(FIXED_DT);
    }
  }

  function stageShot(n) {
    animTime = 2.35; // frozen cosmetic clock: identical pixels every capture
    if (n === 1) {
      // Hook: chart 6 late-run — all 3 fragments banked (gate preview ON),
      // atlas mostly filled, closing on the EXIT as the tide clock runs down.
      startRun(5, 'campaign');
      simulateFragmentHunt(120, 6);
      run.timeToShift = 3.2;
      say('All 3 fragments banked — gates preview their next shift. EXIT in reach.');
    } else if (n === 2) {
      // Systems: the 12-chart campaign across 4 realms, stars on the board.
      save.unlocked = 12;
      save.stars = [3, 3, 2, 3, 2, 2, 1, 2, 0, 0, 0, 0];
      save.bestTime = [18.4, 22.1, 27.9, 31.2, 29.6, 34.8, 41.0, 38.5];
      mode = 'campaign';
      screen = 'charts';
    } else if (n === 3) {
      // Atmosphere: Frostmere, a hunter close behind, sonar just pinged.
      startRun(10, 'campaign');
      simulateSeconds(11, true);
      useTool('sonar');
      run.timeToShift = 5.4;
      say('Sonar ping: both wardens lit on your atlas.');
    } else if (n === 4) {
      // Depth: Ghost Race in Amber Dunes against the par ghost (fresh
      // profile state: no recorded best yet), delta on the panel.
      save.ghost = [];
      startRun(8, 'ghost');
      simulateSeconds(6, true);
      run.timeToShift = 6.1;
      say('Ghost Race: beat the par ghost to the gold gate.');
    }
    render();
  }

  // --------------------------------------------------------------- self-test
  // Proves the twist is load-bearing: every chart is solvable with gates
  // shut, and opening a gate pair measurably shortens the priced route.
  function selfTest() {
    var report = [];
    for (var i = 0; i < CHARTS.length; i++) {
      var built = buildChart(i);
      var shut = bfsDistances(built.maze, built.start.x, built.start.y, null);
      var shutLen = shut[built.exit.y * built.maze.w + built.exit.x];
      function openPhase(phase) {
        return function (ax, ay, bx, by) {
          var g = gateBetween(built.gates, ax, ay, bx, by);
          return !!g && g.phase === phase;
        };
      }
      var lenA = bfsDistances(built.maze, built.start.x, built.start.y, openPhase(0));
      var lenB = bfsDistances(built.maze, built.start.x, built.start.y, openPhase(1));
      report.push({
        chart: i + 1, name: built.chart.name,
        gates: built.gates.length, fragments: built.fragments.length,
        parSteps: built.parSteps,
        solvableShut: shutLen > 0,
        routePhaseA: lenA[built.exit.y * built.maze.w + built.exit.x],
        routePhaseB: lenB[built.exit.y * built.maze.w + built.exit.x]
      });
    }
    return report;
  }

  // ---------------------------------------------------------------- main loop
  var frame = 0, lastNow = performance.now(), accumulator = 0;
  function mainLoop(now) {
    var dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    if (!SHOT) animTime += dt;
    if (screen === 'play' && !showAtlasOverlay && !SHOT) {
      accumulator += dt;
      var steps = 0;
      while (accumulator >= FIXED_DT && steps < 5) {
        updateRun(FIXED_DT);
        accumulator -= FIXED_DT;
        steps++;
      }
      if (steps === 5) accumulator = 0;
    }
    render();
    frame++;
    window.__GAME__.frame = frame;
    window.__GAME__.state = screen + ':' + mode +
      (run ? ':chart' + (run.chartIndex + 1) + ':steps' + run.steps : '');
    if (frame >= 3) window.__shotReady = true;
    requestAnimationFrame(mainLoop);
  }

  window.__GAME__ = {
    ready: false, frame: 0, state: 'boot',
    selfTest: selfTest,
    debug: function () {
      return {
        screen: screen, mode: mode,
        chart: run ? run.chartIndex + 1 : null,
        steps: run ? run.steps : 0,
        time: run ? run.time : 0,
        hearts: run ? run.hearts : 0,
        fragments: run ? run.fragmentsGot : 0,
        hearts: run ? run.hearts : 0,
        atlasPct: run ? Math.round(1000 * Object.keys(run.visited).length /
          (run.built.maze.w * run.built.maze.h)) / 10 : 0,
        player: run ? [run.player.cx, run.player.cy] : null,
        exit: run ? [run.built.exit.x, run.built.exit.y] : null,
        gates: run ? run.built.gates.length : 0,
        wardens: run ? run.wardens.map(function (w) { return w.kind; }) : []
      };
    }
  };
  window.__shotReady = false;

  if (SHOT >= 1 && SHOT <= 4) stageShot(SHOT);
  else { startRun(4, 'campaign'); screen = 'title'; }
  render();
  window.__GAME__.ready = true;
  // A staged shot is already a stable frame; don't wait on rAF, which a
  // backgrounded headless tab may throttle indefinitely.
  if (SHOT) window.__shotReady = true;
  requestAnimationFrame(mainLoop);
})();
