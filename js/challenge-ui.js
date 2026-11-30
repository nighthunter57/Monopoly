/* Coog Estates — Cougar Challenge screens. Pure view functions: given a view model, return HTML.
 * Buttons carry data attributes that ui.js turns into moves:
 *   data-cmove='{json}'  → submit a challenge move
 *   data-cdraft="key" data-val='json' → update a local, unsaved selection (aim, seat, route…)
 *   data-cui="play|skip|close|cover|again|done" → stage commands */
(function () {
  'use strict';
  const Ch = window.CoogChallenges, Art = window.CoogArt, D = window.CoogData;
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const J = (o) => esc(JSON.stringify(o));
  const money = (n) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US');
  const AIM_NAMES = ['Far left', 'Left', 'Center', 'Right', 'Far right'];
  const POWER_NAMES = ['Soft', 'Medium', 'Hard'];
  const THROW_ICON = {
    rock: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M10 22c0-7 4-11 10-11s10 4 10 11-4 10-10 10-10-3-10-10z" fill="currentColor"/><path d="M14 16v-3M20 15v-4M26 16v-3" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
    paper: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="9" y="6" width="22" height="28" rx="2" fill="none" stroke="currentColor" stroke-width="3"/><path d="M14 13h12M14 19h12M14 25h8" stroke="currentColor" stroke-width="2.4"/></svg>',
    scissors: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="12" cy="28" r="5" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="28" cy="28" r="5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M15 24 30 6M25 24 10 6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  };
  const btn = (label, attrs, cls) => `<button type="button" class="btn ${cls || ''}" ${attrs}>${label}</button>`;
  const lockBtn = (label, move, ok) => btn(label, `data-cmove='${J(move)}' ${ok ? '' : 'disabled'}`, 'btn-primary cg-lock');

  /* ---------- frame ---------- */
  function header(vm) {
    const c = vm.card;
    const deck = vm.mode === 'practice' ? 'Practice · no cash at stake' : vm.deckName;
    return `<div class="cg-head">
      <div class="cg-tags"><span class="cg-deck">${esc(deck)}</span>${c.type ? `<span class="cg-type">${esc(c.type)}</span>` : ''}</div>
      <h2 id="challenge-title">${esc(c.title)}</h2>
      ${c.where ? `<p class="cg-where">${esc(c.where)}</p>` : ''}
      ${vm.mode === 'practice' ? '<button type="button" class="btn btn-icon btn-ghost cg-x" data-cui="done" aria-label="Close practice">×</button>' : ''}
    </div>`;
  }
  function versus(vm) {
    if (!vm.duel) return '';
    return `<div class="cg-vs"><div class="cg-who">${vm.tokens.c}<span>${esc(vm.names.c)}</span><small>Challenger</small></div><b>VS</b><div class="cg-who">${vm.tokens.o}<span>${esc(vm.names.o)}</span><small>Opponent</small></div></div>`;
  }
  function stakes(vm) {
    if (vm.mode === 'practice') return '';
    // the roller's stakes follow their roll multiplier (the opponent's bonus does not)
    const m = vm.boost || 1, x = (n) => money(n * m), tag = m > 1 ? ` <em class="cg-boost">×${m}</em>` : '';
    if (vm.stakes !== 'challenge') {
      const q = D.CHALLENGE.quiz[vm.stakes];
      return `<ul class="cg-stakes"><li><b>Correct${tag}</b><span>+${x(q.win)}</span></li><li><b>Wrong</b><span>${q.lose ? '−' + x(q.lose) : 'No change'}</span></li></ul>`;
    }
    const P = D.CHALLENGE;
    return `<ul class="cg-stakes">
      <li><b>${vm.duel ? 'Win the duel' : 'Complete it'}${tag}</b><span>Bank pays ${esc(vm.names.c)} ${x(P.win)}</span></li>
      <li><b>${vm.duel ? 'Lose the duel' : 'Fail it'}</b><span>${esc(vm.names.c)} pays ${x(P.lose)}${vm.duel ? `; bank pays ${esc(vm.names.o)} ${money(P.oppBonus)}` : ''}</span></li>
      ${vm.duel ? '<li><b>Tie</b><span>No money changes hands</span></li>' : ''}
      <li><b>Skip after seeing the card</b><span>${esc(vm.names.c)} pays ${x(P.skip)}</span></li></ul>`;
  }
  function waiting(vm, what) {
    return `<div class="thinking">${vm.actorToken || ''}<span>${esc(vm.actorName)} ${what || 'is choosing'}</span><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></div>`;
  }

  function offer(vm) {
    return `${header(vm)}<div class="cg-body">
      <div class="cg-art">${Art.scene(vm.card.art)}</div>
      ${versus(vm)}
      <p class="cg-rules">${esc(vm.card.text)}</p>
      ${stakes(vm)}
      ${vm.actorHuman
        ? `<div class="cg-actions">${btn('Play Challenge', 'data-cui="play"', 'btn-primary btn-lg')}${btn(`Pay ${money(D.CHALLENGE.skip * (vm.boost || 1))} to Skip`, 'data-cui="skip"', 'btn-lg')}</div>`
        : waiting(vm, 'is deciding whether to play')}
    </div>`;
  }
  function cover(vm) {
    return `${header(vm)}<div class="cg-body cg-cover">
      ${vm.actorToken}
      <h3>Pass the device to ${esc(vm.actorName)}</h3>
      <p>This choice is private. Everyone else, look away until both players lock in — then both choices are revealed together.</p>
      ${btn(`I’m ${esc(vm.actorName)} — show my choices`, 'data-cui="cover"', 'btn-primary btn-lg')}
    </div>`;
  }
  function result(vm) {
    const o = vm.outcome;
    const mine = vm.mode === 'practice' ? 'Practice' : '';
    const title = vm.stakes !== 'challenge' && vm.mode !== 'practice'
      ? (o === 'win' ? 'Correct!' : 'Not quite')
      : o === 'win' ? (vm.duel ? `${vm.names.c} wins the duel!` : 'Challenge complete!')
        : o === 'tie' ? 'It’s a tie'
          : vm.duel ? `${vm.names.o} wins the duel` : 'Challenge failed';
    const pays = (vm.payouts || []).map((x) => `<li class="${x.amount >= 0 ? 'up' : 'down'}">${esc(vm.playerName(x.pid))} ${x.amount >= 0 ? 'collects' : 'pays'} ${money(Math.abs(x.amount))}</li>`).join('');
    const moneyLine = vm.mode === 'practice' ? '<p class="muted">Practice round — no money changes hands.</p>'
      : pays ? `<ul class="cg-payouts">${pays}</ul>` : '<p class="muted">No money changes hands.</p>';
    let actions;
    if (vm.mode === 'practice') actions = `${btn('Practice again', 'data-cui="again"', 'btn-primary')}${btn('Done', 'data-cui="done"')}`;
    else if (vm.actorHuman) actions = btn('Return to the board', 'data-cui="close"', 'btn-primary btn-lg');
    else actions = waiting(vm, 'is heading back to the board');
    return `${header(vm)}<div class="cg-body">
      <div class="cg-result cg-${o}"><span class="cg-badge">${o === 'win' ? '✓' : o === 'tie' ? '=' : '✗'}</span><div><p class="eyebrow">${esc(mine || 'Result')}</p><h3>${esc(title)}</h3><p>${esc(vm.summary || '')}</p></div></div>
      ${moneyLine}
      <div class="cg-final">${game(vm, false)}</div>
      <div class="cg-actions">${actions}</div>
    </div>`;
  }

  function view(vm) {
    if (vm.stage === 'offer') return offer(vm);
    if (vm.stage === 'result') return result(vm);
    if (vm.needCover) return cover(vm);
    const live = vm.actorHuman;
    const quizRules = vm.mode === 'real' && vm.stakes !== 'challenge' ? `<p class="cg-rules">${esc(vm.card.text)}</p>` : '';
    return `${header(vm)}<div class="cg-body">
      ${versus(vm)}${quizRules}
      ${game(vm, live)}
      ${live ? '' : waiting(vm, vm.turn && vm.turn.kind === 'reveal' ? 'is revealing the result' : 'is choosing')}
    </div>`;
  }

  /* ---------- per-game panels ---------- */
  function game(vm, live) {
    switch (vm.game) {
      case 'casa': return casa(vm, live);
      case 'bowl': return bowl(vm, live);
      case 'climb': return climb(vm, live);
      case 'robot': return robot(vm, live);
      case 'commute': return commute(vm, live);
      case 'rps': return rps(vm, live);
      case 'seat': return seat(vm, live);
      case 'ticket': return ticket(vm, live);
      case 'art': return art(vm, live);
      case 'toss': return toss(vm, live);
      case 'testing': return testing(vm, live);
      case 'rad': return rad(vm, live);
      default: return '';
    }
  }

  // 1. CASA
  function casa(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const done = p.fix != null;
    const lines = g.lines.map((l, i) => {
      const chosen = p.line === i || (p.line == null && d.line === i);
      const cls = ['cg-line', chosen ? 'is-picked' : '', done && i === g.wrong ? 'is-wrong' : ''].join(' ');
      const attrs = live && p.line == null ? `data-cdraft="line" data-val="${i}"` : 'disabled';
      return `<button type="button" class="${cls}" ${attrs} aria-pressed="${chosen}"><span class="ln">${i + 1}</span><code>${esc(l)}</code>${done && i === g.wrong ? `<span class="fix">→ <code>${esc(g.fixes[g.correctFix])}</code></span>` : ''}</button>`;
    }).join('');
    let step = '';
    if (live && p.line == null) step = `<p class="cg-step">Step 1 · Tap the <b>first</b> incorrect line.</p><div class="cg-actions">${lockBtn('Confirm line', { type: 'line', line: d.line }, d.line != null)}</div>`;
    else if (live && p.fix == null) {
      step = `<p class="cg-step">Step 2 · Line ${p.line + 1} should read…</p><div class="cg-choices">${g.fixes.map((f, k) => `<button type="button" class="cg-choice ${d.fix === k ? 'is-picked' : ''}" data-cdraft="fix" data-val="${k}" aria-pressed="${d.fix === k}"><code>${esc(f)}</code></button>`).join('')}</div>
        <div class="cg-actions">${lockBtn('Submit correction', { type: 'fix', fix: d.fix }, d.fix != null)}</div>`;
    }
    const hint = p.hint ? `<p class="cg-hint"><b>Tutor hint:</b> ${esc(g.hint)}</p>` : live && !done ? `<div class="cg-actions">${btn('Ask the tutor for a hint (1 free)', `data-cmove='${J({ type: 'hint' })}'`, 'btn-small')}</div>` : '';
    return `<div class="cg-casa"><div class="cg-board"><p class="cg-topic">${esc(g.topic)} · ${esc(g.prompt)}</p>${lines}</div>${hint}${step}</div>`;
  }

  // 2. Bowl-Off
  function laneSVG(standing, fallenNow, fallenBefore, path) {
    const px = (x) => 50 + x * 13, py = (y) => 74 - y * 12;
    const pins = Ch.PINS.map(([x, y], i) => {
      if (standing.includes(i)) return `<g class="pin"><ellipse cx="${px(x)}" cy="${py(y) + 3}" rx="3.6" ry="1.6" fill="rgba(0,0,0,.25)"/><rect x="${px(x) - 2.6}" y="${py(y) - 8}" width="5.2" height="11" rx="2.6" fill="#fff" stroke="#555" stroke-width=".6"/><rect x="${px(x) - 2.6}" y="${py(y) - 5}" width="5.2" height="1.6" fill="#c8102e"/></g>`;
      const now = fallenNow.includes(i);
      if (!now && !fallenBefore.includes(i)) return '';
      const tilt = (i % 2 ? 1 : -1) * (now ? 72 : 84);
      return `<g class="pin-down ${now ? 'is-falling' : ''}" transform="rotate(${tilt} ${px(x)} ${py(y) + 3})"><rect class="pin-body" style="--from:${-tilt}deg" x="${px(x) - 2.6}" y="${py(y) - 8}" width="5.2" height="11" rx="2.6" fill="#ddd" stroke="#888" stroke-width=".6"/></g>`;
    }).join('');
    const ball = path != null ? `<path d="M${px(path)} 132 L${px(path)} 26" stroke="#1f5fbf" stroke-width="1.2" stroke-dasharray="3 3"/><circle class="ball" cx="${px(path)}" cy="120" r="4.5" fill="#1f5fbf"/>` : '';
    return `<svg viewBox="0 0 100 140" class="cg-lane" aria-hidden="true"><rect x="16" y="0" width="68" height="140" fill="#e4c38c"/><rect x="16" y="0" width="5" height="140" fill="#b78a52"/><rect x="79" y="0" width="5" height="140" fill="#b78a52"/>${[0, 1, 2, 3, 4, 5, 6].map((k) => `<path d="M${24 + k * 8.6} 104 l-2 8 h4z" fill="#8a5a3c"/>`).join('')}${ball}${pins}</svg>`;
  }
  function bowl(vm, live) {
    const g = vm.puzzle, p = vm.progress, t = vm.turn, d = vm.draft;
    const reveal = t && t.kind === 'reveal';
    // Only revealed rounds (a prefix of the shots) are drawn, plus the round being revealed now.
    const visible = { rounds: p.rounds.filter((rd, n) => rd.revealed || (reveal && n === t.round)) };
    const lanes = ['challenger', 'opponent'].map((role) => {
      const f = Ch.bowlFrame(g, visible, role);
      const last = f.shots[f.shots.length - 1];
      const before = f.shots.slice(0, -1).flatMap((s) => s.down);
      const standing = last ? last.standing : Ch.PINS.map((_, i) => i);
      const nm = role === 'challenger' ? vm.names.c : vm.names.o;
      const fresh = reveal ? 'is-new' : '';
      return `<figure class="cg-lanebox ${fresh}">${laneSVG(standing, reveal ? (last ? last.down : []) : [], reveal ? before : f.shots.flatMap((s) => s.down), last ? last.path : null)}<figcaption><b>${esc(nm)}</b> ${f.pins} pin${f.pins === 1 ? '' : 's'}${f.strike ? ' · STRIKE' : ''}${f.shots.length > 1 ? ' · 2 shots' : ''}</figcaption></figure>`;
    }).join('');
    let ctl = '';
    if (live && t && t.kind === 'choose') {
      const shotNo = t.round + 1;
      ctl = `<p class="cg-step"><b>${esc(vm.actorName)}</b>, shot ${shotNo}${shotNo === 2 ? ' (pick up the spare)' : ''}: choose aim and power.</p>
        <div class="cg-seg" role="group" aria-label="Aim">${AIM_NAMES.map((n, k) => `<button type="button" class="${d.aim === k ? 'is-picked' : ''}" data-cdraft="aim" data-val="${k}" aria-pressed="${d.aim === k}">${n}</button>`).join('')}</div>
        <div class="cg-seg" role="group" aria-label="Power">${POWER_NAMES.map((n, k) => `<button type="button" class="${d.power === k ? 'is-picked' : ''}" data-cdraft="power" data-val="${k}" aria-pressed="${d.power === k}">${n}</button>`).join('')}</div>
        <p class="muted cg-note">Center hits the head pin; harder throws scatter more pins but drift farther off line.</p>
        <div class="cg-actions">${lockBtn('Lock in shot', { aim: d.aim, power: d.power }, d.aim != null && d.power != null)}</div>`;
    } else if (live && reveal) {
      ctl = `<p class="cg-step">Both shots are in — here’s how they rolled.</p><div class="cg-actions">${lockBtn('Continue', { type: 'reveal' }, true)}</div>`;
    }
    return `<div class="cg-bowl"><div class="cg-lanes">${lanes}</div>${ctl}</div>`;
  }

  // 3. Climb
  function climb(vm, live) {
    const g = vm.puzzle, p = vm.progress;
    const H = Ch.CLIMB.H, W = Ch.CLIMB.W, route = Ch.HOLDS[g.route];
    const next = Ch.climbNext(g, p);
    let cells = '';
    for (let r = H - 1; r >= 0; r--) {
      for (let c = 0; c < W; c++) {
        const h = Ch.HOLDS[g.grid[r][c]];
        const visitedAt = p.visited.findIndex(([a, b]) => a === r && b === c);
        const here = p.at && p.at[0] === r && p.at[1] === c;
        let move = null;
        if (live && !p.at && r === 0 && g.grid[r][c] === g.route) move = { type: 'start', c };
        if (live && p.at && next.some(([a, b]) => a === r && b === c)) move = { type: 'move', r, c };
        const cls = ['cg-hold', `h-${h.k}`, g.grid[r][c] === g.route ? 'is-route' : '', move ? 'is-reach' : '', visitedAt >= 0 ? 'is-used' : '', here ? 'is-here' : ''].join(' ');
        cells += `<button type="button" class="${cls}" ${move ? `data-cmove='${J(move)}'` : 'disabled'} aria-label="Row ${r + 1}, column ${c + 1}: ${h.name}${here ? ', you are here' : ''}"><span aria-hidden="true">${h.ch}</span>${visitedAt >= 0 ? `<small>${visitedAt === 0 ? 'S' : visitedAt}</small>` : ''}${here ? '<i class="climber" aria-hidden="true"></i>' : ''}</button>`;
      }
    }
    const msg = !p.at ? `Pick a starting <b>${route.ch} ${route.name}</b> hold on the bottom row.` : p.status === 'climbing' ? `Move to a neighboring <b>${route.ch} ${route.name}</b> hold (any direction, including diagonals).` : '';
    return `<div class="cg-climb"><div class="cg-wallhead"><span class="cg-routetag">Your route: <b>${route.ch} ${route.name}</b></span><span>Moves ${p.moves} / ${Ch.CLIMB.MAX}</span><span>Top row = finish</span></div>
      <div class="cg-wall" style="--w:${W}">${cells}</div>${live && msg ? `<p class="cg-step">${msg}</p>` : ''}</div>`;
  }

  // 4. Robot
  function robot(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const path = p.path || d.path || [g.start];
    const used = path.slice(1).reduce((n, [r, c]) => n + Ch.tileCost(g.grid[r][c]), 0);
    const end = path[path.length - 1];
    const atGoal = end[0] === g.goal[0] && end[1] === g.goal[1];
    let cells = '';
    for (let r = 0; r < Ch.ROBOT.R; r++) for (let c = 0; c < Ch.ROBOT.C; c++) {
      const t = g.grid[r][c];
      const k = path.findIndex(([a, b]) => a === r && b === c);
      const isS = r === g.start[0] && c === g.start[1], isG = r === g.goal[0] && c === g.goal[1];
      const adj = Math.abs(end[0] - r) + Math.abs(end[1] - c) === 1 && t !== '#' && k < 0 && !atGoal;
      const can = live && !p.path && (adj || (k > 0));
      const label = isS ? `Pickup: ${g.pickup}` : isG ? `Drop-off: ${g.dest}` : t === '#' ? 'Blocked' : t === '~' ? 'Grassy ramp, costs 2' : 'Sidewalk, costs 1';
      cells += `<button type="button" class="cg-cell t-${t === '#' ? 'block' : t === '~' ? 'ramp' : 'walk'} ${k >= 0 ? 'on-path' : ''} ${adj && live && !p.path ? 'is-reach' : ''} ${isS ? 'is-start' : ''} ${isG ? 'is-goal' : ''}" ${can ? `data-cdraft="robot" data-val='${J([r, c])}'` : 'disabled'} aria-label="${esc(label)}${k >= 0 ? `, step ${k}` : ''}">
        ${isS ? '<b>P</b>' : isG ? '<b>H</b>' : t === '#' ? '✕' : t === '~' ? '≈' : ''}${k > 0 && !isG ? `<small>${k}</small>` : ''}</button>`;
    }
    const left = g.battery - used;
    const bar = `<div class="cg-battery ${left < 0 ? 'is-out' : ''}" role="img" aria-label="Battery ${Math.max(0, left)} of ${g.battery}"><span style="width:${Math.max(0, Math.min(100, (left / g.battery) * 100))}%"></span></div>`;
    const robotDot = p.path ? `<i class="cg-robot" aria-hidden="true" data-path='${J(p.path)}'></i>` : '';
    return `<div class="cg-robotgame"><div class="cg-wallhead"><span>Pickup <b>P</b> ${esc(g.pickup)} → <b>H</b> ${esc(g.dest)}</span><span>Battery budget <b>${g.battery}</b></span></div>
      <div class="cg-legend"><span><i class="lg walk"></i>Sidewalk · 1</span><span><i class="lg ramp">≈</i>Grassy ramp · 2</span><span><i class="lg block">✕</i>Blocked</span></div>
      <div class="cg-map" style="--w:${Ch.ROBOT.C}">${cells}${robotDot}</div>
      <div class="cg-batteryrow">${bar}<span>Used <b>${used}</b> · Left <b>${left}</b></span></div>
      ${live && !p.path ? `<p class="cg-step">Tap neighboring squares to draw the route. Tap a step on the route to back up to it.</p>
        <div class="cg-actions">${btn('Clear route', 'data-cdraft="robot" data-val="null"', 'btn-small')}${lockBtn(atGoal ? `Send the robot (${used} battery)` : 'Reach the residence hall first', { type: 'commit', path }, atGoal)}</div>` : ''}</div>`;
  }

  // 5. Commute
  function commute(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const picked = p.pick != null ? p.pick : d.pick;
    const max = Math.max(...g.options.map((o) => o.total));
    const tracker = `<svg viewBox="0 0 300 70" class="cg-tracker" role="img" aria-label="Stylized Cougar Line tracker">
      <rect x="0" y="0" width="300" height="70" rx="8" fill="#1c1917"/><text x="10" y="16" font-size="10" fill="#f6be00" font-family="Barlow, sans-serif" font-weight="700">COUGAR LINE · LIVE (stylized)</text>
      <path d="M20 44 H280" stroke="#c8102e" stroke-width="4"/>${[[20, 'Garage'], [130, 'Plaza stop'], [280, 'PGH']].map(([x, n]) => `<circle cx="${x}" cy="44" r="6" fill="#fff" stroke="#c8102e" stroke-width="3"/><text x="${x}" y="64" text-anchor="${x === 20 ? 'start' : x === 280 ? 'end' : 'middle'}" font-size="8.5" fill="#fff" font-family="Barlow, sans-serif">${esc(n)}</text>`).join('')}
      ${g.options.filter((o) => o.kind === 'ride').map((o) => `<g><rect x="${o.stop === 'Garage stop' ? 40 : 150}" y="27" width="34" height="11" rx="3" fill="#f6be00"/><text x="${o.stop === 'Garage stop' ? 57 : 167}" y="35.5" text-anchor="middle" font-size="7.5" font-family="Barlow, sans-serif" font-weight="700">${o.wait} min</text></g>`).join('')}</svg>`;
    const cards = g.options.map((o, k) => {
      const seg = (n, cls, lbl) => (n ? `<span class="cg-segbar ${cls}" style="flex:${n}" title="${lbl} ${n} min">${lbl} ${n}</span>` : '');
      const res = p.pick != null ? (k === g.best ? ' is-best' : k === p.pick ? ' is-wrong' : '') : '';
      return `<button type="button" class="cg-route${picked === k ? ' is-picked' : ''}${res}" ${live && p.pick == null ? `data-cdraft="pick" data-val="${k}"` : 'disabled'} aria-pressed="${picked === k}">
        <b>${esc(o.name)}</b><span class="cg-bars" style="width:${(o.total / max) * 100}%">${seg(o.walk, 'walk', 'Walk')}${seg(o.wait, 'wait', 'Wait')}${seg(o.ride, 'ride', 'Ride')}</span>
        <small>Walk ${o.walk} · Wait ${o.wait} · Ride ${o.ride} min${p.pick != null ? ` · arrives ${o.arriveText}` : ''}</small></button>`;
    }).join('');
    return `<div class="cg-commute"><p class="cg-step">It’s <b>${g.nowText}</b> at <b>${esc(g.garage)}</b>. Class in PGH starts at ${g.classAt}. Which route arrives first?</p>${tracker}<div class="cg-routes">${cards}</div>
      ${live && p.pick == null ? `<div class="cg-actions">${lockBtn('Take this route', { type: 'pick', pick: d.pick }, d.pick != null)}</div>` : ''}</div>`;
  }

  // 6. Shasta Showdown
  function rps(vm, live) {
    const p = vm.progress, t = vm.turn;
    const revealed = p.rounds.filter((r) => r.revealed || (t && t.kind === 'reveal' && r === p.rounds[t.round]));
    const s = Ch.rpsScore({ rounds: revealed });
    const hist = revealed.map((r, n) => {
      const w = Ch.beats(r.c, r.o) ? 'c' : Ch.beats(r.o, r.c) ? 'o' : '';
      return `<li class="${n === revealed.length - 1 && t && t.kind === 'reveal' ? 'is-new' : ''}"><span>Throw ${n + 1}</span><span class="${w === 'c' ? 'win' : ''}">${THROW_ICON[r.c]}${r.c}</span><span class="${w === 'o' ? 'win' : ''}">${THROW_ICON[r.o]}${r.o}</span><span>${w ? `${esc(w === 'c' ? vm.names.c : vm.names.o)} scores` : 'Tie — no point'}</span></li>`;
    }).join('');
    let ctl = '';
    if (live && t && t.kind === 'choose') ctl = `<p class="cg-step"><b>${esc(vm.actorName)}</b>, throw ${t.round + 1} of up to 5. Pick one — it locks in right away.</p><div class="cg-throws">${Ch.THROWS.map((x) => `<button type="button" class="cg-throw" data-cmove='${J({ throw: x })}'>${THROW_ICON[x]}<span>${x}</span></button>`).join('')}</div>`;
    else if (live && t && t.kind === 'reveal') ctl = `<div class="cg-actions">${lockBtn('Continue', { type: 'reveal' }, true)}</div>`;
    return `<div class="cg-rps"><div class="cg-score"><span>${esc(vm.names.c)} <b>${s.c}</b></span><span>First to 2 · max 5 throws</span><span><b>${s.o}</b> ${esc(vm.names.o)}</span></div>${hist ? `<ol class="cg-hist">${hist}</ol>` : ''}${ctl}</div>`;
  }

  // 7. Quiet seat
  function seat(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const picked = p.pick != null ? p.pick : d.pick;
    const cells = g.carrels.map((c) => {
      const res = p.pick != null ? (c.id === g.answer ? ' is-best' : c.id === p.pick ? ' is-wrong' : '') : '';
      return `<button type="button" class="cg-carrel z-${c.zone.toLowerCase()}${picked === c.id ? ' is-picked' : ''}${res}" ${live && p.pick == null ? `data-cdraft="pick" data-val="${c.id}"` : 'disabled'} aria-pressed="${picked === c.id}">
        <b>${c.label}</b><span class="zone">${c.zone} Zone</span><span>${c.outlet ? '⚡ Outlet' : 'No outlet'}</span><span>${c.occupied ? '● Taken' : '○ Open'}</span>${c.window ? '<span class="win">▯ Window</span>' : ''}</button>`;
    }).join('');
    return `<div class="cg-seat"><p class="cg-step">M.D. Anderson Library, ${esc(g.floor)} (stylized map). Find the one carrel that matches every clue:</p>
      <ul class="cg-clues">${g.clues.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ul>
      <div class="cg-carrels">${cells}</div>${live && p.pick == null ? `<div class="cg-actions">${lockBtn('Sit here', { type: 'pick', pick: d.pick }, d.pick != null)}</div>` : ''}</div>`;
  }

  // 8. Ticket
  function ticket(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const gate = p.gate != null ? p.gate : d.gate, st = p.seat || d.seat;
    const sec = (n, x, y) => `<g><rect x="${x}" y="${y}" width="34" height="18" rx="3" fill="${n === g.section ? '#f6be00' : '#e7dccb'}" stroke="#8a7a62"/><text x="${x + 17}" y="${y + 12.5}" text-anchor="middle" font-size="9" font-family="Barlow, sans-serif" font-weight="700">${n}</text></g>`;
    const pos = { North: [[78, 14], [116, 14], [154, 14]], East: [[214, 48], [214, 72], [214, 96]], South: [[154, 132], [116, 132], [78, 132]], West: [[18, 96], [18, 72], [18, 48]] };
    const gatePos = { North: [133, 4], East: [262, 84], South: [133, 164], West: [4, 84] };
    const map = `<svg viewBox="-12 -10 294 192" class="cg-arena" role="img" aria-label="Mock arena map with sections and gates"><rect x="60" y="40" width="148" height="86" rx="12" fill="#d8b47a"/><rect x="90" y="62" width="88" height="42" fill="none" stroke="#fff" stroke-width="2"/><circle cx="134" cy="83" r="9" fill="none" stroke="#fff" stroke-width="2"/>
      ${g.gates.map((gt) => gt.sections.map((n, k) => sec(n, pos[gt.side][k][0], pos[gt.side][k][1])).join('')).join('')}
      ${g.gates.map((gt) => `<g><circle cx="${gatePos[gt.side][0]}" cy="${gatePos[gt.side][1]}" r="9" fill="#c8102e"/><text x="${gatePos[gt.side][0]}" y="${gatePos[gt.side][1] + 3.5}" text-anchor="middle" font-size="10" fill="#fff" font-family="Barlow, sans-serif" font-weight="800">${gt.letter}</text></g>`).join('')}</svg>`;
    const gates = g.gates.map((gt, k) => {
      const res = p.gate != null ? (k === g.gate ? ' is-best' : k === p.gate ? ' is-wrong' : '') : '';
      return `<button type="button" class="${gate === k ? 'is-picked' : ''}${res}" ${live && p.gate == null ? `data-cdraft="gate" data-val="${k}"` : 'disabled'} aria-pressed="${gate === k}">Gate ${gt.letter} · ${gt.side} side</button>`;
    }).join('');
    const seats = g.rows.map((rw, r) => `<div class="cg-seatrow"><span>${rw}</span>${g.taken[r].map((tk, s) => {
      const isPick = st && st[0] === r && st[1] === s;
      const res = p.seat ? (r === g.row && s === g.seat ? ' is-best' : isPick ? ' is-wrong' : '') : '';
      return `<button type="button" class="cg-st${tk ? ' is-taken' : ''}${isPick ? ' is-picked' : ''}${res}" ${live && !p.seat && !tk ? `data-cdraft="seat" data-val='${J([r, s])}'` : 'disabled'} aria-label="Row ${rw} seat ${s + 1}${tk ? ', taken' : ', open'}">${tk ? '✕' : s + 1}</button>`;
    }).join('')}</div>`).join('');
    return `<div class="cg-ticket"><div class="cg-tix"><span class="eyebrow">Mock ticket · ${esc(g.game)}</span><b>Fertitta Center · Student Section</b>
        <dl><div><dt>Section</dt><dd>${g.section}</dd></div><div><dt>Row</dt><dd>${g.rows[g.row]}</dd></div><div><dt>Seat</dt><dd>Lowest-numbered open seat in your row</dd></div><div><dt>Entry</dt><dd>Use the gate on the same side as your section</dd></div></dl></div>
      <div class="cg-tixgrid"><div>${map}<div class="cg-seg cg-gates" role="group" aria-label="Entrance">${gates}</div></div>
      <div><p class="cg-step">Section ${g.section} seating (court at the bottom) · ✕ = taken</p><div class="cg-seatmap">${seats}</div></div></div>
      ${live && p.gate == null ? `<div class="cg-actions">${lockBtn('Scan ticket', { type: 'submit', gate, seat: st }, gate != null && !!st)}</div>` : ''}<p class="muted cg-note">Mock layout for the game — not the real Fertitta Center seating chart.</p></div>`;
  }

  // 9. Art hunt
  function art(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const w = g.works[g.target], picked = p.pick != null ? p.pick : d.pick;
    const vb = `${g.crop.x} ${g.crop.y} ${g.crop.w} ${g.crop.h}`;
    const opts = g.options.map((k, i) => {
      const a = g.works[k];
      const res = p.pick != null ? (i === g.answer ? ' is-best' : i === p.pick ? ' is-wrong' : '') : '';
      return `<button type="button" class="cg-artopt${picked === i ? ' is-picked' : ''}${res}" ${live && p.pick == null ? `data-cdraft="pick" data-val="${i}"` : 'disabled'} aria-pressed="${picked === i}">${Art.artwork(a.k)}<b>${esc(a.title)}</b>${p.pick != null ? `<small>${esc(a.artist)}</small>` : ''}</button>`;
    }).join('');
    return `<div class="cg-art"><div class="cg-closeup"><div class="cg-zoom">${Art.artwork(w.k, vb)}</div><div><p class="cg-step">Which full artwork is this close-up from?</p>
      <ul class="cg-clues"><li><b>Shape:</b> ${esc(w.shape)}</li><li><b>Pattern:</b> ${esc(w.pattern)}</li></ul></div></div>
      <div class="cg-artopts">${opts}</div>${live && p.pick == null ? `<div class="cg-actions">${lockBtn('That’s the one', { type: 'pick', pick: d.pick }, d.pick != null)}</div>` : ''}
      <p class="muted cg-note">Stylized impressions. Only Double Physichromie is a real campus work; the others are game originals.</p></div>`;
  }

  // 10. Ring toss
  function boothSVG(g, aim, throwsShown) {
    const lx = (l) => 14 + l * 18, py = (pw) => 112 - pw * 18;
    const pegs = g.targets.map((t, k) => `<g><rect x="${lx(t.lane) - 1.5}" y="${py(t.power) - 2}" width="3" height="10" fill="#5b3a29"/><ellipse cx="${lx(t.lane)}" cy="${py(t.power) - 2}" rx="6" ry="2.2" fill="none" stroke="${['#1d8a4e', '#1f5fbf', '#c8102e'][k]}" stroke-width="1.6"/><text x="${t.lane >= 3 ? lx(t.lane) - 8 : lx(t.lane) + 8}" text-anchor="${t.lane >= 3 ? 'end' : 'start'}" y="${py(t.power) + 4}" font-size="6.5" font-family="Barlow, sans-serif" font-weight="700">${['Near', 'Mid', 'Far'][k]} · ${t.points}</text></g>`).join('');
    const rows = [1, 2, 3, 4, 5].map((pw) => `<path d="M8 ${py(pw)} H100" stroke="rgba(0,0,0,.12)" stroke-dasharray="2 2"/><text x="2" y="${py(pw) + 2}" font-size="6" font-family="Barlow, sans-serif">${pw}</text>`).join('');
    const lanes = [0, 1, 2, 3, 4].map((l) => `<text x="${lx(l)}" y="122" text-anchor="middle" font-size="6" font-family="Barlow, sans-serif">${'ABCDE'[l]}</text>`).join('');
    const marks = (throwsShown || []).map((x) => `<g class="cg-ringmark ${x.hit ? 'hit' : 'miss'}"><circle cx="${lx(x.lane)}" cy="${py(x.power) - 2}" r="5" fill="none" stroke="${x.color}" stroke-width="1.8" stroke-dasharray="${x.hit ? '0' : '2 1.4'}"/></g>`).join('');
    const aimMark = aim && aim.lane != null && aim.power != null ? `<g><path d="M${lx(aim.lane) - 5} ${py(aim.power) - 2} h10 M${lx(aim.lane)} ${py(aim.power) - 7} v10" stroke="#1c1917" stroke-width="1.2"/></g>` : '';
    return `<svg viewBox="0 0 110 126" class="cg-booth" role="img" aria-label="Ring toss booth: lanes A to E, throw strength 1 to 5"><rect x="8" y="10" width="94" height="104" fill="#f3e2c2"/>${rows}${lanes}${pegs}${marks}${aimMark}</svg>`;
  }
  function toss(vm, live) {
    const g = vm.puzzle, p = vm.progress, t = vm.turn, d = vm.draft;
    const rev = (rd, n) => rd.revealed || (t && t.kind === 'reveal' && n === t.round);
    const shown = [];
    p.rounds.forEach((rd, n) => {
      if (!rev(rd, n)) return;
      if (rd.c) shown.push(Object.assign({ color: '#c8102e' }, rd.c, Ch.tossResult(g, 'challenger', n, rd.c)));
      if (rd.o) shown.push(Object.assign({ color: '#1f5fbf' }, rd.o, Ch.tossResult(g, 'opponent', n, rd.o)));
    });
    const sumFor = (role) => p.rounds.reduce((n, rd, i) => n + (rev(rd, i) && rd[role === 'challenger' ? 'c' : 'o'] ? Ch.tossResult(g, role, i, rd[role === 'challenger' ? 'c' : 'o']).points : 0), 0);
    let ctl = '';
    if (live && t && t.kind === 'choose') {
      ctl = `<p class="cg-step"><b>${esc(vm.actorName)}</b>, throw ${t.round + 1} of 3. Pick a peg, then aim: lane (A–E) and strength (1–5, the row the peg stands on).</p>
        <div class="cg-seg" role="group" aria-label="Target">${g.targets.map((x, k) => `<button type="button" class="${d.target === k ? 'is-picked' : ''}" data-cdraft="target" data-val="${k}" aria-pressed="${d.target === k}">${['Near', 'Mid', 'Far'][k]} peg · ${x.points} pt</button>`).join('')}</div>
        <div class="cg-seg" role="group" aria-label="Lane">${[0, 1, 2, 3, 4].map((l) => `<button type="button" class="${d.lane === l ? 'is-picked' : ''}" data-cdraft="lane" data-val="${l}" aria-pressed="${d.lane === l}">Lane ${'ABCDE'[l]}</button>`).join('')}</div>
        <div class="cg-seg" role="group" aria-label="Strength">${[1, 2, 3, 4, 5].map((s) => `<button type="button" class="${d.power === s ? 'is-picked' : ''}" data-cdraft="power" data-val="${s}" aria-pressed="${d.power === s}">Strength ${s}</button>`).join('')}</div>
        <div class="cg-actions">${lockBtn('Throw', { target: d.target, lane: d.lane, power: d.power }, d.target != null && d.lane != null && d.power != null)}</div>`;
    } else if (live && t && t.kind === 'reveal') ctl = `<p class="cg-step">Both throws are in — solid rings are ringers.</p><div class="cg-actions">${lockBtn('Continue', { type: 'reveal' }, true)}</div>`;
    return `<div class="cg-toss"><div class="cg-score"><span><i class="sw" style="background:#c8102e"></i>${esc(vm.names.c)} <b>${sumFor('challenger')}</b></span><span>3 throws each · same booth</span><span><b>${sumFor('opponent')}</b> ${esc(vm.names.o)} <i class="sw" style="background:#1f5fbf"></i></span></div>
      <div class="cg-tossgrid">${boothSVG(g, live && t && t.kind === 'choose' ? d : null, shown)}<div>${ctl || '<p class="muted">Solid ring = ringer · dashed = miss.</p>'}</div></div></div>`;
  }

  // Quiz cards
  function quizOptions(vm, live) {
    const g = vm.puzzle, p = vm.progress, d = vm.draft;
    const picked = p.pick != null ? p.pick : d.pick;
    return `<div class="cg-choices">${g.options.map((o, k) => {
      const res = p.pick != null ? (k === g.answer ? ' is-best' : k === p.pick ? ' is-wrong' : '') : '';
      return `<button type="button" class="cg-choice${picked === k ? ' is-picked' : ''}${res}" ${live && p.pick == null ? `data-cdraft="pick" data-val="${k}"` : 'disabled'} aria-pressed="${picked === k}">${esc(o)}</button>`;
    }).join('')}</div>${live && p.pick == null ? `<div class="cg-actions">${lockBtn('Lock in answer', { type: 'pick', pick: d.pick }, d.pick != null)}</div>` : ''}${p.pick != null ? `<p class="cg-explain">${esc(g.explain)}</p>` : ''}`;
  }
  function testing(vm, live) {
    const g = vm.puzzle;
    return `<div class="cg-quiz"><div class="cg-art">${Art.scene('testing')}</div><div class="cg-appt"><span class="eyebrow">Mock CASA appointments · this week</span>
      ${g.appointment.map((a) => `<div class="cg-apptrow${a.exam ? ' is-exam' : ''}"><b>${esc(a.what)}</b><span>${esc(a.when)}</span><span>${esc(a.where)}</span></div>`).join('')}</div>
      <p class="cg-step">${esc(g.question)}</p>${quizOptions(vm, live)}</div>`;
  }
  function rad(vm, live) {
    const g = vm.puzzle;
    return `<div class="cg-quiz"><div class="cg-art">${Art.scene('satellite')}</div><p class="cg-step">${esc(g.question)}</p>${quizOptions(vm, live)}</div>`;
  }

  /* ---------- draft updates ---------- */
  function updateDraft(vm, key, val) {
    const d = Object.assign({}, vm.draft);
    if (key === 'robot') {
      const g = vm.puzzle;
      let path = (d.path || [g.start]).slice();
      if (val == null) path = [g.start];
      else {
        const k = path.findIndex(([a, b]) => a === val[0] && b === val[1]);
        if (k >= 0) path = path.slice(0, k + 1);
        else path.push(val);
      }
      d.path = path;
      return d;
    }
    d[key] = val;
    return d;
  }

  /** Animate the robot along its committed route (result screen). */
  function animateRobot(root, reduced) {
    const dot = root.querySelector('.cg-robot');
    if (!dot) return;
    const path = JSON.parse(dot.dataset.path);
    const map = root.querySelector('.cg-map');
    const cells = map.querySelectorAll('.cg-cell');
    const cols = Ch.ROBOT.C;
    const place = (r, c) => { const el = cells[r * cols + c]; dot.style.left = el.offsetLeft + el.offsetWidth / 2 + 'px'; dot.style.top = el.offsetTop + el.offsetHeight / 2 + 'px'; };
    if (reduced) { const e = path[path.length - 1]; place(e[0], e[1]); return; }
    let k = 0;
    place(path[0][0], path[0][1]);
    const timer = setInterval(() => { k++; if (k >= path.length || !dot.isConnected) { clearInterval(timer); return; } place(path[k][0], path[k][1]); }, 260);
  }

  window.CoogChallengeUI = { view, updateDraft, animateRobot };
})();
