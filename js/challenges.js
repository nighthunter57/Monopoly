/* Coog Estates — Cougar Challenge minigames (pure rules, no DOM).
 * Every game is deterministic from its saved seed and the players' recorded moves, so a reload
 * restores exactly the same puzzle, shots and result.
 *
 * Game interface:
 *   gen(r, ctx) -> puzzle (plain JSON)       init(g) -> progress
 *   turn(g, p)  -> {role, kind, round} | null (null = finished)
 *   apply(g, p, move, role) -> progress (mutates a clone; throws on an illegal move)
 *   outcome(g, p) -> 'win' | 'lose' | 'tie'  (from the challenger's point of view)
 *   bot(g, p, role, r) -> move               summary(g, p, names) -> one sentence
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.CoogChallenges = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- helpers ---------- */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function mix(seed, ...parts) {
    let h = (seed >>> 0) ^ 0x9E3779B9;
    for (const p of parts) {
      const s = String(p);
      for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; }
      h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    }
    return h >>> 0;
  }
  const ri = (r, n) => Math.floor(r() * n);
  const pick = (r, a) => a[ri(r, a.length)];
  function shuffle(r, a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = ri(r, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function bad(msg) { const e = new Error(msg); e.isChallenge = true; throw e; }
  const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

  /* ---------- simultaneous-choice duels ---------- */
  // progress.rounds = [{c: move|null, o: move|null, revealed: bool}]
  function duel(spec) {
    function needs(g, p, r, role) { return spec.needs ? spec.needs(g, p, r, role) : true; }
    function turn(g, p) {
      const n = p.rounds.length;
      const last = p.rounds[n - 1];
      if (last) {
        if (last.c == null && needs(g, p, n - 1, 'challenger')) return { role: 'challenger', kind: 'choose', round: n - 1 };
        if (last.o == null && needs(g, p, n - 1, 'opponent')) return { role: 'opponent', kind: 'choose', round: n - 1 };
        if (!last.revealed) return { role: 'challenger', kind: 'reveal', round: n - 1 };
      }
      if (spec.more(g, p)) {
        if (needs(g, p, n, 'challenger')) return { role: 'challenger', kind: 'choose', round: n };
        if (needs(g, p, n, 'opponent')) return { role: 'opponent', kind: 'choose', round: n };
      }
      return null;
    }
    return Object.assign({
      duel: true,
      init: () => ({ rounds: [] }),
      turn,
      apply(g, p0, move, role) {
        const p = clone(p0);
        const t = turn(g, p);
        if (!t) bad('This challenge is already finished.');
        if (t.kind === 'reveal') {
          if (!move || move.type !== 'reveal') bad('Reveal both choices first.');
          p.rounds[t.round].revealed = true;
          return p;
        }
        if (role !== t.role) bad('It is the other player’s turn to choose.');
        if (t.round === p.rounds.length) p.rounds.push({ c: null, o: null, revealed: false });
        p.rounds[t.round][role === 'challenger' ? 'c' : 'o'] = spec.validate(g, p, t.round, role, move);
        return p;
      },
    }, spec);
  }

  /* ======================================================================
   * 1. CASA Find the Mistake (solo)
   * ====================================================================== */
  const CASA_BANK = [
    {
      topic: 'Algebra · Distributing',
      prompt: 'Solve for x.',
      lines: ['2(x + 3) = 14', '2x + 3 = 14', '2x = 11'],
      wrong: 1,
      fixes: ['2x + 6 = 14', '2x + 3 = 28', 'x + 6 = 14', '2x + 5 = 14'],
      hint: 'What happens to the 3 when you distribute the 2?',
      explain: 'The 2 multiplies both terms inside the parentheses, so 2(x + 3) becomes 2x + 6, not 2x + 3.',
    },
    {
      topic: 'Algebra · Inverse operations',
      prompt: 'Solve for x.',
      lines: ['3x − 5 = 10', '3x = 5', 'x = 5/3'],
      wrong: 1,
      fixes: ['3x = 15', '3x = −15', '3x = 50', 'x − 5 = 30'],
      hint: 'To undo “− 5”, what do you do to both sides?',
      explain: 'Adding 5 to both sides gives 3x = 15, so x = 5.',
    },
    {
      topic: 'Algebra · Squaring a binomial',
      prompt: 'Rewrite the equation without parentheses.',
      lines: ['(x + 2)² = 25', 'x² + 4 = 25', 'x² = 21'],
      wrong: 1,
      fixes: ['x² + 4x + 4 = 25', 'x² + 2x + 4 = 25', 'x² + 4 = 5', 'x + 4 = 25'],
      hint: 'Write (x + 2)² as (x + 2)(x + 2) and multiply every pair of terms.',
      explain: '(x + 2)(x + 2) = x² + 2x + 2x + 4, which is x² + 4x + 4.',
    },
    {
      topic: 'Algebra · Zero-product property',
      prompt: 'Solve for x.',
      lines: ['x² − 9 = 0', '(x − 3)(x + 3) = 0', 'x = 3 only'],
      wrong: 2,
      fixes: ['x = 3 or x = −3', 'x = 9 or x = −9', 'x = 3', 'x = −3 only'],
      hint: 'A product equals zero when either factor equals zero.',
      explain: 'Setting each factor to zero gives x − 3 = 0 or x + 3 = 0, so x = 3 or x = −3.',
    },
    {
      topic: 'Algebra · Laws of exponents',
      prompt: 'Simplify.',
      lines: ['x³ · x⁴ · x', '= x¹² · x', '= x¹³'],
      wrong: 1,
      fixes: ['= x⁷ · x', '= x¹ · x', '= 2x⁷ · x', '= x³⁴ · x'],
      hint: 'When you multiply powers of the same base, do you add or multiply the exponents?',
      explain: 'Multiplying powers of the same base adds the exponents, so x³ · x⁴ = x⁷ (and the answer is x⁸).',
    },
    {
      topic: 'Precalculus · Inverse functions',
      prompt: 'Find the inverse of f(x) = 2x + 1.',
      lines: ['y = 2x + 1', 'x = 2y + 1', 'y = (x + 1)/2'],
      wrong: 2,
      fixes: ['y = (x − 1)/2', 'y = 2x − 1', 'y = x/2 + 1', 'y = 1/(2x + 1)'],
      hint: 'To get 2y by itself in x = 2y + 1, what do you subtract from both sides?',
      explain: 'Subtracting 1 gives x − 1 = 2y, so y = (x − 1)/2.',
    },
    {
      topic: 'Precalculus · Logarithms',
      prompt: 'Evaluate.',
      lines: ['log₂ 8 + log₂ 4', '= log₂ 32', '= 6'],
      wrong: 2,
      fixes: ['= 5', '= 16', '= 4', '= 12'],
      hint: '2 raised to what power equals 32?',
      explain: 'Since 2⁵ = 32, log₂ 32 = 5.',
    },
    {
      topic: 'Precalculus · Trig identities',
      prompt: 'Simplify.',
      lines: ['2sin²θ + 2cos²θ', '= 2(sin²θ + cos²θ)', '= 0'],
      wrong: 2,
      fixes: ['= 2', '= 1', '= 2θ', '= 4'],
      hint: 'What does sin²θ + cos²θ equal for every angle θ?',
      explain: 'sin²θ + cos²θ = 1 for every θ, so the expression equals 2 · 1 = 2.',
    },
  ];
  const casa = {
    duel: false,
    gen(r, ctx) {
      const k = ((ctx && ctx.rotation) || 0) % CASA_BANK.length;
      const b = CASA_BANK[k];
      const order = shuffle(r, b.fixes.map((_, i) => i));
      return { bank: k, topic: b.topic, prompt: b.prompt, lines: b.lines, wrong: b.wrong, hint: b.hint, explain: b.explain,
        fixes: order.map((i) => b.fixes[i]), correctFix: order.indexOf(0), board: pick(r, ['Room 234 whiteboard', 'Room 234 tutoring table']) };
    },
    init: () => ({ hint: false, line: null, fix: null }),
    turn: (g, p) => (p.fix == null ? { role: 'challenger', kind: 'solo' } : null),
    apply(g, p0, m) {
      const p = clone(p0);
      if (m.type === 'hint') { if (p.hint) bad('The tutor already gave a hint.'); p.hint = true; return p; }
      if (m.type === 'line') { if (!intIn(m.line, 0, g.lines.length - 1)) bad('Pick one of the lines.'); if (p.line != null) bad('You already picked a line.'); p.line = m.line; return p; }
      if (m.type === 'fix') { if (p.line == null) bad('Pick the incorrect line first.'); if (!intIn(m.fix, 0, g.fixes.length - 1)) bad('Pick a correction.'); p.fix = m.fix; return p; }
      return bad('Unknown move.');
    },
    outcome: (g, p) => (p.line === g.wrong && p.fix === g.correctFix ? 'win' : 'lose'),
    bot(g, p, role, r) {
      const good = r() < 0.65;
      if (p.line == null) return { type: 'line', line: good ? g.wrong : (g.wrong + 1 + ri(r, g.lines.length - 1)) % g.lines.length };
      return { type: 'fix', fix: good ? g.correctFix : (g.correctFix + 1 + ri(r, g.fixes.length - 1)) % g.fixes.length };
    },
    summary(g, p) {
      if (p.line !== g.wrong) return `The first mistake was on line ${g.wrong + 1}, not line ${p.line + 1}. ${g.explain}`;
      if (p.fix !== g.correctFix) return `Right line, but the correction is “${g.fixes[g.correctFix]}”. ${g.explain}`;
      return g.explain;
    },
  };

  /* ======================================================================
   * 2. Basement Bowl-Off (1v1)
   * ====================================================================== */
  const PINS = [[0, 0], [-0.5, 1], [0.5, 1], [-1, 2], [0, 2], [1, 2], [-1.5, 3], [-0.5, 3], [0.5, 3], [1.5, 3]];
  const AIMS = [-1.45, -0.72, 0, 0.72, 1.45];
  const POWERS = [{ spread: 0.3, radius: 0.4, scatter: 0.2 }, { spread: 0.45, radius: 0.46, scatter: 0.3 }, { spread: 0.65, radius: 0.52, scatter: 0.42 }];
  function rollShot(seed, standing, aim, power) {
    const r = rng(seed), P = POWERS[power];
    const path = AIMS[aim] + (r() * 2 - 1) * P.spread;
    const down = new Set();
    for (const i of standing) if (Math.abs(PINS[i][0] - path) <= P.radius) down.add(i);
    const pocket = Math.abs(path) <= 0.3 && power > 0 && standing.includes(0) ? 0.18 : 0;
    const queue = [...down].sort((a, b) => a - b);
    while (queue.length) {
      const k = queue.shift();
      for (const j of standing) {
        if (down.has(j)) continue;
        const dx = Math.abs(PINS[j][0] - PINS[k][0]), dy = PINS[j][1] - PINS[k][1];
        if (dy >= 0 && dy <= 1 && dx <= 1.05 && r() < P.scatter + pocket) { down.add(j); queue.push(j); }
      }
    }
    return { path, down: [...down].sort((a, b) => a - b), standing: standing.filter((i) => !down.has(i)) };
  }
  function bowlFrame(g, p, role) {
    const key = role === 'challenger' ? 'c' : 'o';
    let standing = PINS.map((_, i) => i);
    const shots = [];
    p.rounds.forEach((rd, n) => {
      const m = rd[key];
      if (!m || m === 'skip') return;
      const res = rollShot(mix(g.seed, role, n), standing, m.aim, m.power);
      shots.push(Object.assign({ aim: m.aim, power: m.power }, res));
      standing = res.standing;
    });
    return { shots, pins: 10 - standing.length, strike: shots.length >= 1 && shots[0].standing.length === 0 };
  }
  const bowl = duel({
    gen: (r) => ({ seed: ri(r, 2 ** 31), lane: pick(r, [3, 5, 7, 9, 11]) }),
    needs(g, p, n, role) {
      if (n === 0) return true;
      if (n > 1) return false;
      const sub = { rounds: p.rounds.slice(0, 1) };
      return bowlFrame(g, sub, role).pins < 10;
    },
    more: (g, p) => p.rounds.length < 2,
    validate(g, p, n, role, m) {
      if (!m || !intIn(m.aim, 0, 4) || !intIn(m.power, 0, 2)) bad('Choose an aim and a power.');
      return { aim: m.aim, power: m.power };
    },
    outcome(g, p) {
      const a = bowlFrame(g, p, 'challenger').pins, b = bowlFrame(g, p, 'opponent').pins;
      return a > b ? 'win' : a < b ? 'lose' : 'tie';
    },
    bot(g, p, role, r) { return { aim: pick(r, [1, 2, 2, 2, 3]), power: pick(r, [1, 1, 2]) }; },
    summary(g, p, names) {
      const a = bowlFrame(g, p, 'challenger').pins, b = bowlFrame(g, p, 'opponent').pins;
      return `${names.c} knocked down ${a} pin${a === 1 ? '' : 's'}; ${names.o} knocked down ${b}.`;
    },
  });

  /* ======================================================================
   * 3. Climb the Rec (solo)
   * ====================================================================== */
  const HOLDS = [
    { k: 'tri', ch: '▲', name: 'Triangle' },
    { k: 'circle', ch: '●', name: 'Circle' },
    { k: 'square', ch: '■', name: 'Square' },
    { k: 'diamond', ch: '◆', name: 'Diamond' },
  ];
  const CLIMB = { W: 5, H: 5, MAX: 5 };
  function climbNext(g, p) {
    if (!p.at) return [];
    const out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const r = p.at[0] + dr, c = p.at[1] + dc;
      if (r < 0 || r >= CLIMB.H || c < 0 || c >= CLIMB.W) continue;
      if (g.grid[r][c] !== g.route) continue;
      if (p.visited.some(([a, b]) => a === r && b === c)) continue;
      out.push([r, c]);
    }
    return out;
  }
  function climbSolve(g) {
    // BFS from every legal start; returns a winning path or null.
    const starts = [];
    for (let c = 0; c < CLIMB.W; c++) if (g.grid[0][c] === g.route) starts.push([[0, c]]);
    const q = starts.slice();
    while (q.length) {
      const path = q.shift();
      const [r, c] = path[path.length - 1];
      if (r === CLIMB.H - 1) return path;
      if (path.length - 1 >= CLIMB.MAX) continue;
      for (const n of climbNext(g, { at: [r, c], visited: path })) q.push(path.concat([n]));
    }
    return null;
  }
  const climb = {
    duel: false,
    gen(r) {
      for (let attempt = 0; attempt < 200; attempt++) {
        const route = ri(r, HOLDS.length);
        const grid = [];
        for (let y = 0; y < CLIMB.H; y++) {
          const row = [];
          for (let x = 0; x < CLIMB.W; x++) row.push(r() < 0.24 ? route : (route + 1 + ri(r, HOLDS.length - 1)) % HOLDS.length);
          grid.push(row);
        }
        let c = ri(r, CLIMB.W), y = 0, side = false;
        grid[0][c] = route;
        while (y < CLIMB.H - 1) {
          if (!side && r() < 0.35) {
            const nc = c + (r() < 0.5 ? -1 : 1);
            if (nc >= 0 && nc < CLIMB.W) { c = nc; side = true; grid[y][c] = route; continue; }
          }
          y++; c = Math.max(0, Math.min(CLIMB.W - 1, c + ri(r, 3) - 1)); grid[y][c] = route;
        }
        const g = { route, grid };
        const sol = climbSolve(g);
        const starts = grid[0].filter((v) => v === route).length;
        if (sol && starts >= 1) return g;
      }
      return bad('Could not build a climbing wall.');
    },
    init: () => ({ at: null, visited: [], moves: 0, status: 'climbing' }),
    turn: (g, p) => (p.status === 'climbing' ? { role: 'challenger', kind: 'solo' } : null),
    apply(g, p0, m) {
      const p = clone(p0);
      if (p.status !== 'climbing') bad('The climb is over.');
      if (m.type === 'start') {
        if (p.at) bad('You are already on the wall.');
        if (!intIn(m.c, 0, CLIMB.W - 1) || g.grid[0][m.c] !== g.route) bad(`Start on a bottom-row ${HOLDS[g.route].name.toLowerCase()} hold.`);
        p.at = [0, m.c]; p.visited = [[0, m.c]];
      } else if (m.type === 'move') {
        if (!p.at) bad('Pick a starting hold first.');
        if (!climbNext(g, p).some(([a, b]) => a === m.r && b === m.c)) bad(`Reach an adjacent ${HOLDS[g.route].name.toLowerCase()} hold you haven’t used.`);
        p.at = [m.r, m.c]; p.visited.push([m.r, m.c]); p.moves += 1;
      } else if (m.type === 'giveup') {
        p.status = 'stuck'; return p;
      } else bad('Unknown move.');
      if (p.at[0] === CLIMB.H - 1) p.status = 'top';
      else if (p.moves >= CLIMB.MAX) p.status = 'out';
      else if (!climbNext(g, p).length) p.status = 'stuck';
      return p;
    },
    outcome: (g, p) => (p.status === 'top' ? 'win' : 'lose'),
    bot(g, p, role, r) {
      if (!p.at) {
        const sol = climbSolve(g);
        const good = r() < 0.7;
        if (good && sol) return { type: 'start', c: sol[0][1] };
        const cs = g.grid[0].map((v, c) => (v === g.route ? c : -1)).filter((c) => c >= 0);
        return { type: 'start', c: pick(r, cs) };
      }
      const opts = climbNext(g, p);
      if (!opts.length) return { type: 'giveup' };
      opts.sort((a, b) => b[0] - a[0]);
      const n = r() < 0.75 ? opts[0] : pick(r, opts);
      return { type: 'move', r: n[0], c: n[1] };
    },
    summary(g, p) {
      if (p.status === 'top') return `Topped out in ${p.moves} move${p.moves === 1 ? '' : 's'}.`;
      if (p.status === 'out') return 'Out of moves before reaching the top hold.';
      return 'No matching hold within reach — the climber had to come down.';
    },
  };

  /* ======================================================================
   * 4. Robot Lunch Run (solo)
   * ====================================================================== */
  const ROBOT = { R: 6, C: 6 };
  const tileCost = (t) => (t === '~' ? 2 : 1);
  function robotBest(g) {
    const dist = g.grid.map((row) => row.map(() => Infinity));
    const prev = {};
    dist[g.start[0]][g.start[1]] = 0;
    const open = [[0, g.start[0], g.start[1]]];
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [d, r, c] = open.shift();
      if (d > dist[r][c]) continue;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= ROBOT.R || nc < 0 || nc >= ROBOT.C || g.grid[nr][nc] === '#') continue;
        const nd = d + tileCost(g.grid[nr][nc]);
        if (nd < dist[nr][nc]) { dist[nr][nc] = nd; prev[nr + ',' + nc] = [r, c]; open.push([nd, nr, nc]); }
      }
    }
    const cost = dist[g.goal[0]][g.goal[1]];
    if (cost === Infinity) return null;
    const path = [g.goal];
    let cur = g.goal;
    while (cur[0] !== g.start[0] || cur[1] !== g.start[1]) { cur = prev[cur[0] + ',' + cur[1]]; path.unshift(cur); }
    return { cost, path };
  }
  function robotCheck(g, path) {
    if (!Array.isArray(path) || path.length < 2) bad('Draw a route from the pickup to the residence hall.');
    const [s, e] = [path[0], path[path.length - 1]];
    if (s[0] !== g.start[0] || s[1] !== g.start[1]) bad('The route must start at the pickup point.');
    if (e[0] !== g.goal[0] || e[1] !== g.goal[1]) bad('The route must end at the residence hall.');
    let cost = 0;
    for (let i = 1; i < path.length; i++) {
      const [r, c] = path[i], [pr, pc] = path[i - 1];
      if (!intIn(r, 0, ROBOT.R - 1) || !intIn(c, 0, ROBOT.C - 1)) bad('That route leaves the map.');
      if (Math.abs(r - pr) + Math.abs(c - pc) !== 1) bad('Each step must go to a neighboring square.');
      if (g.grid[r][c] === '#') bad('That path is blocked.');
      cost += tileCost(g.grid[r][c]);
    }
    return cost;
  }
  const robot = {
    duel: false,
    gen(r) {
      for (let attempt = 0; attempt < 400; attempt++) {
        const grid = [];
        for (let y = 0; y < ROBOT.R; y++) {
          const row = [];
          for (let x = 0; x < ROBOT.C; x++) { const v = r(); row.push(v < 0.24 ? '#' : v < 0.42 ? '~' : '.'); }
          grid.push(row);
        }
        const start = [ri(r, ROBOT.R), 0], goal = [ri(r, ROBOT.R), ROBOT.C - 1];
        grid[start[0]][start[1]] = '.'; grid[goal[0]][goal[1]] = '.';
        const g = { grid, start, goal, pickup: pick(r, ['RAD Center', 'Cougar Woods Dining Commons']), dest: pick(r, ['Moody Towers', 'Cougar Village']) };
        const best = robotBest(g);
        if (!best || best.cost < 6) continue;
        g.battery = best.cost + (r() < 0.5 ? 0 : 1);
        return g;
      }
      return bad('Could not build a delivery map.');
    },
    init: () => ({ path: null, cost: null }),
    turn: (g, p) => (p.path ? null : { role: 'challenger', kind: 'solo' }),
    apply(g, p0, m) {
      const p = clone(p0);
      if (m.type !== 'commit') bad('Unknown move.');
      p.cost = robotCheck(g, m.path);
      p.path = m.path.map(([a, b]) => [a, b]);
      return p;
    },
    outcome: (g, p) => (p.cost <= g.battery ? 'win' : 'lose'),
    bot(g, p, role, r) {
      const best = robotBest(g);
      if (r() < 0.65) return { type: 'commit', path: best.path };
      // a plausible but greedy route: shortest by steps, ignoring hills
      const flat = clone(g); flat.grid = flat.grid.map((row) => row.map((t) => (t === '#' ? '#' : '.')));
      return { type: 'commit', path: robotBest(flat).path };
    },
    summary(g, p) {
      return p.cost <= g.battery
        ? `Delivered with ${g.battery - p.cost} battery to spare (${p.cost} used of ${g.battery}).`
        : `The route needed ${p.cost} battery but only ${g.battery} was available.`;
    },
  };

  /* ======================================================================
   * 5. Make It to Class (solo)
   * ====================================================================== */
  const fmtTime = (min) => { const h = Math.floor(min / 60), m = min % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const commute = {
    duel: false,
    gen(r) {
      for (let attempt = 0; attempt < 300; attempt++) {
        const now = 9 * 60 + 30 + ri(r, 12);
        const opts = [
          { name: 'Walk the whole way', kind: 'walk', walk: 13 + ri(r, 12), wait: 0, ride: 0 },
          { name: 'Cougar Line — garage stop', kind: 'ride', walk: 1 + ri(r, 4), wait: 2 + ri(r, 11), ride: 4 + ri(r, 7), stop: 'Garage stop' },
          { name: 'Cougar Line — transfer at the plaza', kind: 'ride', walk: 4 + ri(r, 6), wait: 1 + ri(r, 6), ride: 3 + ri(r, 5), stop: 'Plaza stop' },
        ];
        opts.forEach((o) => { o.total = o.walk + o.wait + o.ride; o.arrive = now + o.total; });
        const sorted = opts.map((o) => o.total).sort((a, b) => a - b);
        if (sorted[1] - sorted[0] < 3 || sorted[0] === sorted[2]) continue;
        const order = shuffle(r, [0, 1, 2]);
        const options = order.map((i) => opts[i]);
        const best = options.findIndex((o) => o.total === sorted[0]);
        return { garage: pick(r, ['Stadium Garage', 'East Garage', 'Welcome Center South Garage']), now, nowText: fmtTime(now), classAt: fmtTime(10 * 60), options: options.map((o) => Object.assign(o, { arriveText: fmtTime(o.arrive) })), best };
      }
      return bad('Could not plan a commute.');
    },
    init: () => ({ pick: null }),
    turn: (g, p) => (p.pick == null ? { role: 'challenger', kind: 'solo' } : null),
    apply(g, p0, m) {
      const p = clone(p0);
      if (m.type !== 'pick' || !intIn(m.pick, 0, g.options.length - 1)) bad('Pick a route.');
      p.pick = m.pick; return p;
    },
    outcome: (g, p) => (p.pick === g.best ? 'win' : 'lose'),
    bot: (g, p, role, r) => ({ type: 'pick', pick: r() < 0.65 ? g.best : ri(r, g.options.length) }),
    summary(g, p) {
      const b = g.options[g.best], c = g.options[p.pick];
      return p.pick === g.best ? `${b.name} arrives at ${b.arriveText} — the earliest option.` : `${c.name} arrives at ${c.arriveText}; ${b.name} would have arrived first at ${b.arriveText}.`;
    },
  };

  /* ======================================================================
   * 6. Shasta Showdown — rock, paper, scissors (1v1)
   * ====================================================================== */
  const THROWS = ['rock', 'paper', 'scissors'];
  const beats = (a, b) => (a === 'rock' && b === 'scissors') || (a === 'paper' && b === 'rock') || (a === 'scissors' && b === 'paper');
  function rpsScore(p) {
    let c = 0, o = 0;
    for (const rd of p.rounds) {
      if (!rd.c || !rd.o) continue;
      if (beats(rd.c, rd.o)) c++; else if (beats(rd.o, rd.c)) o++;
    }
    return { c, o };
  }
  const rps = duel({
    gen: () => ({ firstTo: 2, limit: 5 }),
    more(g, p) { const s = rpsScore(p); return s.c < g.firstTo && s.o < g.firstTo && p.rounds.length < g.limit; },
    validate(g, p, n, role, m) { if (!m || !THROWS.includes(m.throw)) bad('Choose rock, paper, or scissors.'); return m.throw; },
    outcome(g, p) { const s = rpsScore(p); return s.c > s.o ? 'win' : s.c < s.o ? 'lose' : 'tie'; },
    bot: (g, p, role, r) => ({ throw: pick(r, THROWS) }),
    summary(g, p, names) { const s = rpsScore(p); return `Final score ${names.c} ${s.c} – ${s.o} ${names.o} after ${p.rounds.length} throw${p.rounds.length === 1 ? '' : 's'}.`; },
  });

  /* ======================================================================
   * 7. Find a Quiet Seat (solo)
   * ====================================================================== */
  const ZONES = ['Silent', 'Quiet', 'Group'];
  const seat = {
    duel: false,
    gen(r) {
      for (let attempt = 0; attempt < 500; attempt++) {
        const carrels = Array.from({ length: 12 }, (_, i) => ({ id: i, label: 'ABC'[Math.floor(i / 4)] + (1 + (i % 4)), zone: pick(r, ZONES), outlet: r() < 0.5, occupied: r() < 0.45, window: i % 4 === 0 || i % 4 === 3 }));
        const zone = pick(r, ['Silent', 'Quiet']);
        const useWindow = r() < 0.35;
        const clues = [
          useWindow ? { k: 'window', v: true, text: 'Next to a window' } : { k: 'outlet', v: true, text: 'Has a working outlet' },
          { k: 'occupied', v: false, text: 'Nobody is sitting there' },
          { k: 'zone', v: zone, text: `In the ${zone} Zone` },
        ];
        const target = ri(r, 12);
        const t = carrels[target];
        if (useWindow && !t.window) continue;
        for (const c of clues) if (c.k !== 'window') t[c.k] = c.v;
        const match = (c) => clues.every((q) => c[q.k] === q.v);
        for (const c of carrels) {
          if (c.id === target) continue;
          let guard = 0;
          while (match(c) && guard++ < 5) { const q = pick(r, clues.filter((x) => x.k !== 'window')); c[q.k] = q.k === 'zone' ? pick(r, ZONES.filter((z) => z !== zone)) : !q.v; }
        }
        const answers = carrels.filter(match);
        if (answers.length !== 1) continue;
        if (clues.some((q) => carrels.filter((c) => c[q.k] === q.v).length < 3)) continue;
        return { carrels, clues, answer: target, floor: pick(r, ['2nd floor', '3rd floor', '4th floor']) };
      }
      return bad('Could not build a library map.');
    },
    init: () => ({ pick: null }),
    turn: (g, p) => (p.pick == null ? { role: 'challenger', kind: 'solo' } : null),
    apply(g, p0, m) { const p = clone(p0); if (m.type !== 'pick' || !intIn(m.pick, 0, 11)) bad('Pick a carrel.'); p.pick = m.pick; return p; },
    outcome: (g, p) => (p.pick === g.answer ? 'win' : 'lose'),
    bot: (g, p, role, r) => ({ type: 'pick', pick: r() < 0.65 ? g.answer : ri(r, 12) }),
    summary(g, p) {
      const a = g.carrels[g.answer];
      return p.pick === g.answer ? `Carrel ${a.label} matches all three clues.` : `Carrel ${g.carrels[p.pick].label} misses a clue — the only match was ${a.label}.`;
    },
  };

  /* ======================================================================
   * 8. Student Section Rush (solo)
   * ====================================================================== */
  const SIDES = ['North', 'East', 'South', 'West'];
  const ticket = {
    duel: false,
    gen(r) {
      const letters = shuffle(r, ['A', 'B', 'C', 'D']);
      const gates = SIDES.map((side, k) => ({ side, letter: letters[k], sections: [101 + k * 3, 102 + k * 3, 103 + k * 3] }));
      const section = 101 + ri(r, 12);
      const rows = ['A', 'B', 'C', 'D', 'E'];
      for (let attempt = 0; attempt < 200; attempt++) {
        const taken = rows.map(() => Array.from({ length: 8 }, () => r() < 0.55));
        const row = ri(r, rows.length);
        const open = taken[row].map((t, i) => (t ? -1 : i)).filter((i) => i >= 0);
        if (!open.length || open[0] === 0) continue;
        const gate = gates.findIndex((gt) => gt.sections.includes(section));
        return { gates, section, rows, taken, row, seat: open[0], gate, game: pick(r, ['Cougars vs. visiting rival', 'Conference matchup', 'Saturday tip-off']) };
      }
      return bad('Could not print a ticket.');
    },
    init: () => ({ gate: null, seat: null }),
    turn: (g, p) => (p.gate == null ? { role: 'challenger', kind: 'solo' } : null),
    apply(g, p0, m) {
      const p = clone(p0);
      if (m.type !== 'submit' || !intIn(m.gate, 0, 3) || !Array.isArray(m.seat) || !intIn(m.seat[0], 0, 4) || !intIn(m.seat[1], 0, 7)) bad('Choose an entrance and a seat.');
      if (g.taken[m.seat[0]][m.seat[1]]) bad('That seat is already taken.');
      p.gate = m.gate; p.seat = [m.seat[0], m.seat[1]];
      return p;
    },
    outcome: (g, p) => (p.gate === g.gate && p.seat[0] === g.row && p.seat[1] === g.seat ? 'win' : 'lose'),
    bot(g, p, role, r) {
      const seatOk = r() < 0.75, gateOk = r() < 0.85;
      let s = [g.row, g.seat];
      if (!seatOk) { const opens = []; g.taken.forEach((row, a) => row.forEach((t, b) => { if (!t) opens.push([a, b]); })); s = pick(r, opens); }
      return { type: 'submit', gate: gateOk ? g.gate : (g.gate + 1) % 4, seat: s };
    },
    summary(g, p) {
      const gt = g.gates[g.gate];
      const want = `Gate ${gt.letter} (${gt.side}) and Row ${g.rows[g.row]}, Seat ${g.seat + 1}`;
      return this.outcome(g, p) === 'win' ? `Correct: ${want}.` : `The ticket pointed to ${want}.`;
    },
  };

  /* ======================================================================
   * 9. Campus Art Hunt (solo)
   * ====================================================================== */
  const ARTWORKS = [
    { k: 'physichromie', title: 'Double Physichromie', artist: 'Carlos Cruz-Diez, 2009', real: true, shape: 'Long, low wall of thin upright fins', pattern: 'Repeating vertical lines that change as you walk past' },
    { k: 'rings', title: 'Ripple Rings', artist: 'game original', shape: 'Round disc', pattern: 'Circles nested inside circles' },
    { k: 'arcs', title: 'Bayou Arcs', artist: 'game original', shape: 'Wide sweeping curves', pattern: 'Three bands that bend like a rainbow' },
    { k: 'mosaic', title: 'Plaza Mosaic', artist: 'game original', shape: 'Flat square panel', pattern: 'Small squares in a checkerboard grid' },
    { k: 'zigzag', title: 'Lightning Relief', artist: 'game original', shape: 'Tall rectangle', pattern: 'Sharp zigzag stripes running sideways' },
  ];
  const art = {
    duel: false,
    gen(r) {
      const target = ri(r, ARTWORKS.length);
      const others = shuffle(r, ARTWORKS.map((_, i) => i).filter((i) => i !== target)).slice(0, 3);
      const options = shuffle(r, [target, ...others]);
      return { target, options, answer: options.indexOf(target), crop: { x: 10 + ri(r, 70), y: 10 + ri(r, 40), w: 36, h: 36 }, works: ARTWORKS };
    },
    init: () => ({ pick: null }),
    turn: (g, p) => (p.pick == null ? { role: 'challenger', kind: 'solo' } : null),
    apply(g, p0, m) { const p = clone(p0); if (m.type !== 'pick' || !intIn(m.pick, 0, g.options.length - 1)) bad('Pick a full artwork.'); p.pick = m.pick; return p; },
    outcome: (g, p) => (p.pick === g.answer ? 'win' : 'lose'),
    bot: (g, p, role, r) => ({ type: 'pick', pick: r() < 0.65 ? g.answer : ri(r, g.options.length) }),
    summary(g, p) {
      const w = ARTWORKS[g.target];
      return p.pick === g.answer ? `That close-up was ${w.title} (${w.artist}).` : `The close-up came from ${w.title} (${w.artist}): ${w.pattern.toLowerCase()}.`;
    },
  };

  /* ======================================================================
   * 10. Fiesta Ring Toss (1v1)
   * ====================================================================== */
  const TOSS_TARGETS = [{ name: 'Near peg', points: 1, tol: 1.25 }, { name: 'Middle peg', points: 2, tol: 0.95 }, { name: 'Far peg', points: 3, tol: 0.7 }];
  function tossResult(g, role, n, m) {
    const t = g.targets[m.target];
    const noise = rng(mix(g.seed, role, n))() * 1.4;
    const err = Math.abs(m.lane - t.lane) * 0.9 + Math.abs(m.power - t.power) * 0.8 + noise;
    return { hit: err < t.tol, points: err < t.tol ? t.points : 0 };
  }
  function tossTotal(g, p, role) {
    const key = role === 'challenger' ? 'c' : 'o';
    return p.rounds.reduce((n, rd, i) => n + (rd[key] ? tossResult(g, role, i, rd[key]).points : 0), 0);
  }
  const toss = duel({
    gen(r) {
      const lanes = shuffle(r, [0, 1, 2, 3, 4]).slice(0, 3);
      const powers = [1 + ri(r, 2), 3, 4 + ri(r, 2)];
      return { seed: ri(r, 2 ** 31), throws: 3, targets: TOSS_TARGETS.map((t, k) => Object.assign({}, t, { lane: lanes[k], power: powers[k] })) };
    },
    more: (g, p) => p.rounds.length < g.throws,
    validate(g, p, n, role, m) {
      if (!m || !intIn(m.target, 0, 2) || !intIn(m.lane, 0, 4) || !intIn(m.power, 1, 5)) bad('Choose a target, a lane, and a throw strength.');
      return { target: m.target, lane: m.lane, power: m.power };
    },
    outcome(g, p) { const a = tossTotal(g, p, 'challenger'), b = tossTotal(g, p, 'opponent'); return a > b ? 'win' : a < b ? 'lose' : 'tie'; },
    bot(g, p, role, r) {
      const k = pick(r, [0, 1, 1, 2]);
      const t = g.targets[k];
      return { target: k, lane: r() < 0.8 ? t.lane : Math.max(0, Math.min(4, t.lane + (r() < 0.5 ? -1 : 1))), power: r() < 0.75 ? t.power : Math.max(1, Math.min(5, t.power + (r() < 0.5 ? -1 : 1))) };
    },
    summary(g, p, names) { return `${names.c} scored ${tossTotal(g, p, 'challenger')}; ${names.o} scored ${tossTotal(g, p, 'opponent')}.`; },
  });

  /* ======================================================================
   * Quiz cards drawn from Campus Buzz / Coog Fund
   * ====================================================================== */
  function quiz(build) {
    return {
      duel: false,
      gen: build,
      init: () => ({ pick: null }),
      turn: (g, p) => (p.pick == null ? { role: 'challenger', kind: 'solo' } : null),
      apply(g, p0, m) { const p = clone(p0); if (m.type !== 'pick' || !intIn(m.pick, 0, g.options.length - 1)) bad('Choose an answer.'); p.pick = m.pick; return p; },
      outcome: (g, p) => (p.pick === g.answer ? 'win' : 'lose'),
      bot: (g, p, role, r) => ({ type: 'pick', pick: r() < 0.7 ? g.answer : ri(r, g.options.length) }),
      summary: (g, p) => (p.pick === g.answer ? `Correct — ${g.explain}` : `Not quite. ${g.explain}`),
    };
  }
  const testing = quiz((r) => {
    const course = pick(r, ['MATH 1314 — Exam 2', 'MATH 1330 — Midterm', 'CHEM 1331 — Make-up exam', 'MATH 2413 — Quiz 4']);
    const examDay = pick(r, ['Wednesday', 'Thursday', 'Friday']);
    const opts = shuffle(r, [
      { label: 'Garrison Hall (GAR)', correct: true },
      { label: 'CBB Room 234', correct: false },
      { label: 'M.D. Anderson Library', correct: false },
    ]);
    return {
      appointment: [
        { what: 'CASA Tutoring — drop-in session', where: 'CBB Room 234', when: 'Monday 2:00 PM' },
        { what: `CASA Testing Center — ${course}`, where: 'Susanna Garrison Hall (GAR)', when: `${examDay} 9:30 AM`, exam: true },
      ],
      question: `Where do you go for your ${course.split(' — ')[0]} exam?`,
      options: opts.map((o) => o.label), answer: opts.findIndex((o) => o.correct),
      explain: 'Your exam is booked at the CASA Testing Center in Garrison Hall. CBB Room 234 is CASA Tutoring, not your testing appointment.',
    };
  });
  const rad = quiz((r) => {
    const opts = shuffle(r, [
      { label: 'The RAD Center (Retail, Auxiliary, and Dining)', correct: true },
      { label: 'Cougar Woods Dining Commons', correct: false },
      { label: 'Fertitta Center', correct: false },
    ]);
    return {
      question: 'This sunken 1970s building, the Student Center Satellite, was taken out of service after Hurricane Harvey. What was built in its place?',
      options: opts.map((o) => o.label), answer: opts.findIndex((o) => o.correct),
      explain: 'The RAD Center was built on the Satellite’s footprint, with its ground floor raised above the floodplain; its first phase opened in spring 2024.',
    };
  });

  const GAMES = { casa, bowl, climb, robot, commute, rps, seat, ticket, art, toss, testing, rad };

  /* ---------- public wrappers ---------- */
  const game = (k) => GAMES[k] || bad('Unknown challenge.');
  return {
    GAMES, HOLDS, PINS, AIMS, CLIMB, ROBOT, THROWS, ZONES, ARTWORKS, TOSS_TARGETS,
    rng, mix,
    gen: (k, seed, ctx) => game(k).gen(rng(seed), ctx || {}),
    init: (k, g) => game(k).init(g),
    turn: (k, g, p) => game(k).turn(g, p),
    apply: (k, g, p, move, role) => game(k).apply(g, p, move || {}, role),
    done: (k, g, p) => game(k).turn(g, p) === null,
    outcome: (k, g, p) => game(k).outcome(g, p),
    summary: (k, g, p, names) => game(k).summary(g, p, names || { c: 'Challenger', o: 'Opponent' }),
    botMove(k, g, p, role, seed) {
      const t = game(k).turn(g, p);
      if (t && t.kind === 'reveal') return { type: 'reveal' };
      return game(k).bot(g, p, role, rng(mix(seed, JSON.stringify(p).length, role)));
    },
    // read-only helpers for the UI
    bowlFrame, rpsScore, beats, tossResult, tossTotal, climbNext, climbSolve, robotBest, robotCost: (g, path) => robotCheck(g, path), tileCost,
  };
});
