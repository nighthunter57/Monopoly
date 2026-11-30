/* Coog Estates — browser UI. Renders engine state, handles input, saves after every action. */
(function () {
  'use strict';
  const D = window.CoogData, E = window.CoogEngine, Bot = window.CoogBot, R = D.RULES, Scene = window.CoogScene;
  const Ch = window.CoogChallenges, CUI = window.CoogChallengeUI, Art = window.CoogArt;
  const SAVE_KEY = 'coog-estates.save.v1';
  const PREF_KEY = 'coog-estates.prefs.v1';
  const BOT_DELAY = { relaxed: 1200, normal: 650, fast: 140 };
  const STEP_MS = { relaxed: 260, normal: 200, fast: 90 };
  const DICE_MS = { relaxed: 1400, normal: 1150, fast: 620 };
  const ZOOMS = [1, 1.35, 1.75, 2.25, 3];
  const money = E.money;

  /* ---------- state ---------- */
  let state = null;
  const World = window.CoogWorld, Sound = window.CoogSound;
  const storedPrefs = readJSON(PREF_KEY);
  // First launch honors the device's reduced-motion setting; after that the in-game toggle wins.
  let prefs = Object.assign({
    speed: 'normal', reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, players: null, mode: 'classic', rounds: 12,
    view: '3d', muted: false,
  }, storedPrefs || {});
  if (prefs.view !== '2d') prefs.view = '3d';
  if (prefs.view === '3d' && !(World && World.available)) prefs.view = '2d';
  let skipAnim = false;
  let busy = false;
  let botTimer = null;
  let displayPos = [];
  let zoom = 1;
  let boardFocus = 0;
  let spaceFilter = 'all';
  let reviewingBoard = false;   // viewing the final board after the game ended
  let rolling = false;
  let online = null;
  let onlineRoom;
  const linkRooms = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  // The primary button slot changes meaning between actions (Roll → Buy → End turn). Ignore
  // activations that arrive right after it changes, so a double-click or a held key can't
  // trigger the next decision by accident.
  let actionsSig = '';
  let actionsChangedAt = 0;
  const ACTION_GUARD_MS = 400;
  const actionsSettled = () => performance.now() - actionsChangedAt >= ACTION_GUARD_MS;

  /* ---------- helpers ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wait = (ms) => new Promise((r) => { if (skipAnim) r(); else { const id = setTimeout(r, ms); skipWaiters.add(() => { clearTimeout(id); r(); }); } });
  const skipWaiters = new Set();
  const sp = (i) => D.SPACES[i];
  const grp = (i) => (sp(i).group ? D.GROUPS[sp(i).group] : null);
  const isDesktop = () => matchMedia('(min-width: 980px)').matches;
  const reducedMotion = () => !!prefs.reduceMotion;
  const use3D = () => !!(World && World.available && prefs.view === '3d');
  const player = (pid) => state.players[pid];
  const pstyle = (p) => D.PLAYER_STYLES[p.style];
  const initial = (p) => (p.name.trim()[0] || '?').toUpperCase();
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('s') ? 'es' : 's'}`;

  function readJSON(k) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function savePrefs() { writeJSON(PREF_KEY, prefs); applyMotionPref(); if (World && World.available) World.setReduced(reducedMotion()); }
  // ?demo — a spectator game of four computer players that never touches the saved game
  const DEMO = /[?&]demo\b/.test(location.search);
  function saveGame() {
    if (DEMO || online) return;
    if (state && !writeJSON(SAVE_KEY, { savedAt: Date.now(), state })) toast('Could not save — browser storage is unavailable.');
  }
  function loadSave() {
    const o = readJSON(SAVE_KEY);
    if (o && o.state) E.migrate(o.state);
    return o && E.isValidSave(o.state) ? o : null;
  }
  function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }
  function applyMotionPref() { document.documentElement.classList.toggle('reduce-motion', !!prefs.reduceMotion); }

  /* ---------- icons ---------- */
  const SHAPES = {
    circle: '<circle cx="12" cy="12" r="10.6"/>',
    square: '<rect x="1.6" y="1.6" width="20.8" height="20.8" rx="3.6"/>',
    diamond: '<path d="M12 .6 23.4 12 12 23.4.6 12z"/>',
    hexagon: '<path d="M6.2 1.4h11.6L23.5 12l-5.7 10.6H6.2L.5 12z"/>',
    shield: '<path d="M12 .8 22.4 4.4v7.4c0 5.7-4.3 9.8-10.4 11.4C5.9 21.6 1.6 17.5 1.6 11.8V4.4z"/>',
    triangle: '<path d="M12 .8 23.6 22.4H.4z"/>',
  };
  function tokenSVG(p, cls) {
    const st = pstyle(p);
    const tri = st.shape === 'triangle';
    return `<svg class="token ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="${st.color}" stroke="#fff" stroke-width="1.5">${SHAPES[st.shape]}</g><text x="12" y="${tri ? 18.5 : 16}" text-anchor="middle" font-size="${tri ? 9 : 11}" font-weight="700" fill="#fff">${esc(initial(p))}</text></svg>`;
  }
  const ICONS = {
    bus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 10h16M8 21v-4M16 21v-4"/><circle cx="8" cy="13.5" r=".6" fill="currentColor"/><circle cx="16" cy="13.5" r=".6" fill="currentColor"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
    wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>',
    buzz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 4h16v12H9l-5 4z"/><path d="M12 8v3M12 13.5v.01" stroke-linecap="round"/></svg>',
    fund: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/></svg>',
    tax: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h9l4 4v16H6z"/><path d="M9 11h7M9 15h7M9 7h3"/></svg>',
    ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/></svg>',
    tree: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3 5 13h4l-3 5h12l-3-5h4z"/><path d="M12 18v4"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 9h18v4H3zM5 13h14v8H5zM12 9v12"/><path d="M12 9c-2-4-7-4-6-1 .6 1.6 6 1 6 1zm0 0c2-4 7-4 6-1-.6 1.6-6 1-6 1z"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4M10 6l-6 6 6 6"/></svg>',
  };
  function spaceIcon(s) {
    switch (s.type) {
      case 'transit': return ICONS.bus;
      case 'utility': return s.i === 13 ? ICONS.bolt : ICONS.wifi;
      case 'card': return s.deck === 'A' ? ICONS.buzz : ICONS.fund;
      case 'tax': return s.i === 6 ? ICONS.tax : ICONS.ticket;
      case 'park': return ICONS.tree;
      case 'challenge': return ICONS.box;
      case 'gotohold': return ICONS.lock;
      case 'hold': return ICONS.lock;
      default: return '';
    }
  }
  function dieHTML(v, cls) {
    return `<span class="die ${cls || ''}" data-v="${v || 0}" role="img" aria-label="${v ? 'Die showing ' + v : 'Die'}">${'<i></i>'.repeat(9)}</span>`;
  }

  /* ---------- toast & announcements ---------- */
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
  }
  function announce(text) {
    const el = $('#sr-live');
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 30);
  }

  /* ---------- screens ---------- */
  function showScreen(id) {
    for (const s of $$('.screen')) s.hidden = s.id !== id;
    if (id !== 'screen-setup') stopLobby();
    if (id !== 'screen-game') clearTimeout(botTimer);
    window.scrollTo(0, 0);
  }

  /* ---------- online match ---------- */
  const remoteActions = new Set(['roll', 'keepRoll', 'rubPaw', 'buy', 'decline', 'bid', 'pass', 'endTurn',
    'payFine', 'usePass', 'build', 'sell', 'mortgage', 'unmortgage', 'payDebt', 'bankrupt',
    'proposeTrade', 'acceptTrade', 'rejectTrade', 'challengePlay', 'challengeSkip', 'challengeMove', 'challengeClose']);

  const isGuest = () => online?.role === 'guest';
  const ownsTurn = (pid) => !online || pid === online.pid;
  const waitingForHost = () => isGuest() && (!onlineRoom.guestPeer()?.ready || online.pending);
  const canPlay = (pid) => ownsTurn(pid) && !waitingForHost();

  function sendOnlineState(seats = onlineRoom.seats()) {
    if (online?.role !== 'host' || busy) return;
    const snapshot = JSON.parse(JSON.stringify(state));
    delete snapshot.seed;
    snapshot.decks = {};
    const challenge = snapshot.challenge;
    if (challenge?.stage === 'play' && E.challengeTurn(snapshot)?.kind === 'choose') {
      for (const round of challenge.progress.rounds || []) {
        if (round.revealed) continue;
        if (round.c != null) round.c = {};
        if (round.o != null) round.o = {};
      }
    }
    for (const seat of seats) {
      if (seat.peer.ready) seat.peer.send({ kind: 'state', pid: seat.pid, state: snapshot });
    }
  }

  function receiveOnlineState(message, peer) {
    const next = message.state;
    if (!E.isValidSave(next) || !Number.isInteger(message.pid) || !next.players[message.pid]) return;
    const first = !isGuest() || online.peer !== peer && $('#screen-game').hidden;
    if (isGuest() && !first && next.seq < state.seq) return;
    const prev = first ? null : state;
    online = { role: 'guest', pid: message.pid, peer, pending: false };
    state = next;
    if (first) { enterGame(); return; }
    if (!$('#screen-results').hidden) return;
    displayPos = state.players.map((p) => p.pos);
    if (!use3D()) Scene.showDice(state.dice);
    renderAll();
    refreshDialogs();
    if (next.seq > prev.seq) {
      showDeltas(prev, next);
      awardStickers(prev, next);
      const fresh = next.log.filter((l) => l.n > prev.logN).slice(-4);
      if (fresh.length) announce(fresh.map((line) => line.text).join(' '));
      if (state.phase === 'gameOver') showResults();
      else { focusPrimary(); maybeAutoRoll(); }
    }
  }

  async function receiveOnlineAction(seat, message) {
    const reject = (error) => seat.peer.send({ kind: 'error', message: error });
    const action = message.action;
    if (!online || online.role !== 'host' || busy || message.seq !== state.seq) {
      reject('The board changed. Please try your move again.');
      sendOnlineState([seat]);
      return;
    }
    if (E.actingPlayer(state) !== seat.pid || !remoteActions.has(action?.type)) {
      reject('That move is unavailable. Wait for your turn.');
      return;
    }
    // Dice and the acting seat always come from the room creator's browser.
    const { type, mult, amount, space, trade, move } = action;
    const error = await act({ type, mult, amount, space, trade, move, player: seat.pid }, seat);
    if (typeof error === 'string') reject(error);
  }

  function onlineStatusChanged() {
    if (!online || $('#screen-game').hidden || busy) return;
    if (isGuest() && !onlineRoom.guestPeer()?.ready) online.pending = false;
    renderActions();
    syncRollDock();
    if ($('#dlg-challenge').open && !practice) renderChallenge();
  }

  function leaveOnline() {
    onlineRoom.leave();
    if (!online && !setupRoom) return;
    setupRoom = null;
    online = null;
    closeDialog($('#dlg-challenge'));
    showScreen('screen-title');
    refreshTitle();
    $('#btn-online').focus();
  }

  /* ---------- title ---------- */
  /** A lively sample campus for the title backdrop when there is no saved game. */
  function demoState() {
    const s = E.newGame({ players: [{ name: 'Hao' }, { name: 'Bea' }, { name: 'Sam' }, { name: 'Ana' }], seed: 2026 });
    const plan = { 1: [0, 1], 3: [0, 2], 9: [3, 0], 11: [1, 3], 12: [1, 3], 14: [1, 2], 19: [0, 0], 24: [2, 1], 26: [2, 4], 28: [2, 4], 29: [2, 5], 31: [3, 1], 35: [3, 2], 37: [3, 0] };
    for (const [i, [o, l]] of Object.entries(plan)) { s.props[i].owner = o; s.props[i].level = l; }
    s.players.forEach((p, k) => { p.pos = [0, 12, 29, 37][k]; });
    return s;
  }
  /** The title screen shows the 3D campus slowly turning behind the menu — your saved game if there is one. */
  function titleStage(save) {
    if (!World || !World.available) return;
    const el = $('#title-stage');
    World.setReduced(reducedMotion());
    World.setMuted(true);
    World.init(el).then(() => {
      if ($('#screen-title').hidden) return;
      World.mount(el);
      let s = null;
      try { s = save && save.state ? E.migrate(save.state) : null; } catch (e) { s = null; }
      World.setCamera('attract', true);
      World.sync(s || demoState(), { snap: true });
      el.classList.add('is-ready');
    });
  }
  function refreshTitle() {
    const save = loadSave();
    titleStage(save);
    const btn = $('#btn-resume');
    btn.disabled = !save;
    const info = $('#save-info');
    if (!save) { info.textContent = 'No saved game on this device.'; return; }
    const s = save.state;
    const ago = timeAgo(save.savedAt);
    const mode = s.mode === 'quick' ? `Quick Semester, round ${Math.min(s.round, s.roundLimit)} of ${s.roundLimit}` : `Classic, round ${s.round}`;
    info.textContent = s.phase === 'gameOver'
      ? `Last game finished ${ago}. Resume to see the results.`
      : `Saved ${ago}: ${mode}, ${s.players.length} players.`;
  }
  function timeAgo(t) {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(t).toLocaleDateString();
  }

  /* ---------- line icons (one consistent set instead of emoji in the interface) ---------- */
  const ICON = {"user": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21c0-4 3.6-7 8-7s8 3 8 7\"/>", "cpu": "<rect x=\"5\" y=\"8\" width=\"14\" height=\"11\" rx=\"3.5\"/><path d=\"M12 4.5V8\"/><circle cx=\"12\" cy=\"3.6\" r=\"1.1\" fill=\"currentColor\"/><circle cx=\"9.4\" cy=\"13.4\" r=\"1.3\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"14.6\" cy=\"13.4\" r=\"1.3\" fill=\"currentColor\" stroke=\"none\"/>", "shirt": "<path d=\"M8.5 3.5 3.5 6.5l2 4 2.5-1V20h8V9.5l2.5 1 2-4-5-3c-.6 1.4-1.9 2.3-3.5 2.3S9.1 4.9 8.5 3.5z\"/>", "shuffle": "<path d=\"M3 7h3.5c2 0 3 1 4.5 3l2 3c1.5 2 2.5 3 4.5 3H21M3 17h3.5c1.4 0 2.3-.5 3.2-1.5M14 8.5c.9-1 1.8-1.5 3.2-1.5H21M18 4l3 3-3 3M18 13l3 3-3 3\"/>", "album": "<path d=\"M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z\"/><path d=\"M5 20.5A2.5 2.5 0 0 1 7.5 18H19v3H7.5\"/><path d=\"m11 7.5 1 2 2.2.3-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2L7.8 9.8l2.2-.3z\"/>", "target": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"4.5\"/><circle cx=\"12\" cy=\"12\" r=\"1\" fill=\"currentColor\"/>", "sound": "<path d=\"M4 9.5v5h3.5L12 18V6L7.5 9.5z\"/><path d=\"M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11\"/>", "mute": "<path d=\"M4 9.5v5h3.5L12 18V6L7.5 9.5z\"/><path d=\"m16 9.5 5 5m0-5-5 5\"/>", "lock": "<rect x=\"5.5\" y=\"11\" width=\"13\" height=\"9\" rx=\"2.5\"/><path d=\"M8.5 11V8a3.5 3.5 0 0 1 7 0v3\"/>", "back": "<path d=\"M15 5 8 12l7 7\"/>", "play": "<path d=\"M8 5.5v13l10-6.5z\" fill=\"currentColor\"/>"};
  const icon = (n, cls) => `<svg class="ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON[n]}</svg>`;

  /* ---------- setup: game lobby ---------- */
  let setupRows = [];
  let setupRoom = null;
  let rowId = 1;
  let lobbyView = null;
  const PRESETS = {
    standard: { mode: 'classic', startCash: 1500, goSalary: 200, auctions: true, multiplier: true, challenges: true, parkPot: false, botLevel: 'normal' },
    bigmoney: { mode: 'classic', startCash: 2500, goSalary: 300, auctions: true, multiplier: true, challenges: true, parkPot: true, botLevel: 'normal' },
    speedrun: { mode: 'quick', rounds: 8, startCash: 2000, goSalary: 300, auctions: true, multiplier: true, challenges: true, parkPot: false, botLevel: 'normal' },
    chill: { mode: 'classic', startCash: 1500, goSalary: 200, auctions: false, multiplier: false, challenges: true, parkPot: false, botLevel: 'easy' },
    chaos: { mode: 'classic', startCash: 1000, goSalary: 400, auctions: true, multiplier: true, challenges: true, parkPot: true, botLevel: 'hard' },
  };
  const segHTML = (name, opts, cur) => opts.map(([v, label]) => `<label><input type="radio" name="${name}" value="${v}" ${String(v) === String(cur) ? 'checked' : ''}><span>${label}</span></label>`).join('');
  function openSetup(room = null) {
    setupRoom = room;
    setupRows = room ? room.players : (prefs.players && prefs.players.length >= 2 ? prefs.players : [
      { name: 'Player 1', isBot: false }, { name: 'Computer 1', isBot: true }, { name: 'Computer 2', isBot: true },
    ]).map((p, k) => ({ id: rowId++, name: p.name, isBot: !!p.isBot, look: E.normLook(p.look, k) }));
    const H = E.normRules(prefs.house);
    const O = R.houseOptions;
    const form = $('#setup-form');
    $('#rounds-seg').innerHTML = segHTML('rounds', R.quickRoundOptions.map((n) => [n, `${n}`]), R.quickRoundOptions.includes(prefs.rounds) ? prefs.rounds : 12);
    $('#cash-seg').innerHTML = segHTML('startCash', O.startCash.map((n) => [n, money(n)]), H.startCash);
    $('#go-seg').innerHTML = segHTML('goSalary', O.goSalary.map((n) => [n, money(n)]), H.goSalary);
    $('#bot-seg').innerHTML = segHTML('botLevel', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], H.botLevel);
    $('#speed-seg').innerHTML = segHTML('speed', [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['fast', 'Fast']], prefs.speed);
    form.mode.value = prefs.mode === 'quick' ? 'quick' : 'classic';
    for (const k of ['auctions', 'multiplier', 'challenges', 'parkPot']) form[k].checked = !!H[k];
    form.throws.checked = prefs.throws !== false;
    form.reduceMotion.checked = !!prefs.reduceMotion;
    if (room?.settings) applyRoomSettings(room.settings);
    $('#setup-error').textContent = '';
    showScreen('screen-setup');
    startLobby();
    renderSetupPlayers();
    syncSetup();
    $('#setup-h').setAttribute('tabindex', '-1');
    $('#setup-h').focus();
  }
  function applyRoomSettings(settings) {
    const form = $('#setup-form');
    form.mode.value = settings.mode === 'quick' ? 'quick' : 'classic';
    const house = E.normRules(settings.rules);
    for (const [name, value] of Object.entries({ rounds: settings.rounds || 12, startCash: house.startCash,
      goSalary: house.goSalary, botLevel: house.botLevel, speed: settings.speed || 'normal' })) {
      const option = $$(`input[name="${name}"]`, form).find((control) => control.value === String(value));
      if (option) option.checked = true;
    }
    for (const name of ['auctions', 'multiplier', 'challenges', 'parkPot']) form[name].checked = house[name];
    form.throws.checked = settings.throws !== false;
  }
  function showRoomSetup(room) {
    if (!setupRoom) {
      openSetup(room);
      if (room.host) onlineRoom.configure(readSetupConfig());
      return;
    }
    setupRoom = room;
    setupRows = room.players;
    if (!room.host && room.settings) applyRoomSettings(room.settings);
    renderSetupPlayers();
  }
  function startLobby() {
    const stage = $('#lobby-stage');
    const ok = World && World.available && World.lobby;
    stage.hidden = !ok;
    if (!ok || lobbyView) return;
    try {
      lobbyView = World.lobby($('#lobby-canvas'), $('#lobby-layer'), {
        onPick: (k) => openLookEditor(k), onAdd: setupRoom && !setupRoom.host ? null : addSetupPlayer,
        addLabel: setupRoom ? 'Add computer' : undefined,
      });
    } catch (e) { stage.hidden = true; lobbyView = null; }
  }
  function stopLobby() { if (lobbyView) { lobbyView.dispose(); lobbyView = null; } }
  function readHouse() {
    const f = $('#setup-form'), num = (n) => Number((f.querySelector(`input[name="${n}"]:checked`) || {}).value);
    return E.normRules({
      startCash: num('startCash'), goSalary: num('goSalary'), botLevel: (f.querySelector('input[name="botLevel"]:checked') || {}).value,
      auctions: f.auctions.checked, multiplier: f.multiplier.checked, challenges: f.challenges.checked, parkPot: f.parkPot.checked,
    });
  }
  function syncSetup() {
    const f = $('#setup-form');
    const quick = f.mode.value === 'quick';
    $('#rounds-field').hidden = !quick;
    $('#mode-note').textContent = quick ? 'Everyone gets the same number of turns; the highest net worth wins.' : 'Play until one player is left standing.';
    const h = readHouse(), rounds = Number((f.querySelector('input[name="rounds"]:checked') || {}).value) || 12;
    for (const b of $$('[data-preset]')) {
      const p = PRESETS[b.dataset.preset];
      const same = Object.keys(p).every((k) => (k === 'mode' ? f.mode.value === p.mode : k === 'rounds' ? !quick || rounds === p.rounds : h[k] === p[k]));
      b.setAttribute('aria-pressed', same);
    }
    $('#bot-seg').closest('.set-row').classList.toggle('is-off', !setupRows.some((r) => r.isBot));
  }
  function applyPreset(name) {
    const p = PRESETS[name], f = $('#setup-form');
    if (!p) return;
    f.mode.value = p.mode;
    const check = (n, v) => { const el = f.querySelector(`input[name="${n}"][value="${v}"]`); if (el) el.checked = true; };
    check('startCash', p.startCash); check('goSalary', p.goSalary); check('botLevel', p.botLevel);
    if (p.rounds) check('rounds', p.rounds);
    for (const k of ['auctions', 'multiplier', 'challenges', 'parkPot']) f[k].checked = p[k];
    syncSetup();
    if (setupRoom?.host) onlineRoom.configure(readSetupConfig());
    if (lobbyView) lobbyView.cheer();
  }
  function canStyle(r) { return !setupRoom || (setupRoom.connected && (r.id === setupRoom.ownId || !!(setupRoom.host && r.isBot))); }
  function lobbyRows() {
    return setupRows.map((r, k) => ({ id: r.id, name: (r.name || '').trim() || `Player ${k + 1}`, isBot: r.isBot, look: E.normLook(r.look, k), color: D.PLAYER_STYLES[k % D.PLAYER_STYLES.length].color, editable: canStyle(r) }));
  }
  function renderSetupPlayers() {
    const list = $('#setup-players');
    list.innerHTML = setupRows.map((r, k) => {
      const fake = { name: r.name || `P${k + 1}`, style: k, look: r.look };
      const presence = r.isBot ? 'Computer' : !setupRoom?.connected && r.id !== setupRoom?.ownId ? 'Last seen in room' : r.connected && setupRoom?.connected ? 'Connected' : 'Disconnected';
      const remove = setupRoom ? setupRoom.host && (r.isBot || !r.connected) : setupRows.length > 2;
      return `<li class="setup-player" style="--pc:${D.PLAYER_STYLES[k % D.PLAYER_STYLES.length].color}">
        <span class="sp-seat" aria-hidden="true">${k + 1}</span>
        ${pic(fake, 'pic-md')}
        <label class="sr-only" for="pn-${k}">Player ${k + 1} name</label>
        <input id="pn-${k}" data-k="${k}" data-f="name" maxlength="18" autocomplete="off" value="${esc(r.name)}" placeholder="Player ${k + 1}" ${setupRoom ? 'readonly' : ''}>
        ${setupRoom ? `<span class="room-seat-status" data-connected="${r.connected && setupRoom.connected}">${r.host ? 'Host · ' : ''}${presence}${r.id === setupRoom.ownId ? ' · You' : ''}</span>` : `<div class="sp-type" role="radiogroup" aria-label="Player ${k + 1} type">
          <button type="button" data-k="${k}" data-type="human" aria-pressed="${!r.isBot}">${icon('user')}Human</button>
          <button type="button" data-k="${k}" data-type="bot" aria-pressed="${r.isBot}">${icon('cpu')}Computer</button>
        </div>`}
        <button type="button" class="btn btn-small sp-dress" data-customize="${k}" ${World && World.available ? '' : 'hidden'} ${canStyle(r) ? '' : 'disabled'} aria-label="Style ${esc(r.name || `player ${k + 1}`)}" title="Change look and pet">${icon('shirt')}</button>
        <button type="button" class="btn btn-icon btn-ghost sp-remove" data-remove="${k}" aria-label="Remove player ${k + 1}" ${remove ? '' : 'disabled'}>×</button>
      </li>`;
    }).join('');
    hydratePortraits(list);
    $('#setup-room').hidden = !setupRoom;
    $('#setup-room-invite').hidden = !setupRoom?.host;
    $('#room-lobby-copy').hidden = !setupRoom?.host;
    $('#setup-room-code').hidden = !setupRoom?.host;
    $('#room-lobby-copy-code').hidden = !setupRoom?.host;
    $('#room-lobby-reconnect').hidden = !setupRoom || setupRoom.connected || setupRoom.connecting;
    $('#setup-rules').disabled = !!setupRoom && !setupRoom.host;
    $('#btn-setup-back').lastChild.textContent = setupRoom ? (setupRoom.host ? 'Close Room' : 'Leave Room') : 'Back';
    $('#btn-add-player').textContent = setupRoom ? '+ Add computer' : '+ Add player';
    $('#btn-add-player').hidden = !!setupRoom && !setupRoom.host;
    $('#btn-shuffle').hidden = !!setupRoom && !setupRoom.host;
    $('#btn-start').hidden = !!setupRoom && !setupRoom.host;
    $('#btn-start').disabled = !!setupRoom && !setupRoom.canStart;
    $('#btn-add-player').disabled = setupRows.length >= 6;
    const humans = setupRows.filter((r) => !r.isBot).length;
    $('#lobby-count').textContent = `${setupRows.length} players, ${humans} ${humans === 1 ? 'human' : 'humans'}`;
    if (lobbyView) lobbyView.setPlayers(lobbyRows());
    syncSetup();
  }
  function addSetupPlayer() {
    if (setupRoom) { if (setupRoom.host) onlineRoom.addBot(); return; }
    if (setupRows.length >= 6) return;
    const n = setupRows.length + 1;
    const used = new Set(setupRows.map((r) => (r.name || '').toLowerCase()));
    let name = `Player ${n}`, j = n;
    while (used.has(name.toLowerCase())) name = `Player ${++j}`;
    setupRows.push({ id: rowId++, name, isBot: false, look: D.defaultLook(n - 1) });
    renderSetupPlayers();
    $(`#pn-${setupRows.length - 1}`).focus();
    $(`#pn-${setupRows.length - 1}`).select();
  }
  function readSetupConfig() {
    const form = $('#setup-form');
    return { mode: form.mode.value, rounds: Number((form.querySelector('input[name="rounds"]:checked') || {}).value) || 12,
      rules: readHouse(), speed: (form.querySelector('input[name="speed"]:checked') || {}).value || 'normal',
      throws: form.throws.checked, reduceMotion: form.reduceMotion.checked };
  }
  async function startFromSetup(e) {
    e.preventDefault();
    const cfg = readSetupConfig();
    if (setupRoom) { if (setupRoom.host) onlineRoom.start(cfg); return; }
    const players = setupRows.map((r, k) => ({ name: (r.name || '').trim() || `Player ${k + 1}`, isBot: r.isBot, look: E.normLook(r.look, k) }));
    if (players.length < 2 || players.length > 6) { $('#setup-error').textContent = 'Choose 2 to 6 players.'; return; }
    const names = players.map((p) => p.name.toLowerCase());
    if (new Set(names).size !== names.length) {
      $('#setup-error').textContent = 'Give each player a different name.';
      const k = names.findIndex((nm, i) => names.indexOf(nm) !== i);
      if (k >= 0) $(`#pn-${k}`).focus();
      return;
    }
    const { mode, rounds, speed, rules: house, throws, reduceMotion } = cfg;
    prefs = Object.assign(prefs, { players, mode, rounds, speed, house, throws, reduceMotion });
    savePrefs();
    applyMotionPref();
    $('#btn-start').disabled = true;
    if (lobbyView && !prefs.reduceMotion) await lobbyView.cheer();
    $('#btn-start').disabled = false;
    state = E.newGame({ players, mode, rounds, rules: house });
    saveGame();
    enterGame();
  }

  /* ---------- character editor ---------- */
  let lookEdit = null;
  function openLookEditor(k) {
    const dlg = $('#dlg-look');
    const row = setupRows[k];
    if (!row || !canStyle(row) || !World?.available) return;
    lookEdit = { id: row.id, look: JSON.parse(JSON.stringify(E.normLook(row.look, k))), color: D.PLAYER_STYLES[k].color, preview: null };
    dlg.innerHTML = `<div class="dialog-head"><h2 id="look-title">Customize ${esc(row.name || `Player ${k + 1}`)}</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <div class="dialog-body look-body">
        <div class="look-stage"><canvas id="look-canvas" aria-label="Live preview — drag to rotate"></canvas>
          <div class="look-turn"><button type="button" class="btn btn-icon" data-look-rot="-0.6" aria-label="Turn left">⟲</button><span class="muted">Drag to rotate</span><button type="button" class="btn btn-icon" data-look-rot="0.6" aria-label="Turn right">⟳</button></div>
          <div class="look-demo" role="group" aria-label="Preview animation">${['Walk', 'TossDice', 'PlantFlag', 'Build', 'Celebrate'].map((n) => `<button type="button" class="btn btn-small" data-look-demo="${n}">${n.replace(/([a-z])([A-Z])/g, '$1 $2')}</button>`).join('')}</div></div>
        <div class="look-opts" id="look-opts"></div>
      </div>
      <div class="dialog-foot"><button type="button" class="btn" data-look-random>Surprise me</button><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" data-look-save>Save character</button></div>`;
    renderLookOpts();
    openDialog(dlg);
    lookEdit.preview = World.preview($('#look-canvas'));
    lookEdit.preview.setLook(lookEdit.look, lookEdit.color);
    $('[data-look-save]', dlg).focus();
  }
  function renderLookOpts() {
    const L = D.LOOKS, lk = lookEdit.look;
    const pills = (key, list, cur) => `<div class="look-pills" role="group">${list.map((o) => {
      const open = isUnlocked(o);
      return `<button type="button" class="pill ${open ? '' : 'is-locked'}" data-look-set="${key}" data-val='${esc(JSON.stringify(o.k))}' aria-pressed="${o.k === cur}" ${open ? '' : `disabled title="Unlock by completing ${o.unlock >= STICKER_SETS.length ? 'every sticker set' : `${o.unlock} sticker set${o.unlock === 1 ? '' : 's'}`}"`}>${open ? '' : icon('lock')}${esc(o.name)}</button>`;
    }).join('')}</div>`;
    const swatches = (key, list, cur, names) => `<div class="look-swatches" role="group">${list.map((c, i) => `<button type="button" class="swatch" style="--c:${typeof c === 'string' ? c : c.color}" data-look-set="${key}" data-val="${i}" aria-pressed="${i === cur}" aria-label="${esc(names ? names[i] : `Option ${i + 1}`)}"></button>`).join('')}</div>`;
    const animal = lk.body !== 'student';
    $('#look-opts').innerHTML = `
      <fieldset><legend>Character</legend>${pills('body', L.body, lk.body)}</fieldset>
      ${animal ? `<fieldset><legend>Fur color</legend>${swatches('fur', L.fur, lk.fur, L.fur.map((f) => f.name))}</fieldset>`
        : `<fieldset><legend>Skin tone</legend>${swatches('skin', L.skin, lk.skin, L.skin.map((_, i) => `Skin tone ${i + 1}`))}</fieldset>
           <fieldset><legend>Hairstyle</legend>${pills('hair', L.hair, lk.hair)}</fieldset>
           <fieldset><legend>Hair color</legend>${swatches('hairColor', L.hairColor, lk.hairColor, L.hairColor.map((_, i) => `Hair color ${i + 1}`))}</fieldset>`}
      <fieldset><legend>Outfit</legend>${pills('outfit', L.outfit, lk.outfit)}</fieldset>
      <fieldset><legend>Pants</legend>${swatches('pants', L.pants, lk.pants, ['Navy', 'Black', 'Gray', 'Denim'])}</fieldset>
      <fieldset><legend>Shoes</legend>${pills('shoes', L.shoes, lk.shoes)}</fieldset>
      <fieldset><legend>Accessories</legend><div class="look-pills" role="group">${L.acc.map((a) => `<button type="button" class="pill" data-look-acc="${a.k}" aria-pressed="${!!lk.acc[a.k]}">${esc(a.name)}</button>`).join('')}</div></fieldset>
      <fieldset><legend>Pet</legend>${pills('pet', L.pet, lk.pet || 'none')}</fieldset>`;
  }
  function bindLookEditor() {
    const dlg = $('#dlg-look');
    dlg.addEventListener('click', (e) => {
      if (!lookEdit) return;
      const set = e.target.closest('[data-look-set]'), acc = e.target.closest('[data-look-acc]');
      if (set) { lookEdit.look[set.dataset.lookSet] = JSON.parse(set.dataset.val); }
      else if (acc) { lookEdit.look.acc[acc.dataset.lookAcc] = !lookEdit.look.acc[acc.dataset.lookAcc]; }
      else if (e.target.closest('[data-look-random]')) {
        const L = D.LOOKS, r = (n) => Math.floor(Math.random() * n), pk = (l) => l[r(l.length)].k;
        lookEdit.look = { body: pk(L.body), skin: r(L.skin.length), fur: r(L.fur.length), hair: pk(L.hair), hairColor: r(L.hairColor.length), outfit: pk(L.outfit.filter(isUnlocked)), pants: r(L.pants.length), shoes: pk(L.shoes.filter(isUnlocked)), acc: { backpack: Math.random() < 0.5, glasses: Math.random() < 0.4, cap: Math.random() < 0.3 }, pet: Math.random() < 0.55 ? pk(L.pet.slice(1)) : 'none' };
      } else if (e.target.closest('[data-look-rot]')) { lookEdit.preview.rotate(Number(e.target.closest('[data-look-rot]').dataset.lookRot)); return; }
      else if (e.target.closest('[data-look-demo]')) { lookEdit.preview.demo(e.target.closest('[data-look-demo]').dataset.lookDemo); return; }
      else if (e.target.closest('[data-look-save]')) {
        const { id, look } = lookEdit;
        const k = setupRows.findIndex((row) => row.id === id);
        closeDialog(dlg);
        if (k < 0 || !canStyle(setupRows[k])) return;
        if (setupRoom) { onlineRoom.setLook(id, look); return; }
        setupRows[k].look = look;
        renderSetupPlayers();
        $(`[data-customize="${k}"]`)?.focus();
        return;
      } else return;
      const fk = (set || acc || e.target).dataset;
      renderLookOpts();
      lookEdit.preview.setLook(lookEdit.look, lookEdit.color);
      const again = set ? dlg.querySelector(`[data-look-set="${set.dataset.lookSet}"][data-val='${set.dataset.val}']`) : acc ? dlg.querySelector(`[data-look-acc="${acc.dataset.lookAcc}"]`) : null;
      if (again) again.focus();
      void fk;
    });
    dlg.addEventListener('close', () => { if (lookEdit && lookEdit.preview) lookEdit.preview.dispose(); lookEdit = null; });
  }

  /* ---------- game screen ---------- */
  function enterGame() {
    setupRoom = null;
    closeDialog($('#dlg-look'));
    $('#btn-online-room').hidden = !online;
    reviewingBoard = false;
    displayPos = state.players.map((p) => p.pos);
    showScreen('screen-game');
    if (!$('#board').children.length) buildBoard();
    Scene.buildPieces(state.players);
    setTab(isDesktop() ? 'players' : 'board');
    applyView();
    fitBoard();
    renderAll();
    if (state.phase === 'gameOver') { showResults(); return; }
    focusPrimary();
    scheduleBot();
  }

  /* ---------- board ---------- */
  function tilePos(i) {
    if (i === 0) return [11, 11];
    if (i < 10) return [11, 11 - i];
    if (i === 10) return [11, 1];
    if (i < 20) return [11 - (i - 10), 1];
    if (i === 20) return [1, 1];
    if (i < 30) return [1, 1 + (i - 20)];
    if (i === 30) return [1, 11];
    return [1 + (i - 30), 11];
  }
  function sideOf(i) {
    if (i % 10 === 0) return 'corner';
    if (i < 10) return 'bottom';
    if (i < 20) return 'left';
    if (i < 30) return 'top';
    return 'right';
  }
  function buildBoard() {
    const board = $('#board');
    const frag = document.createDocumentFragment();
    for (const s of D.SPACES) {
      const [row, col] = tilePos(s.i);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tile side-${sideOf(s.i)} type-${s.type} space-${s.type}${s.i % 10 === 0 ? ' corner' : ''}`;
      b.dataset.i = s.i;
      b.tabIndex = s.i === boardFocus ? 0 : -1;
      b.style.gridRow = row;
      b.style.gridColumn = col;
      if (s.group) b.style.setProperty('--g', D.GROUPS[s.group].color);
      b.innerHTML = tileInner(s);
      frag.appendChild(b);
    }
    const center = document.createElement('div');
    center.className = 'board-center';
    center.innerHTML = `
      <button type="button" class="statue-btn" id="statue-btn" aria-label="Bronze cougar statue — rub the paw">${Art.statue()}<span class="statue-tip">Rub the paw</span></button>
      <div class="center-mark" aria-hidden="true"><span>Coog</span> Estates</div>
      <div class="center-sub" aria-hidden="true">Unofficial UH Fan Edition</div>
      <div class="center-card" id="center-card"></div>
      <div class="center-decks" aria-hidden="true"><div class="deck-pile deck-A">Campus<br>Buzz</div>
        <div class="dice-tray">${[0, 1].map(() => `<div class="cube-shadow"></div><div class="cube">${[1, 2, 3, 4, 5, 6].map((v) => `<div class="face f${v}" data-v="${v}">${'<i></i>'.repeat(9)}</div>`).join('')}</div>`).join('')}</div>
        <div class="deck-pile deck-B">Coog<br>Fund</div></div>`;
    frag.appendChild(center);
    for (const side of ['n', 'e', 's', 'w']) {
      const edge = document.createElement('div');
      edge.className = `board-edge edge-${side}`;
      edge.setAttribute('aria-hidden', 'true');
      frag.appendChild(edge);
    }
    const floor = document.createElement('div');
    floor.className = 'board-floor';
    floor.setAttribute('aria-hidden', 'true');
    frag.prepend(floor);
    const pieces = document.createElement('div');
    pieces.className = 'pieces';
    pieces.setAttribute('aria-hidden', 'true');
    frag.appendChild(pieces);
    board.appendChild(frag);
    Scene.init(board);
    Scene.setCamera({ mode: 'top', spin: 0 });
  }
  /* ---------- view: 3D campus (Three.js) or flat 2D board ---------- */
  function applyView() {
    const three = use3D();
    $('#layout').dataset.view = three ? '3d' : '2d';
    $('#view-3d').setAttribute('aria-pressed', three);
    $('#view-2d').setAttribute('aria-pressed', !three);
    $('#view-3d').disabled = !(World && World.available);
    if (three) {
      World.setMuted(prefs.muted);
      World.setReduced(reducedMotion());
      World.setReduced(reducedMotion());
      World.init($('#world')).then(() => {
        if (World.yawSteps !== (prefs.camYaw || 0)) World.setYaw(prefs.camYaw || 0);
        // restore the camera from the saved match: the shot itself comes from the game state
        World.setZoom(prefs.camZoom || 1);
        World.setCamera(['board', 'overhead'].includes(prefs.camView) ? prefs.camView : 'follow', true);
        if (state) World.sync(state, { snap: true });
        syncCamButtons();
      });
    } else requestAnimationFrame(fitBoard);
  }
  function setBoardView(v) {
    if (busy) skipAnimations();
    prefs.view = v;
    savePrefs();
    applyView();
    if (state) renderAll();
  }
  function syncCamButtons() {
    if (!World || !World.available) return;
    const v = World.view;
    $('#cam-overhead').setAttribute('aria-pressed', v === 'overhead');
    $('#cam-explore').setAttribute('aria-pressed', v === 'explore');
    const f = $('#cam-follow');
    const following = v === 'follow';
    f.innerHTML = following ? '<span class="long">Board View</span><span class="short">Board</span>' : '<span class="long">Resume Follow</span><span class="short">Follow</span>';
    f.classList.toggle('is-resume', !following);
    f.setAttribute('aria-label', following ? 'Board View — show the whole campus' : 'Resume Follow — return to the active player');
  }
  /** follow | board | overhead | explore. Explore is never restored after a reload. */
  function setCamView(v) {
    if (!use3D()) return;
    if (v === 'explore' && busy) { toast('Explore Campus is available between animations.'); return; }
    World.setCamera(v).then(syncCamButtons);
    prefs.camView = v === 'explore' ? prefs.camView : v;
    savePrefs();
    syncCamButtons();
  }
  function turnCamera(dir) {
    if (!use3D()) return;
    if (busy) { toast('You can turn the camera when the animation finishes.'); return; }
    World.rotate(dir).then(() => { prefs.camYaw = World.yawSteps; if (World.view !== 'explore') prefs.camView = World.view; savePrefs(); syncCamButtons(); });
    syncCamButtons();
  }
  function skipAnimations() {
    skipAnim = true;
    for (const f of skipWaiters) f();
    skipWaiters.clear();
    if (World && World.available) World.skip();
    for (const a of document.getAnimations()) { try { if (a.effect && a.effect.getComputedTiming().iterations !== Infinity) a.finish(); } catch (e) { /* ignore */ } }
  }
  function tileInner(s) {
    const tokens = '';
    if (s.type === 'go') {
      return `<span class="t-body"><span class="t-foot">Collect $200</span><span class="go-word">GO</span><span class="t-icon">${ICONS.arrow}</span></span>${tokens}`;
    }
    if (s.type === 'hold') {
      return `<span class="t-body"><span class="hold-cell"><span class="t-icon">${ICONS.lock}</span>Academic<br>Hold</span><span class="visit-label-b">Just visiting</span></span>${tokens}`;
    }
    if (s.type === 'park' || s.type === 'gotohold') {
      return `<span class="t-body"><span class="t-icon">${spaceIcon(s)}</span><span class="t-name">${esc(s.short)}</span></span>${tokens}`;
    }
    if (s.type === 'prop') {
      return `<span class="band"><span class="pips"></span></span><span class="t-body"><span class="t-name">${esc(s.short)}</span><span class="t-foot">${money(s.price)}</span></span>${tokens}`;
    }
    const foot = s.type === 'tax' ? `Pay ${money(s.amount)}` : s.price ? money(s.price) : '';
    return `<span class="t-body"><span class="t-name">${esc(s.short)}</span><span class="t-icon">${spaceIcon(s)}</span><span class="t-foot">${foot}</span></span>${tokens}`;
  }

  function spaceStatus(i) {
    const s = sp(i);
    if (!E.isOwnable(s)) {
      if (s.type === 'tax') return `Pay ${money(s.amount)}.`;
      if (s.type === 'card') return `Draw a ${s.name} card.`;
      const r = state && state.rules;
      if (s.type === 'park' && r && r.parkPot) return `Jackpot: ${money(state.pot || 0)} — land here to collect it all.`;
      if (s.type === 'challenge' && r && r.challenges === false) return 'Challenge Boxes are off for this game — just a rest stop.';
      return s.note || '';
    }
    const pr = state.props[i];
    if (pr.owner == null) return `For sale, ${money(s.price)}.`;
    const o = player(pr.owner);
    const parts = [`Owned by ${o.name}`];
    if (pr.mortgaged) parts.push('mortgaged');
    if (pr.level) parts.push(pr.level > R.maxExpansions ? 'Landmark Upgrade' : plural(pr.level, 'Expansion'));
    parts.push(`rent ${currentRentText(i)}`);
    return parts.join(', ') + '.';
  }

  function renderBoard() {
    const landed = state.landed && state.landed.seq === state.seq - 1 ? state.landed.space : null;
    const cur = state.phase === 'gameOver' ? null : state.current;
    for (const tile of $$('#board .tile')) {
      const i = Number(tile.dataset.i), s = sp(i);
      const pr = state.props[i];
      const here = state.players.filter((p) => !p.bankrupt && displayPos[p.id] === i);
      if (pr) {
        const owned = pr.owner != null;
        tile.classList.toggle('owned', owned);
        tile.classList.toggle('mortgaged', pr.mortgaged);
        if (owned) tile.style.setProperty('--owner', pstyle(player(pr.owner)).color); else tile.style.removeProperty('--owner');
        const foot = $('.t-foot', tile);
        if (foot) {
          foot.innerHTML = owned
            ? `${tokenSVG(player(pr.owner))}${pr.mortgaged ? 'Mortgaged' : esc(currentRentText(i, true))}`
            : money(s.price);
        }
        const pips = $('.pips', tile);
        if (pips) pips.innerHTML = pr.level > R.maxExpansions ? '<span class="pip-landmark">★</span>' : '<span class="pip"></span>'.repeat(pr.level);
      }
      tile.classList.toggle('is-landed', landed === i);
      const who = here.length ? ` Here: ${here.map((p) => p.name).join(', ')}.` : '';
      tile.setAttribute('aria-label', `${s.short}${s.short !== s.name ? ' — ' + s.name : ''}. ${spaceStatus(i)}${who}`);
    }
    void cur;
    renderCenter();
    if (!moving) Scene.place(state, displayPos, { animate: !reducedMotion() });
  }
  function renderCenter() {
    Scene.showDice(state.dice);
    const c = state.lastCard;
    const card = $('#center-card');
    if (c) {
      const fresh = c.seq === state.seq - 1;
      card.className = 'center-card' + (fresh ? ' is-fresh' : '');
      card.innerHTML = `<span class="cc-deck">${esc(D.DECKS[c.deck].name)} · ${esc(player(c.pid).name)}</span>${esc(D.CARD_BY_ID[c.id].text)}`;
    } else {
      card.className = 'center-card';
      card.innerHTML = '<span class="cc-deck">Welcome to campus</span>Land on Campus Buzz or Coog Fund to draw a card.';
    }
  }

  /* ---------- zoom ---------- */
  let fitPx = 600;
  // In 3D the board is tilted away from the viewer: it projects shorter but its near edge
  // widens with perspective, so the stage box is sized to the projection, not the square.
  function stageFactors() {
    const t = Scene.tiltDeg() * Math.PI / 180;
    return t ? { w: 1.18, h: Math.cos(t) + 0.12 } : { w: 1, h: 1 };
  }
  function fitBoard() {
    const sc = $('#board-scroll');
    if (!sc || sc.offsetParent === null) return;
    const w = sc.clientWidth - 4, h = sc.clientHeight - 4;
    const f = stageFactors();
    fitPx = Math.max(240, Math.floor(Math.min(w / f.w, h > 220 ? h / f.h : w / f.w)));
    applyZoom(false);
  }
  function applyZoom(center) {
    const board = $('#board'), stage = $('#stage');
    const bw = Math.round(fitPx * zoom), f = stageFactors();
    const sw = Math.round(bw * f.w), sh = Math.round(bw * f.h);
    stage.style.width = sw + 'px';
    stage.style.height = sh + 'px';
    stage.style.perspective = Math.round(bw * 2.3) + 'px';
    board.style.width = bw + 'px';
    board.style.left = Math.round((sw - bw) / 2) + 'px';
    board.style.top = Math.round((sh - bw) / 2 - (f.h < 1 ? bw * 0.1 : 0)) + 'px';
    if (state && Scene) Scene.place(state, displayPos);
    $('#zoom-level').textContent = Math.round(zoom * 100) + '%';
    $('#zoom-out').disabled = zoom <= ZOOMS[0];
    $('#zoom-in').disabled = zoom >= ZOOMS[ZOOMS.length - 1];
    if (center && state) centerOn(state.players[state.current].pos);
  }
  function setZoom(z, center = true) {
    zoom = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z));
    applyZoom(center);
  }
  function stepZoom(dir) {
    const idx = ZOOMS.findIndex((z) => z >= zoom - 0.01);
    const next = dir > 0 ? ZOOMS[Math.min(ZOOMS.length - 1, (ZOOMS[idx] > zoom + 0.01 ? idx : idx + 1))] : ZOOMS[Math.max(0, idx - 1)];
    setZoom(next);
  }
  function centerOn(i) {
    if (zoom <= 1) return;
    const sc = $('#board-scroll'), tile = $(`#board .tile[data-i="${i}"]`);
    if (!tile) return;
    const t = tile.getBoundingClientRect(), b = sc.getBoundingClientRect();
    sc.scrollTo({
      left: sc.scrollLeft + t.left - b.left + t.width / 2 - sc.clientWidth / 2,
      top: sc.scrollTop + t.top - b.top + t.height / 2 - sc.clientHeight / 2,
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  }
  function bindPinch() {
    const sc = $('#board-scroll');
    let start = null;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    sc.addEventListener('touchstart', (e) => { if (e.touches.length === 2) start = { d: dist(e.touches), z: zoom }; }, { passive: true });
    sc.addEventListener('touchmove', (e) => {
      if (start && e.touches.length === 2) {
        e.preventDefault();
        setZoom(start.z * dist(e.touches) / start.d, false);
      }
    }, { passive: false });
    sc.addEventListener('touchend', () => { start = null; });
    sc.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9), false);
    }, { passive: false });
  }

  /* ---------- rent helpers ---------- */
  function currentRentText(i, short) {
    const s = sp(i), pr = state.props[i];
    if (!pr || pr.owner == null) return short ? money(s.price) : '— (for sale)';
    if (pr.mortgaged) return short ? '$0' : '$0 (mortgaged)';
    if (s.type === 'utility') {
      const m = E.countOwned(state, pr.owner, 'utility') >= 2 ? R.utilMult[1] : R.utilMult[0];
      return short ? `${m}× dice` : `${m}× the dice roll`;
    }
    return money(E.rentFor(state, i, 0));
  }
  function rentRows(i) {
    const s = sp(i), pr = state.props[i];
    const owned = pr.owner != null && !pr.mortgaged;
    if (s.type === 'prop') {
      const full = owned && E.ownsGroup(state, pr.owner, s.group);
      const cur = !owned ? -1 : pr.level > 0 ? pr.level + 1 : full ? 1 : 0;
      const rows = [['Base rent', s.base], ['Whole group, no Expansions', s.base * 2]];
      for (let L = 1; L <= R.maxExpansions; L++) rows.push([plural(L, 'Expansion'), E.streetRent(i, L)]);
      rows.push(['Landmark Upgrade', E.streetRent(i, R.maxLevel)]);
      return rows.map((r, k) => ({ label: r[0], value: money(r[1]), current: k === cur }));
    }
    if (s.type === 'transit') {
      const n = owned ? E.countOwned(state, pr.owner, 'transit') : 0;
      return R.transitRent.map((v, k) => ({ label: `Owner has ${plural(k + 1, 'stop')}`, value: money(v), current: n === k + 1 }));
    }
    if (s.type === 'utility') {
      const n = owned ? E.countOwned(state, pr.owner, 'utility') : 0;
      return [
        { label: 'Owner has 1 utility', value: `${R.utilMult[0]}× dice`, current: n === 1 },
        { label: 'Owner has both utilities', value: `${R.utilMult[1]}× dice`, current: n === 2 },
      ];
    }
    return [];
  }

  /* ---------- render all ---------- */
  function renderAll() {
    if (!state) return;
    const focusKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
    renderTopbar();
    renderBoard();
    renderTurnCard();
    renderActions();
    renderPlayers();
    renderSpaces();
    renderLog();
    syncChallengeDialog();
    renderHud();
    renderShotPanel();
    syncThrowButton();
    syncRollDock();
    if (use3D() && !busy) World.sync(state);
    hydratePortraits(document);
    if (focusKey) {
      const el = document.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`);
      if (el && !el.disabled) el.focus({ preventScroll: true });
    }
  }
  function renderTopbar() {
    const s = state;
    $('#round-chip').textContent = s.mode === 'quick'
      ? `Round ${Math.min(s.round, s.roundLimit)} of ${s.roundLimit}`
      : `Round ${s.round}`;
  }

  function diceHTML(d) {
    return rolling
      ? dieHTML(1 + Math.floor(Math.random() * 6), 'rolling') + dieHTML(1 + Math.floor(Math.random() * 6), 'rolling')
      : d ? dieHTML(d[0]) + dieHTML(d[1]) + `<span class="total">${d[0] + d[1]}</span>` : dieHTML(0) + dieHTML(0);
  }
  function renderTurnDice(s) {
    const el = $('#turn-card .tc-dice');
    if (el) el.innerHTML = diceHTML(s.dice);
  }
  function renderTurnCard() {
    const s = state;
    const over = s.phase === 'gameOver';
    const p = player(s.current);
    const card = $('#turn-card');
    card.style.setProperty('--pc', pstyle(p).color);
    const d = s.dice;
    const dice = diceHTML(d);
    const sub = [];
    if (p.isBot) sub.push('Computer');
    if (p.inHold) sub.push(`In Academic Hold · try ${Math.min(p.holdTurns + 1, R.maxHoldAttempts)} of ${R.maxHoldAttempts}`);
    if (s.doubles && !over) sub.push(`Doubles ×${s.doubles}`);
    if (p.passes.length) sub.push(plural(p.passes.length, 'Hold Pass'));
    if (p.paws && p.paws.length) sub.push(`Rub the Paw ×${p.paws.length}`);
    const pos = displayPos[p.id] != null ? displayPos[p.id] : p.pos;
    const here = sp(pos);
    const fresh = s.lastCard && s.lastCard.seq === s.seq - 1;
    card.innerHTML = `
      <div class="tc-head">
        ${pic(p, 'pic-md')}
        <div class="tc-who">
          <div class="tc-name">${over ? 'Game over' : esc(p.name) + '’s turn'}</div>
          <div class="tc-sub">${esc(over ? 'Final standings are on the results screen.' : sub.join(', ') || 'Human player')}</div>
        </div>
        <div class="tc-cash" data-cash-of="${p.id}"><span class="label">Cash</span><strong>${money(p.cash)}</strong></div>
      </div>
      <div class="tc-grid">
        <div class="tc-dice" aria-label="${d ? `Last roll ${d[0]} and ${d[1]}, total ${d[0] + d[1]}` : 'No roll yet'}">${dice}</div>
        <div class="tc-space"><span class="label">Current space</span>
          <button type="button" class="linklike" data-deed="${pos}" data-fk="tc-space">${esc(here.short)}</button>
          ${here.short !== here.name ? `<span class="full">— ${esc(here.name)}</span>` : ''}
          <div class="muted">${esc(p.inHold && pos === R.holdIndex ? 'In Academic Hold — roll doubles, pay the fine, or use a Hold Pass.' : spaceStatus(pos))}</div>
        </div>
        <div class="tc-tx ${s.lastTx ? '' : 'is-empty'}"><span class="label">Most recent transaction</span>${s.lastTx ? esc(s.lastTx.text) : '<span class="muted">None yet.</span>'}</div>
        ${fresh ? `<div class="tc-card"><strong>${esc(D.DECKS[s.lastCard.deck].name)}:</strong> ${esc(D.CARD_BY_ID[s.lastCard.id].text)}</div>` : ''}
      </div>`;
  }

  /* ---------- turn HUD (both views) and the property panel beside the character (3D) ---------- */
  /** Is the game waiting on a private 1v1 choice? Then shared screens only say "Waiting for player". */
  function privateChoice(s) {
    if (s.phase !== 'challenge' || !s.challenge || s.challenge.opp == null || s.challenge.stage !== 'play') return false;
    const t = E.challengeTurn(s);
    return !!(t && t.kind === 'choose');
  }
  function hudText(s) {
    const cur = player(s.current), pid = E.actingPlayer(s), who = pid != null ? player(pid) : cur;
    const other = pid != null && pid !== s.current;
    switch (s.phase) {
      case 'preRoll':
        return { p: cur, text: cur.inHold ? 'in Academic Hold. Roll for doubles, pay, or use a pass.' : s.extraRoll ? 'Doubles! Rolling again.' : 'your roll.' };
      case 'rolled': return { p: cur, text: 'Deciding whether to Rub the Paw.' };
      case 'awaitBuy': return { p: cur, text: `Deciding whether to buy ${sp(s.pending.space).short}.` };
      case 'auction': {
        const au = s.auction, high = au.high ? ` · high bid ${money(au.high)} by ${player(au.bidder).name}` : '';
        return { p: who, wait: other, text: (other ? `Waiting for ${who.name} to bid on ` : 'Deciding a bid on ') + sp(au.space).short + high + '.' };
      }
      case 'postRoll': return { p: cur, text: 'Reviewing options — build, trade, or end the turn.' };
      case 'debt': {
        const d = s.debts[0];
        return { p: who, wait: other, text: other ? `Waiting for ${who.name} to pay ${money(d.total)}.` : `Raising ${money(d.total)} for ${d.reason}.` };
      }
      case 'trade': return { p: who, wait: true, text: `Waiting for ${who.name} to answer ${cur.name}’s trade.` };
      case 'challenge': {
        const c = s.challenge, card = D.CARD_BY_ID[c.cardId];
        if (privateChoice(s)) return { p: null, wait: true, text: 'Waiting for player…' };
        if (c.stage === 'offer') return { p: who, text: `Deciding whether to play ${card.title}.` };
        if (c.stage === 'result') return { p: who, text: `${card.title} — results are in.` };
        return { p: who, wait: other, text: other ? `Waiting for ${who.name} — ${card.title}.` : `Playing ${card.title}.` };
      }
      default: return null;
    }
  }
  const ACTION_VERBS = {
    roll: 'is rolling the dice…', keepRoll: 'keeps the roll.', rubPaw: 'rubs the paw — rerolling…', buy: 'is buying it.', decline: 'sends it to auction.',
    bid: 'bids.', pass: 'passes.', endTurn: 'ends the turn.', build: 'is building…', sell: 'is selling an upgrade…', mortgage: 'mortgages a deed.',
    unmortgage: 'lifts a mortgage.', payFine: 'pays the fine.', usePass: 'uses a Hold Pass.', payDebt: 'pays up.', proposeTrade: 'offers a trade.',
    acceptTrade: 'accepts the trade.', rejectTrade: 'declines the trade.',
  };
  function renderHud(committed) {
    const el = $('#turn-hud');
    if (!state || state.phase === 'gameOver') { el.hidden = true; return; }
    let h;
    if (committed) {
      const p = player(committed.pid);
      h = { p, text: ACTION_VERBS[committed.type] ? `${p.name} ${ACTION_VERBS[committed.type]}` : '' };
      if (!h.text) { el.hidden = true; return; }
    } else h = hudText(state);
    if (!h) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.toggle('is-wait', !!h.wait);
    el.style.setProperty('--pc', h.p ? pstyle(h.p).color : '#6b6259');
    const name = h.p && !committed && !h.wait ? `<strong>${esc(h.p.name)}</strong>` : '';
    el.innerHTML = `${h.p ? tokenSVG(h.p, 'hud-token') : '<span class="hud-token hud-anon" aria-hidden="true">?</span>'}<span class="hud-text">${name}${name ? ': ' : ''}${esc(h.text)}</span>`;
  }
  let panelKey = '';
  function renderShotPanel() {
    const el = $('#shot-panel');
    if (!el) return;
    const s = state;
    const hide = () => { el.hidden = true; panelKey = ''; };
    if (!s || !use3D() || s.phase === 'gameOver' || s.phase === 'preRoll' || s.phase === 'rolled' || s.phase === 'challenge') return hide();
    const cur = player(s.current);
    const i = s.phase === 'awaitBuy' ? s.pending.space : s.phase === 'auction' ? s.auction.space : cur.pos;
    const d = sp(i), pr = s.props[i], g = grp(i);
    const fresh = s.lastCard && s.lastCard.seq === s.seq - 1;
    let body = '';
    let tag = d.type === 'prop' ? (g.short || g.name) : d.type === 'transit' ? 'Transit' : d.type === 'utility' ? 'Utility' : 'Campus';
    if (s.phase === 'auction') {
      const au = s.auction;
      tag = 'Auction';
      body = `<p class="sp-big">${au.high ? `${money(au.high)} <small>by ${esc(player(au.bidder).name)}</small>` : `Opening bid ${money(R.minBid)}`}</p><p>${esc(player(au.active[au.turn]).name)} to bid · list price ${money(d.price)}</p>`;
    } else if (pr && pr.owner == null) {
      body = `<p class="sp-big">For sale · ${money(d.price)}</p>${d.type === 'prop' ? `<p>Rent ${money(d.base)} · full set ${money(d.base * 2)}</p>` : ''}`;
    } else if (pr) {
      const o = player(pr.owner);
      tag = `${tag} deed`;
      const lvl = d.type === 'prop' ? `<p>${pr.level > R.maxExpansions ? '★ Landmark Upgrade' : `${pr.level} of ${R.maxExpansions} Expansions`}</p>` : '';
      body = `<p class="sp-owner">${tokenSVG(o)} Owned by ${esc(o.name)}${pr.mortgaged ? ' · mortgaged' : ''}</p>${lvl}<p class="sp-big">Rent ${esc(currentRentText(i, true))}</p>`;
    } else if (i === R.holdIndex && cur.inHold) {
      body = '<p class="sp-big">In Academic Hold</p><p>Next turn: roll doubles, pay the fine, or use a Hold Pass.</p>';
    } else {
      body = `<p>${esc(d.note || spaceStatus(i))}</p>`;
    }
    if (fresh && s.phase !== 'auction') {
      body += `<div class="sp-card"><strong>${esc(D.DECKS[s.lastCard.deck].name)}</strong> ${esc(D.CARD_BY_ID[s.lastCard.id].text)}</div>`;
    }
    const key = `${i}|${pr ? pr.owner : ''}`;
    el.classList.toggle('is-new', panelKey !== '' && panelKey !== key);
    panelKey = key;
    el.style.setProperty('--g', g ? g.color : '#3a3430');
    el.innerHTML = `<div class="sp-band"><span class="sp-tag">${esc(tag)}</span><span class="sp-short">${esc(d.short)}</span></div><div class="sp-body">${d.short !== d.name ? `<p class="sp-full">${esc(d.name)}</p>` : ''}${body}</div>`;
    el.hidden = false;
  }

  /* ---------- actions ---------- */
  function btn(label, opts) {
    opts = opts || {};
    const cls = ['btn', opts.primary ? 'btn-primary' : '', opts.danger ? 'btn-danger' : '', opts.cls || ''].join(' ').trim();
    const data = opts.act ? `data-act='${esc(JSON.stringify(opts.act))}'` : opts.ui ? `data-ui="${opts.ui}"` : '';
    const key = opts.key ? `data-key="${opts.key}" aria-keyshortcuts="${opts.key.toUpperCase()}"` : '';
    const fk = `data-fk="act-${opts.fk || (opts.act ? opts.act.type + (opts.act.amount || '') : opts.ui)}"`;
    const dis = opts.disabled || busy ? 'disabled' : '';
    const title = opts.title ? `title="${esc(opts.title)}"` : '';
    const extra = opts.extra || '';
    return `<button type="button" class="${cls}" ${data} ${key} ${fk} ${dis} ${title} ${extra}>${label}${opts.key ? ` <kbd class="k" aria-hidden="true">${opts.key.toUpperCase()}</kbd>` : ''}</button>`;
  }

  function renderActions() {
    const el = $('#actions');
    el.classList.toggle('is-busy', busy);
    const s = state;
    if (s.phase === 'gameOver') {
      el.innerHTML = `<p class="act-title">Game over</p><div class="act-row primary">${btn('See results', { ui: 'results', primary: true })}</div>`;
      return;
    }
    const pid = E.actingPlayer(s);
    const actor = player(pid);
    if (online && !canPlay(pid)) {
      const message = isGuest() && !onlineRoom.guestPeer()?.ready ? (linkRooms ? 'Disconnected. Open Online Room and choose Reconnect.' : 'Disconnected. Open Online Room to rejoin with a new invite.')
        : online.pending ? 'Sending your move…' : `Waiting for ${actor.name}…`;
      el.innerHTML = `<p class="act-note" role="status">${esc(message)}</p>${phaseSummary()}`;
      return;
    }
    let html = '';
    if (actor.isBot) {
      html += `<div class="thinking">${tokenSVG(actor)}<span>${esc(actor.name)} (computer) is ${botVerb()}</span><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></div>`;
      html += phaseSummary(true);
      el.innerHTML = html;
      return;
    }
    if (pid !== s.current && !online) {
      html += `<div class="handoff">${tokenSVG(actor)}<span>Pass the device to <strong>${esc(actor.name)}</strong> — it’s their decision.</span></div>`;
    }
    html += phaseControls(pid);
    el.innerHTML = html;
    const sig = `${s.seq}|${s.phase}|${pid}`;
    if (!busy && sig !== actionsSig) { actionsSig = sig; actionsChangedAt = performance.now(); }
  }
  function botVerb() {
    switch (state.phase) {
      case 'auction': return 'considering a bid';
      case 'debt': return 'raising funds';
      case 'awaitBuy': return 'deciding whether to buy';
      case 'trade': return 'reviewing the trade';
      case 'rolled': return 'deciding whether to Rub the Paw';
      case 'challenge': return 'playing a Cougar Challenge';
      default: return 'taking their turn';
    }
  }
  function phaseSummary() {
    const s = state;
    if (s.phase === 'auction') return auctionBox(false);
    if (s.phase === 'trade') return tradeSummary();
    if (s.phase === 'debt') return debtNote();
    if (s.phase === 'challenge') return challengeNote();
    return '';
  }
  function challengeNote() {
    const c = state.challenge, card = D.CARD_BY_ID[c.cardId];
    return `<p class="act-title">${esc(card.title)}</p><p class="act-note">${esc(player(c.pid).name)}${c.opp != null ? ` vs. ${esc(player(c.opp).name)}` : ''} · ${c.stage === 'offer' ? 'deciding' : c.stage === 'play' ? 'in progress' : 'finished'}</p>`;
  }
  function exploreHere() {
    const s = state, l = s.landed;
    if (!l || l.pid !== s.current || l.turn !== (s.turnId || 0) || !D.EXPLORE[l.space]) return null;
    if (player(s.current).pos !== l.space || player(s.current).isBot) return null;
    return l.space;
  }
  function exploreButton() {
    const i = exploreHere();
    return i == null ? '' : `<div class="act-row">${btn(`Explore ${esc(sp(i).short)}`, { ui: 'explore', key: 'x', cls: 'btn-explore' })}</div>`;
  }
  function manageButtons(opts) {
    const pid = E.manager(state);
    const has = pid != null && E.propsOf(state, pid).length > 0;
    let h = btn(opts && opts.raise ? 'Sell / mortgage' : 'Manage deeds', { ui: 'manage', key: 'm', disabled: !has, title: has ? '' : 'You don’t own any deeds yet.' });
    if (!opts || !opts.noTrade) {
      const partners = state.players.filter((p) => !p.bankrupt && p.id !== state.current).length;
      h += btn('Trade', { ui: 'trade', key: 't', disabled: !partners });
    }
    return `<div class="act-row">${h}</div>`;
  }
  function phaseControls(pid) {
    const s = state, p = player(pid);
    switch (s.phase) {
      case 'preRoll': {
        if (p.inHold) {
          const tryN = p.holdTurns + 1;
          let h = `<p class="act-title">In Academic Hold</p><p class="act-note">Try ${tryN} of ${R.maxHoldAttempts}. Roll doubles to leave${tryN === R.maxHoldAttempts ? ' — if you miss, you must pay the fine and move' : ''}, or pay to leave now.</p>`;
          h += `${multControl(pid)}<div class="act-row primary">${btn('Roll for doubles', { act: { type: 'roll' }, primary: true, key: 'r' })}</div>`;
          let row = btn(`Pay ${money(R.holdFine)} fine`, { act: { type: 'payFine' }, disabled: p.cash < R.holdFine, title: p.cash < R.holdFine ? 'Not enough cash.' : '' });
          if (p.passes.length) row += btn(`Use Hold Pass (${p.passes.length})`, { act: { type: 'usePass' } });
          h += `<div class="act-row">${row}</div>`;
          return h + manageButtons();
        }
        const again = s.extraRoll;
        return `${again ? '<p class="act-note"><strong>Doubles!</strong> Roll again.</p>' : ''}${multControl(pid)}<div class="act-row primary">${btn(again ? 'Roll again' : `Roll dice${multFor(pid) > 1 ? ` ×${multFor(pid)}` : ''}`, { act: { type: 'roll' }, primary: true, key: 'r' })}</div>${again ? exploreButton() : ''}${manageButtons()}`;
      }
      case 'awaitBuy': {
        const i = s.pending.space, d = sp(i);
        const short = p.cash < d.price;
        let h = `<p class="act-title">${esc(d.short)} is for sale</p>`;
        h += `<p class="act-note">${esc(d.name)} · ${money(d.price)}${d.type === 'prop' ? ` · base rent ${money(d.base)}` : ''}. <button type="button" class="linklike" data-deed="${i}" data-fk="buy-deed">View deed</button></p>`;
        if (short) h += `<p class="act-note warn">You have ${money(p.cash)}. Mortgage or sell to raise ${money(d.price - p.cash)}, or send it to auction.</p>`;
        h += `<div class="act-row primary">${btn(`Buy for ${money(d.price)}`, { act: { type: 'buy' }, primary: true, key: 'b', disabled: short })}</div>`;
        h += `<div class="act-row">${btn('Decline &amp; auction', { act: { type: 'decline' }, key: 'a' })}</div>`;
        return h + manageButtons({ noTrade: true, raise: short });
      }
      case 'auction': return auctionBox(true);
      case 'postRoll':
        return `<div class="act-row primary">${btn('End turn', { act: { type: 'endTurn' }, primary: true, key: 'e' })}</div>${exploreButton()}${manageButtons()}`;
      case 'rolled': {
        const d = s.rolled.dice, sum = d[0] + d[1], to = (p.pos + sum) % 40;
        const third = d[0] === d[1] && s.doubles >= 2;
        return `<p class="act-title">You rolled ${d[0]} + ${d[1]} = ${sum}${d[0] === d[1] ? ' (doubles)' : ''}</p>
          <p class="act-note">${third ? 'That would be your third doubles in a row — straight to Academic Hold.' : `Moving ${sum} lands on <b>${esc(sp(to).short)}</b>. ${esc(spaceStatus(to))}`}</p>
          <p class="act-note">You have Rub the Paw (${p.paws.length}). Reroll both dice before moving? The new roll decides movement and doubles.</p>
          <div class="act-row primary">${btn(`Keep roll — move ${sum}`, { act: { type: 'keepRoll' }, primary: true, key: 'k' })}</div>
          <div class="act-row">${btn('Rub the Paw — reroll', { act: { type: 'rubPaw' }, key: 'u', cls: 'btn-paw' })}</div>`;
      }
      case 'challenge':
        return `${challengeNote()}<div class="act-row primary">${btn('Open the challenge', { ui: 'challenge', primary: true, key: 'c' })}</div>`;
      case 'debt': {
        const d = s.debts[0];
        let h = debtNote();
        h += `<div class="act-row primary">${btn(`Pay ${money(d.total)}`, { act: { type: 'payDebt' }, primary: true, key: 'p', disabled: p.cash < d.total })}</div>`;
        h += `<div class="act-row">${btn('Sell / mortgage', { ui: 'manage', key: 'm', disabled: !E.propsOf(s, pid).length })}${btn('Declare bankruptcy', { ui: 'bankrupt', danger: true })}</div>`;
        return h;
      }
      case 'trade': {
        return `${tradeSummary()}<div class="act-row">${btn('Accept trade', { act: { type: 'acceptTrade' }, primary: true })}${btn('Decline', { act: { type: 'rejectTrade' } })}</div>`;
      }
      default: return '';
    }
  }
  function debtNote() {
    const s = state, d = s.debts[0], p = player(d.debtor);
    const to = d.payees.length === 1 ? (d.payees[0].to == null ? 'the bank' : player(d.payees[0].to).name) : d.payees.map((x) => (x.to == null ? 'the bank' : player(x.to).name)).join(', ');
    const short = Math.max(0, d.total - p.cash);
    return `<p class="act-title">${esc(p.name)} owes ${money(d.total)}</p>
      <p class="act-note">To ${esc(to)} for ${esc(d.reason)}. Cash on hand: ${money(p.cash)}.</p>
      ${short ? `<p class="act-note warn">Raise ${money(short)} more by selling Expansions or mortgaging deeds — or declare bankruptcy.</p>` : '<p class="act-note">You have enough now. Pay to continue.</p>'}`;
  }
  function auctionBox(interactive) {
    const s = state, au = s.auction, d = sp(au.space);
    const pid = au.active[au.turn], p = player(pid);
    const min = Math.max(R.minBid, au.high + 1);
    let h = `<div class="auction-box"><p class="act-title">Auction · ${esc(d.short)}</p>
      <p class="act-note">${esc(d.name)} · list price ${money(d.price)} · <button type="button" class="linklike" data-deed="${au.space}" data-fk="auction-deed">View deed</button></p>
      <div><span class="label">High bid</span><span class="auction-high">${au.bidder != null ? `${money(au.high)}</span> <span class="muted">by ${esc(player(au.bidder).name)}</span>` : 'No bids yet</span>'}</div>
      <ul class="bidders" aria-label="Bidders still in">${au.active.map((b, k) => `<li class="${k === au.turn ? 'now' : ''}">${tokenSVG(player(b))}${esc(player(b).name)}${k === au.turn ? ' · bidding' : ''}</li>`).join('')}</ul>`;
    if (interactive) {
      const opts = [...new Set([min, au.high + 10, au.high + 50, au.high + 100].map((v) => Math.max(min, v)))].filter((v) => v <= p.cash).slice(0, 3);
      h += `<p class="act-note"><strong>${esc(p.name)}</strong>, bid at least ${money(min)} (cash ${money(p.cash)}) or drop out.</p>`;
      if (opts.length) {
        h += `<div class="act-row">${opts.map((v, k) => btn(`Bid ${money(v)}`, { act: { type: 'bid', amount: v }, primary: k === 0, fk: 'bid' + k })).join('')}</div>`;
        h += `<form class="custom-bid" data-ui-form="bid"><label class="sr-only" for="bid-input">Custom bid in dollars</label>
          <input class="bid-input" id="bid-input" data-fk="bid-input" type="number" inputmode="numeric" min="${min}" max="${p.cash}" step="1" placeholder="Custom bid (${money(min)}–${money(p.cash)})" ${busy ? 'disabled' : ''}>
          <button type="submit" class="btn" ${busy ? 'disabled' : ''}>Bid</button></form>`;
      } else {
        h += `<p class="act-note warn">${esc(p.name)} can’t cover the minimum bid.</p>`;
      }
      h += `<div class="act-row">${btn('Pass (drop out)', { act: { type: 'pass' }, key: 'x' })}</div>`;
    }
    return h + '</div>';
  }
  function tradeSummary() {
    const t = state.trade, A = player(t.from), B = player(t.to);
    const side = (x) => {
      const items = x.props.map((i) => `<li>${esc(sp(i).short)}${state.props[i].mortgaged ? ' <span class="muted">(mortgaged)</span>' : ''}</li>`);
      if (x.cash) items.push(`<li>${money(x.cash)}</li>`);
      if (x.passes.length) items.push(`<li>${plural(x.passes.length, 'Hold Pass')}</li>`);
      return items.length ? `<ul>${items.join('')}</ul>` : '<p class="muted">Nothing</p>';
    };
    return `<p class="act-title">Trade offer</p>
      <p class="act-note"><strong>${esc(B.name)}</strong>, ${esc(A.name)} proposes:</p>
      <div class="trade-summary"><div><span class="label">${esc(A.name)} gives</span>${side(t.give)}</div><div><span class="label">${esc(B.name)} gives</span>${side(t.get)}</div></div>`;
  }

  /* ---------- side panes ---------- */
  function renderPlayers() {
    const s = state;
    const html = s.players.map((p) => {
      const props = E.propsOf(s, p.id);
      const badges = [];
      if (p.id === s.current && s.phase !== 'gameOver') badges.push('<span class="badge badge-turn">Turn</span>');
      if (p.isBot) badges.push('<span class="badge">Computer</span>');
      if (p.inHold) badges.push('<span class="badge badge-hold">Academic Hold</span>');
      if (p.bankrupt) badges.push('<span class="badge badge-out">Bankrupt</span>');
      if (p.passes.length) badges.push(`<span class="badge">${plural(p.passes.length, 'Hold Pass')}</span>`);
      if (p.paws && p.paws.length) badges.push(`<span class="badge badge-paw">Rub the Paw ×${p.paws.length}</span>`);
      return `<article class="pcard ${p.id === s.current && s.phase !== 'gameOver' ? 'is-current' : ''} ${p.bankrupt ? 'is-bankrupt' : ''}" style="--pc:${pstyle(p).color}" aria-label="${esc(p.name)}">
        <div class="pcard-head">${pic(p, 'pic-sm')}<div><div class="pcard-name">${esc(p.name)}</div><div class="badges">${badges.join('')}</div></div>
          <div class="pcard-money" data-cash-of="${p.id}"><strong>${money(p.cash)}</strong><span>net worth ${money(E.netWorth(s, p.id))}</span></div></div>
        ${p.bankrupt ? '' : `<div class="pcard-meta">On ${esc(sp(p.pos).short)}, ${plural(props.length, 'deed')}, ${plural(E.expansionsOwned(s, p.id), 'Expansion')}</div>`}
        ${props.length ? `<div class="chips">${deedChips(props)}</div>` : ''}
      </article>`;
    }).join('');
    $('#pane-players').innerHTML = `<div class="pcards">${html}</div><p class="muted" style="font-size:13px;margin:10px 2px 0">Bank: ${s.bankExpansions} of ${R.expansionSupply} Expansion pieces and ${s.bankLandmarks} of ${R.landmarkSupply} Landmark Upgrades left.</p>`;
  }
  function deedChips(props) {
    return props.slice().sort((a, b) => a - b).map((i) => {
      const pr = state.props[i], g = grp(i);
      const color = g ? g.color : '#57534e';
      const lv = pr.level ? ` <span class="lv">×${pr.level}</span>` : '';
      return `<button type="button" class="chip ${pr.mortgaged ? 'is-mortgaged' : ''}" style="--g:${color}" data-deed="${i}" data-fk="chip-${i}-${pr.owner}" aria-label="${esc(sp(i).name)}${pr.mortgaged ? ', mortgaged' : ''}${pr.level ? `, ${plural(pr.level, 'Expansion')}` : ''}">${esc(sp(i).short)}${lv}${pr.mortgaged ? ' <span class="lv">M</span>' : ''}</button>`;
    }).join('');
  }
  function renderSpaces() {
    const s = state;
    const filters = [['all', 'All'], ['deeds', 'Deeds'], ['sale', 'For sale'], ['mine', 'Current player’s']];
    const rows = D.SPACES.filter((x) => {
      const pr = s.props[x.i];
      if (spaceFilter === 'deeds') return !!pr;
      if (spaceFilter === 'sale') return pr && pr.owner == null;
      if (spaceFilter === 'mine') return pr && pr.owner === s.current;
      return true;
    }).map((x) => {
      const pr = s.props[x.i], g = grp(x.i);
      const here = s.players.filter((p) => !p.bankrupt && p.pos === x.i);
      let right = '';
      if (pr) {
        right = pr.owner == null
          ? `<strong>${money(x.price)}</strong><span class="muted">for sale</span>`
          : `<span class="owner">${tokenSVG(player(pr.owner))}${esc(player(pr.owner).name)}</span><span>${pr.mortgaged ? 'Mortgaged' : `Rent ${esc(currentRentText(x.i, true))}`}${pr.level ? ` · ${pr.level} Exp.` : ''}</span>`;
      } else if (x.type === 'tax') right = `<span>Pay ${money(x.amount)}</span>`;
      const typeLabel = { prop: g ? g.name : '', transit: 'Transit', utility: 'Utility', card: 'Card', tax: 'Fee', go: 'Corner', hold: 'Corner', park: 'Corner', gotohold: 'Corner' }[x.type];
      return `<li><button type="button" class="space-row ${here.length ? 'has-tokens' : ''}" style="--g:${g ? g.color : x.type === 'transit' || x.type === 'utility' ? '#57534e' : 'transparent'}" data-deed="${x.i}" data-fk="row-${x.i}">
        <span class="sw" aria-hidden="true"></span><span class="num">${x.i}</span>
        <span class="nm"><strong>${esc(x.short)}${here.length ? `<span class="here" aria-label="Here: ${esc(here.map((p) => p.name).join(', '))}">${here.map((p) => tokenSVG(p)).join('')}</span>` : ''}</strong><span>${esc(x.short !== x.name ? x.name : typeLabel)}${x.short !== x.name && typeLabel ? ' · ' + esc(typeLabel) : ''}</span></span>
        <span class="rt">${right}</span></button></li>`;
    }).join('');
    $('#pane-spaces').innerHTML = `<div class="spaces-filter" role="group" aria-label="Filter spaces">${filters.map(([k, l]) => `<button type="button" class="btn btn-small" data-filter="${k}" data-fk="filter-${k}" aria-pressed="${spaceFilter === k}">${l}</button>`).join('')}</div>
      <ol class="space-list">${rows || '<li class="muted">Nothing to show.</li>'}</ol>`;
  }
  function renderLog() {
    const items = state.log.slice().reverse().map((l) => `<li class="k-${l.kind}">${esc(l.text)}</li>`).join('');
    $('#log-list').innerHTML = items;
  }

  /* ---------- tabs ---------- */
  function setTab(tab) {
    if (tab === 'board' && isDesktop()) tab = 'players';
    $('#layout').dataset.tab = tab;
    for (const t of $$('.tab')) {
      const on = t.dataset.tab === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
    }
    if (tab === 'board') requestAnimationFrame(fitBoard);
  }

  /* ---------- dialogs ---------- */
  function openDialog(d) {
    if (!d.open) d.showModal();
  }
  function closeDialog(d) { if (d.open) d.close(); }

  function openDeed(i) {
    const dlg = $('#dlg-deed');
    dlg.dataset.i = i;
    renderDeed();
    openDialog(dlg);
    const first = $('[data-close]', dlg);
    if (first) first.focus();
  }
  function renderDeed() {
    const dlg = $('#dlg-deed');
    if (!state) return;
    const i = Number(dlg.dataset.i), s = sp(i), pr = state.props[i], g = grp(i);
    const close = '<button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button>';
    if (!pr) {
      let body = esc(s.note || '');
      if (s.type === 'card') body = `Draw the top ${esc(s.name)} card and follow it. ${D.DECKS[s.deck].cards.length - state.players.reduce((n, p) => n + p.passes.filter((c) => c.startsWith(s.deck)).length, 0)} cards in the deck.`;
      if (s.type === 'tax') body = `Pay ${money(s.amount)} to the bank when you land here.`;
      const here = state.players.filter((p) => !p.bankrupt && p.pos === i).map((p) => p.name);
      dlg.innerHTML = `<div class="dialog-head deed-plain"><h2 id="deed-title">${esc(s.name)}</h2>${close}</div>
        <div class="dialog-body"><p>${body}</p>${here.length ? `<p class="muted">Here now: ${esc(here.join(', '))}</p>` : ''}</div>`;
      dlg.querySelector('.dialog-head [data-close]').style.color = '#fff';
      return;
    }
    const owner = pr.owner != null ? player(pr.owner) : null;
    const color = g ? g.color : '#3a3430';
    const rows = rentRows(i).map((r) => `<tr class="${r.current ? 'is-current' : ''}"><td>${esc(r.label)}</td><td>${r.value}</td></tr>`).join('');
    const typeName = g ? g.name : s.type === 'transit' ? 'Transit' : 'Utility';
    const facts = [
      ['Owner', owner ? `${tokenSVG(owner)}${esc(owner.name)}` : 'Bank (for sale)'],
      ['Current rent', esc(currentRentText(i)), true],
      ['Status', pr.owner == null ? 'Unowned' : pr.mortgaged ? 'Mortgaged' : 'Active'],
      s.type === 'prop'
        ? ['Upgrade level', `${levelPips(pr.level)} ${pr.level > R.maxExpansions ? 'Landmark Upgrade' : `${pr.level} of ${R.maxExpansions} Expansions`}`]
        : ['Price', money(s.price)],
      ['Mortgage value', money(E.mortgageValue(i))],
      [s.type === 'prop' ? 'Expansion cost' : 'Price', s.type === 'prop' ? `${money(E.buildCost(i))} each` : money(s.price)],
    ];
    if (s.type === 'prop') facts.push(['Price', money(s.price)]);
    if (g) facts.push(['Buildings in this set', `<span class="set-list">${g.members.map((m) => (m === i ? `<u>${esc(sp(m).short)}</u>` : esc(sp(m).short))).join(' · ')}</span>`, false, 'is-wide']);
    if (pr.mortgaged) facts.push(['Lift mortgage', money(E.unmortgageCost(i))]);
    let actions = '';
    const mgr = E.manager(state);
    if (owner && mgr === owner.id && !owner.isBot && !busy && canPlay(mgr)) actions = deedActionButtons(i, owner.id, 'deed');
    dlg.innerHTML = `<div class="deed-band" style="--g:${color}"><p class="eyebrow">${esc(typeName)}</p><h2 id="deed-title">${esc(s.short)}</h2>${s.short !== s.name ? `<p class="full">${esc(s.name)}</p>` : ''}</div>
      <div class="dialog-body">
        <div class="deed-facts">${facts.map((f) => `<div class="fact ${f[2] ? 'is-key' : ''} ${f[3] || ''}"><span class="label">${f[0]}</span><strong>${f[1]}</strong></div>`).join('')}</div>
        <table class="rent-table"><caption class="sr-only">Rent schedule</caption><thead><tr><th scope="col">Situation</th><th scope="col">Rent</th></tr></thead><tbody>${rows}</tbody></table>
        ${actions}
      </div>
      <div class="dialog-foot"><button type="button" class="btn" data-close>Close</button></div>`;
  }
  function levelPips(level) {
    const label = level > R.maxExpansions ? 'Landmark Upgrade' : `${level} of ${R.maxExpansions} Expansions`;
    if (level > R.maxExpansions) return `<span class="level-pips is-landmark" role="img" aria-label="${label}">★ Landmark</span>`;
    return `<span class="level-pips" role="img" aria-label="${label}">${Array.from({ length: R.maxExpansions }, (_, n) => `<i class="${n < level ? 'on' : ''}"></i>`).join('')}</span>`;
  }
  function deedActionButtons(i, pid, where) {
    const s = sp(i), pr = state.props[i];
    const out = [];
    const why = [];
    const add = (label, type, reason) => {
      out.push(btn(label, { act: { type, space: i }, disabled: !!reason, title: reason || '', fk: `${where}-${type}-${i}` }));
      if (reason) why.push(`${label.replace(/ \(.*/, '')}: ${reason}`);
    };
    if (s.type === 'prop') {
      add(`${pr.level === R.maxExpansions ? 'Build Landmark' : 'Build'} (${money(E.buildCost(i))})`, 'build', E.whyNotBuild(state, pid, i));
      add(`${pr.level > R.maxExpansions ? 'Sell Landmark' : 'Sell'} (+${money(Math.floor(E.buildCost(i) / 2))})`, 'sell', E.whyNotSell(state, pid, i));
    }
    if (pr.mortgaged) add(`Unmortgage (−${money(E.unmortgageCost(i))})`, 'unmortgage', E.whyNotUnmortgage(state, pid, i));
    else add(`Mortgage (+${money(E.mortgageValue(i))})`, 'mortgage', E.whyNotMortgage(state, pid, i));
    if (where === 'manage') return { buttons: out.join(''), why };
    return `<div class="deed-actions">${out.join('')}${why.length ? `<p class="why">${why.map(esc).join('<br>')}</p>` : ''}</div>`;
  }

  function openManage() {
    const pid = E.manager(state);
    if (pid == null || player(pid).isBot || !canPlay(pid)) return;
    renderManage();
    openDialog($('#dlg-manage'));
    const b = $('#dlg-manage [data-close]'); if (b) b.focus();
  }
  function renderManage() {
    const dlg = $('#dlg-manage');
    const pid = E.manager(state);
    if (pid == null || player(pid).isBot || !canPlay(pid)) { closeDialog(dlg); return; }
    const p = player(pid);
    const mine = E.propsOf(state, pid);
    const groups = {};
    for (const i of mine) {
      const key = sp(i).group || sp(i).type;
      (groups[key] = groups[key] || []).push(i);
    }
    const order = [...Object.keys(D.GROUPS), 'transit', 'utility'];
    const debt = state.phase === 'debt' ? state.debts[0] : null;
    const body = order.filter((k) => groups[k]).map((k) => {
      const g = D.GROUPS[k];
      const color = g ? g.color : '#57534e';
      const full = g ? E.ownsGroup(state, pid, k) : false;
      const title = g ? `${g.name} <span class="muted">${full ? 'whole group — can expand' : `${groups[k].length} of ${g.members.length} owned`}</span>` : (k === 'transit' ? 'Transit' : 'Utilities');
      return `<section class="manage-group" style="--g:${color}"><h3>${title}</h3>${groups[k].map((i) => {
        const pr = state.props[i];
        const { buttons, why } = deedActionButtons(i, pid, 'manage');
        return `<div class="mrow"><div class="nm"><button type="button" class="linklike" data-deed="${i}" data-fk="m-deed-${i}">${esc(sp(i).short)}</button><small>${pr.mortgaged ? 'Mortgaged' : `Rent ${esc(currentRentText(i, true))}`}</small></div>
          <div>${sp(i).type === 'prop' ? levelPips(pr.level) : ''}</div>
          <div class="btns" title="${esc(why.join(' · '))}">${buttons}</div></div>`;
      }).join('')}</section>`;
    }).join('');
    dlg.innerHTML = `<div class="dialog-head"><h2 id="manage-title">Manage deeds — ${esc(p.name)}</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <div class="dialog-body">
        <div class="manage-summary"><span>Cash <strong>${money(p.cash)}</strong></span><span>Expansion pieces in bank <strong>${state.bankExpansions}/${R.expansionSupply}</strong></span><span>Landmark Upgrades <strong>${state.bankLandmarks}/${R.landmarkSupply}</strong></span>
        ${debt ? `<span>Owed <strong>${money(debt.total)}</strong>${p.cash < debt.total ? ` · raise <strong>${money(debt.total - p.cash)}</strong> more` : ' · <strong>ready to pay</strong>'}</span>` : ''}</div>
        ${state.bankExpansions === 0 ? '<p class="act-note warn" style="margin-bottom:12px">The bank is out of Expansion pieces. Nobody can build until someone sells.</p>' : ''}
        ${body || '<p class="muted">You don’t own any deeds yet.</p>'}
        <p class="muted" style="font-size:13px">Build and sell evenly within a group. Selling returns half the Expansion cost. Mortgaging pays half the deed price; lifting it costs that plus 10%.</p>
      </div>
      <div class="dialog-foot"><button type="button" class="btn btn-primary" data-close>Done</button></div>`;
  }

  /* trade dialog */
  let tradeDraft = null;
  function openTrade() {
    const s = state;
    if (!['preRoll', 'postRoll'].includes(s.phase) || player(s.current).isBot || !canPlay(s.current)) return;
    const partners = s.players.filter((p) => !p.bankrupt && p.id !== s.current);
    if (!partners.length) return;
    tradeDraft = { to: partners[0].id, give: { props: [], cash: 0, passes: [] }, get: { props: [], cash: 0, passes: [] } };
    renderTrade();
    openDialog($('#dlg-trade'));
    const first = $('#dlg-trade input[name="partner"]:checked'); if (first) first.focus();
  }
  function renderTrade() {
    const s = state, me = player(s.current), them = player(tradeDraft.to);
    const partners = s.players.filter((p) => !p.bankrupt && p.id !== s.current);
    const col = (p, side, who) => {
      const props = E.propsOf(s, p.id).sort((a, b) => a - b);
      const items = props.map((i) => {
        const locked = E.tradeLocked(s, i);
        const g = grp(i);
        const checked = tradeDraft[side].props.includes(i);
        return `<label class="trade-item ${locked ? 'locked' : ''}"><input type="checkbox" data-side="${side}" data-prop="${i}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
          <span class="sw" style="--g:${g ? g.color : '#57534e'}"></span><span>${esc(sp(i).short)} <small>${money(sp(i).price)}${s.props[i].mortgaged ? ' · mortgaged' : ''}${locked ? ' · sell Expansions first' : ''}</small></span></label>`;
      }).join('') || '<p class="muted">No deeds.</p>';
      const passes = p.passes.map((c) => `<label class="trade-item"><input type="checkbox" data-side="${side}" data-pass="${c}" ${tradeDraft[side].passes.includes(c) ? 'checked' : ''}> Hold Pass <small>(${esc(D.DECKS[c[0]].name)})</small></label>`).join('');
      return `<div class="trade-col"><h3>${who}</h3>${items}${passes}
        <label class="trade-cash">Cash (up to ${money(p.cash)})<input class="input" type="number" inputmode="numeric" min="0" max="${p.cash}" step="1" data-side="${side}" data-cash value="${tradeDraft[side].cash || ''}" placeholder="0"></label></div>`;
    };
    const why = E.whyNotTrade(s, tradeDraft);
    const dlg = $('#dlg-trade');
    dlg.innerHTML = `<div class="dialog-head"><h2 id="trade-title">Propose a trade</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <form class="dialog-body" id="trade-form">
        <fieldset><legend>Trade with</legend><div class="trade-partners">${partners.map((p) => `<label>${tokenSVG(p)}<input type="radio" name="partner" value="${p.id}" ${p.id === tradeDraft.to ? 'checked' : ''}>${esc(p.name)}${p.isBot ? ' <small class="muted">(computer)</small>' : ''}</label>`).join('')}</div></fieldset>
        <div class="trade-cols">${col(me, 'give', `${esc(me.name)} gives`)}${col(them, 'get', `${esc(them.name)} gives`)}</div>
        <p class="trade-status ${why ? 'bad' : ''}" id="trade-status" aria-live="polite">${why ? esc(why) : `Ready to send to ${esc(them.name)}.`}</p>
      </form>
      <div class="dialog-foot"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn btn-primary" id="btn-send-trade" ${why ? 'disabled' : ''}>Send offer</button></div>`;
  }
  function updateTradeStatus() {
    const why = E.whyNotTrade(state, tradeDraft);
    const st = $('#trade-status');
    st.className = 'trade-status' + (why ? ' bad' : '');
    st.textContent = why || `Ready to send to ${player(tradeDraft.to).name}.`;
    $('#btn-send-trade').disabled = !!why;
  }

  /* menu */
  function openMenu() {
    const dlg = $('#dlg-menu');
    const over = state && state.phase === 'gameOver';
    dlg.innerHTML = `<div class="dialog-head"><h2 id="menu-title">Menu</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <div class="dialog-body"><div class="menu-list">
        <button type="button" class="btn btn-primary" data-close>Back to game</button>
        <button type="button" class="btn" data-menu="help">How to Play</button>
        <button type="button" class="btn" data-menu="album">📒 Sticker album</button>
        <label class="field"><span>Computer player speed</span><select id="menu-speed">${['relaxed', 'normal', 'fast'].map((v) => `<option value="${v}" ${prefs.speed === v ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" id="menu-motion" ${prefs.reduceMotion ? 'checked' : ''}> Reduce motion</label>
        <label class="check"><input type="checkbox" id="menu-throws" ${prefs.throws !== false ? 'checked' : ''}> Throwing for fun</label>
        ${state ? houseSummary(state) : ''}
        ${over || isGuest() ? '' : '<button type="button" class="btn btn-danger" data-menu="end">End game now (rank by net worth)</button>'}
        ${online ? '<button type="button" class="btn" data-menu="room">Online Room</button>' : '<button type="button" class="btn" data-menu="quit">Save &amp; return to title</button>'}
      </div>${online ? '' : '<p class="muted" style="font-size:13px">Your game is saved on this device after every action.</p>'}</div>`;
    openDialog(dlg);
    $('[data-close]', dlg).focus();
  }

  function houseSummary(s) {
    const r = E.normRules(s.rules);
    const on = (b) => (b ? 'on' : 'off');
    const items = [
      `Starting cash ${money(r.startCash)}`, `GO salary ${money(r.goSalary)}`, `Auctions ${on(r.auctions)}`, `Roll multiplier ${on(r.multiplier)}`,
      `Challenge Boxes ${on(r.challenges)}`, `Park jackpot ${r.parkPot ? `on (${money(s.pot || 0)})` : 'off'}`,
      s.players.some((p) => p.isBot) ? `Computer players: ${r.botLevel}` : null,
    ].filter(Boolean);
    return `<div class="house-summary"><span class="label">This game's rules</span><ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
  }
  function confirmBox({ title, body, ok, danger }) {
    return new Promise((resolve) => {
      const dlg = $('#dlg-confirm');
      dlg.innerHTML = `<div class="dialog-head"><h2 id="confirm-title">${esc(title)}</h2></div>
        <div class="dialog-body"><p>${esc(body)}</p></div>
        <div class="dialog-foot"><button type="button" class="btn" data-answer="no">Cancel</button><button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-answer="yes">${esc(ok)}</button></div>`;
      const done = (v) => { dlg.removeEventListener('close', onClose); closeDialog(dlg); resolve(v); };
      const onClose = () => resolve(false);
      dlg.addEventListener('close', onClose, { once: true });
      dlg.onclick = (e) => { const a = e.target.closest('[data-answer]'); if (a) done(a.dataset.answer === 'yes'); };
      openDialog(dlg);
      $('[data-answer="no"]', dlg).focus();
    });
  }

  function refreshDialogs() {
    if ($('#dlg-deed').open) renderDeed();
    if ($('#dlg-manage').open) {
      const fk = document.activeElement && document.activeElement.dataset.fk;
      renderManage();
      const el = fk && document.querySelector(`#dlg-manage [data-fk="${CSS.escape(fk)}"]`);
      (el && !el.disabled ? el : $('#dlg-manage [data-close]'))?.focus();
    }
    if ($('#dlg-trade').open && (!['preRoll', 'postRoll'].includes(state.phase) || !canPlay(state.current))) closeDialog($('#dlg-trade'));
  }

  /* ---------- Cougar Challenge dialog ---------- */
  let practice = null;          // { game, card, puzzle, progress, draft } — local only, never saved
  let cdraft = {}, cdraftKey = '';
  let coverOk = '';             // handoff key the current private chooser has confirmed
  function challengeKey(c, t) { return `${c.cardId}|${c.seed}|${t ? t.role + t.round + t.kind : 'x'}`; }
  function buildVM() {
    if (practice) {
      const t = Ch.turn(practice.game, practice.puzzle, practice.progress);
      const g = Ch.GAMES[practice.game];
      const me = player(state.current);
      return {
        mode: 'practice', game: practice.game, card: practice.card, puzzle: practice.puzzle, progress: practice.progress, turn: t,
        stage: t ? 'play' : 'result', outcome: t ? null : Ch.outcome(practice.game, practice.puzzle, practice.progress),
        summary: t ? null : Ch.summary(practice.game, practice.puzzle, practice.progress, { c: me.name, o: 'Practice Coog' }),
        duel: g.duel, names: { c: me.name, o: 'Practice Coog' }, tokens: { c: pic(me, 'pic-lg'), o: '<span class="pc-bot">PC</span>' },
        actorName: me.name, actorHuman: true, actorToken: tokenSVG(me), needCover: false, draft: cdraft, deckName: 'Practice',
        stakes: 'practice', payouts: [], playerName: (pid) => player(pid).name,
      };
    }
    const c = state.challenge;
    if (!c) return null;
    const card = D.CARD_BY_ID[c.cardId];
    const t = c.stage === 'play' ? E.challengeTurn(state) : null;
    const actor = player(E.actingPlayer(state));
    const duel = c.opp != null;
    const bothHuman = duel && !player(c.pid).isBot && !player(c.opp).isBot;
    const key = challengeKey(c, t);
    if (key !== cdraftKey) { cdraftKey = key; cdraft = {}; }
    return {
      mode: 'real', game: c.game, card, puzzle: c.puzzle, progress: c.progress, turn: t, stage: c.stage, outcome: c.outcome,
      summary: c.summary, payouts: c.payouts, duel, stakes: c.stakes, deckName: D.DECKS[c.deck].name,
      boost: c.pid === state.current ? (state.mult || 1) : 1,
      names: { c: player(c.pid).name, o: duel ? player(c.opp).name : '' },
      tokens: { c: pic(player(c.pid), 'pic-lg'), o: duel ? pic(player(c.opp), 'pic-lg') : '' },
      actorName: actor.name, actorHuman: !actor.isBot && !busy && canPlay(actor.id), actorToken: tokenSVG(actor),
      needCover: !!(!online && bothHuman && t && t.kind === 'choose' && coverOk !== key && !actor.isBot),
      draft: cdraft, playerName: (pid) => player(pid).name,
    };
  }
  function renderChallenge() {
    const dlg = $('#dlg-challenge');
    const vm = buildVM();
    if (!vm) return;
    const fk = document.activeElement && dlg.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    dlg.innerHTML = CUI.view(vm);
    if (online && !practice) {
      const roomButton = document.createElement('button');
      roomButton.type = 'button';
      roomButton.className = 'btn btn-small cg-room';
      roomButton.textContent = 'Online Room';
      roomButton.addEventListener('click', () => onlineRoom.open());
      dlg.append(roomButton);
    }
    dlg.classList.toggle('is-practice', vm.mode === 'practice');
    hydratePortraits(dlg);
    $$('#dlg-challenge button').forEach((b, k) => { if (!b.dataset.fk) b.dataset.fk = 'cg' + k + (b.dataset.cdraft || '') + (b.dataset.val || ''); });
    const again = fk && dlg.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    const target = again && !again.disabled ? again : dlg.querySelector('.cg-lock:not(:disabled), [data-cui]:not(:disabled), [data-cmove]:not(:disabled), [data-cdraft]:not(:disabled)');
    if (target && !busy) target.focus({ preventScroll: true });
    if (vm.stage === 'result' && vm.game === 'robot') CUI.animateRobot(dlg, reducedMotion());
  }
  function syncChallengeDialog(forceOpen) {
    const dlg = $('#dlg-challenge');
    if (practice) { renderChallenge(); return; }
    const live = state && state.phase === 'challenge' && state.challenge && !reviewingBoard && !$('#screen-game').hidden;
    if (!live) { if (dlg.open) dlg.close(); return; }
    for (const d of $$('dialog[open]')) if (d !== dlg && d.id !== 'dlg-online') d.close();
    renderChallenge();
    if (!dlg.open && (forceOpen || true)) dlg.showModal();
  }
  async function challengeCommand(cmd) {
    if (cmd === 'cover') {
      const c = state.challenge;
      coverOk = challengeKey(c, E.challengeTurn(state));
      renderChallenge();
      return;
    }
    if (practice) {
      if (cmd === 'again') { startPractice(practice.game, practice.card); return; }
      if (cmd === 'done') { practice = null; closeDialog($('#dlg-challenge')); return; }
      return;
    }
    const map = { play: 'challengePlay', skip: 'challengeSkip', close: 'challengeClose' };
    if (map[cmd]) await act({ type: map[cmd] });
  }
  async function challengeMove(move) {
    if (practice) {
      try {
        let t = Ch.turn(practice.game, practice.puzzle, practice.progress);
        practice.progress = Ch.apply(practice.game, practice.puzzle, practice.progress, move, t.role);
        // the practice opponent locks in immediately after you
        t = Ch.turn(practice.game, practice.puzzle, practice.progress);
        if (t && t.role === 'opponent' && t.kind === 'choose') {
          const m = Ch.botMove(practice.game, practice.puzzle, practice.progress, 'opponent', practice.seed + 3);
          practice.progress = Ch.apply(practice.game, practice.puzzle, practice.progress, m, 'opponent');
        }
      } catch (e) { toast(e.message); return; }
      cdraft = {};
      renderChallenge();
      return;
    }
    await act({ type: 'challengeMove', move });
  }
  function startPractice(game, card) {
    const seed = Math.floor(Math.random() * 2147483647);
    const puzzle = Ch.gen(game, seed, { rotation: Math.floor(Math.random() * 100) });
    practice = { game, card, seed, puzzle, progress: Ch.init(game, puzzle) };
    cdraft = {};
    for (const d of $$('dialog[open]')) d.close();
    renderChallenge();
    $('#dlg-challenge').showModal();
  }
  function bindChallengeDialog() {
    const dlg = $('#dlg-challenge');
    dlg.addEventListener('cancel', (e) => { if (!practice) e.preventDefault(); else practice = null; });
    dlg.addEventListener('close', () => { practice = null; });
    dlg.addEventListener('click', async (e) => {
      if (e.detail > 1) return;
      const mv = e.target.closest('[data-cmove]');
      if (mv && !mv.disabled) { await challengeMove(JSON.parse(mv.dataset.cmove)); return; }
      const dr = e.target.closest('[data-cdraft]');
      if (dr && !dr.disabled) {
        const vm = buildVM();
        cdraft = CUI.updateDraft(vm, dr.dataset.cdraft, JSON.parse(dr.dataset.val));
        renderChallenge();
        const same = dlg.querySelector(`[data-fk="${CSS.escape(dr.dataset.fk || '')}"]`);
        if (same && !same.disabled) same.focus();
        return;
      }
      const ui = e.target.closest('[data-cui]');
      if (ui && !ui.disabled) await challengeCommand(ui.dataset.cui);
    });
  }

  /* ---------- Explore & statue ---------- */
  function openExplore(i) {
    const info = D.EXPLORE[i], s = sp(i);
    const card = D.DECKS.C.cards.find((c) => c.game === info.game);
    const dlg = $('#dlg-explore');
    dlg.innerHTML = `<div class="dialog-head"><h2 id="explore-title">Explore ${esc(s.short)}</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <div class="dialog-body"><div class="cg-art">${Art.scene(info.art)}</div>
        <p class="eyebrow">${esc(s.name)}</p><p>${esc(info.fact)}</p>
        <div class="explore-practice"><div><b>Practice: ${esc(card.title)}</b><p class="muted">${esc(card.text)}</p><p class="muted">Practice has no cash stakes and doesn’t use your turn.</p></div>
        <button type="button" class="btn btn-primary" data-practice="${esc(info.game)}">Play practice</button></div></div>`;
    openDialog(dlg);
    $('[data-practice]', dlg).focus();
  }
  function rubStatue() {
    const b = $('#statue-btn');
    b.classList.remove('is-rubbed');
    void b.offsetWidth;
    if (!reducedMotion()) b.classList.add('is-rubbed');
    const dlg = $('#dlg-statue');
    dlg.innerHTML = `<div class="dialog-head"><h2 id="statue-title">${esc(D.STATUE.title)}</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <div class="dialog-body"><div class="cg-art statue-art">${Art.scene('statue')}</div><p>${esc(D.STATUE.text)}</p></div>`;
    setTimeout(() => openDialog(dlg), reducedMotion() ? 0 : 650);
  }

  /* ---------- results ---------- */
  function showResults() {
    clearTimeout(botTimer);
    for (const d of $$('dialog[open]')) d.close();
    const s = state;
    const winners = (s.winners || []).map((w) => player(w));
    const reason = s.endReason === 'semester' ? `Quick Semester complete — ${s.roundLimit} rounds, every player had ${s.roundLimit} turns`
      : s.endReason === 'lastStanding' ? `Classic game · last player standing after ${s.round} rounds` : `Game ended early in round ${s.round} · ranked by net worth`;
    $('#results-reason').textContent = reason;
    $('#results-h').innerHTML = winners.length > 1
      ? `${winners.map((w) => esc(w.name)).join(' &amp; ')} tie!`
      : winners.length ? `${esc(winners[0].name)} wins!` : 'Game over';
    // podium: the top three finishers, each on a step for their rank (ties share a height).
    // In a last-player-standing game, 2nd and 3rd go to the last players knocked out.
    const top = s.results.slice(0, 3);
    const order = top.length === 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : top;
    const podium = order.map((r) => {
      const p = player(r.pid);
      return `<li class="podium-spot rank-${Math.min(3, r.rank)} ${r.bankrupt ? 'is-out' : ''}" style="--pc:${pstyle(p).color}">
        <div class="podium-who">${pic(p, 'pic-podium')}<span class="podium-name" title="${esc(p.name)}">${esc(p.name.length > 12 && p.name.split(/\s+/)[0].length >= 3 ? p.name.split(/\s+/)[0] : p.name)}</span><span class="podium-worth">${r.bankrupt ? 'Knocked out' : money(r.netWorth)}</span></div>
        <div class="podium-step"><span class="podium-rank">${r.rank}</span></div></li>`;
    }).join('');
    const confetti = reducedMotion() ? '' : `<div class="confetti" aria-hidden="true">${Array.from({ length: 28 }, (_, k) => `<i style="--x:${(k * 37) % 100}%;--d:${(k % 7) * 0.12}s;--r:${(k * 53) % 360}deg;--c:${['#c8102e', '#f6be00', '#1f5fbf', '#1d8a4e', '#fff'][k % 5]}"></i>`).join('')}</div>`;
    $('#results-podium').innerHTML = top.length ? `${confetti}<ol class="podium" aria-label="Top finishers">${podium}</ol>` : '';
    const rows = s.results.map((r) => {
      const p = player(r.pid);
      const props = r.props;
      return `<tr class="${s.winners.includes(r.pid) ? 'is-winner' : ''}">
        <td class="rank">#${r.rank}</td>
        <td><div class="who">${pic(p, 'pic-sm')}${esc(p.name)}${r.bankrupt ? ' <span class="badge badge-out">Bankrupt</span>' : ''}</div></td>
        <td class="num cash-cell"><span class="label">Cash</span>${money(r.cash)}</td>
        <td class="num"><span class="label">Net worth</span><strong>${money(r.netWorth)}</strong></td>
        <td class="portfolio"><span class="label">Final portfolio · ${plural(props.length, 'deed')}</span>${props.length ? `<div class="chips">${deedChips(props)}</div>` : '<span class="muted">No deeds</span>'}</td>
      </tr>`;
    }).join('');
    $('#results-body').innerHTML = `<table class="results-table"><thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col" class="num">Cash</th><th scope="col" class="num">Net worth</th><th scope="col">Portfolio</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="muted" style="font-size:13px">Net worth = cash + deed prices (mortgaged deeds count half) + Expansions at cost.</p>`;
    showScreen('screen-results');
    hydratePortraits($('#screen-results'));
    $('#results-h').setAttribute('tabindex', '-1');
    $('#results-h').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  /* ---------- just for fun: throw something at another player (never changes the game) ---------- */
  const THROWS = [
    { k: 'plane', icon: '✈️', verb: 'threw a paper airplane at', name: 'Paper airplane', note: 'Folded from last week’s syllabus.' },
    { k: 'finger', icon: '☝️', verb: 'bonked', name: 'Foam finger', note: 'A gentle #1 bonk.' },
    { k: 'balloon', icon: '💦', verb: 'threw a water balloon at', name: 'Water balloon', note: 'Splash zone.' },
    { k: 'pie', icon: '🥧', verb: 'pied', name: 'Cream pie', note: 'Right in the face.' },
    { k: 'darts', icon: '🎯', verb: 'fired foam darts at', name: 'Foam darts', note: 'Three-shot foam blaster.' },
    { k: 'confetti', icon: '🎉', verb: 'popped confetti at', name: 'Confetti popper', note: 'Celebrate their misfortune.' },
  ];
  const TAUNTS = ['Rent’s due! 😏', 'Nice roll… not.', 'Skill issue.', 'Enjoy Academic Hold!', 'Thanks for the cash!', 'Too slow!', 'Go Coogs! (not you)'];
  const RETORTS = ['Oh, it’s ON.', 'Right back at you!', 'Watch your back.', 'Was that supposed to hurt?', 'Missed me… almost.'];
  // Each thrower gets a clip of 10 throws; when it's empty they wait for a short reload.
  const AMMO = 10, RELOAD_MS = 30000;
  const ammo = {};           // pid -> { left, reloadAt }
  const throwQueue = [];     // pending { from, to, item }
  let throwing = false, throwTarget = null, popTimer = null;
  const throwers = () => (state ? state.players.filter((p) => !p.isBot && !p.bankrupt && ownsTurn(p.id)) : []);
  function ammoOf(pid) {
    const a = ammo[pid] || (ammo[pid] = { left: AMMO, reloadAt: 0 });
    if (a.reloadAt && performance.now() >= a.reloadAt) { a.left = AMMO; a.reloadAt = 0; }
    return a;
  }
  /** Who is throwing: the human whose decision it is, else the human whose turn it is, else the first human. */
  function throwerId() {
    const hs = throwers();
    if (!hs.length) return null;
    const acting = E.actingPlayer(state);
    if (acting != null && !player(acting).isBot && !player(acting).bankrupt) return acting;
    if (!player(state.current).isBot && !player(state.current).bankrupt) return state.current;
    return hs[0].id;
  }
  function syncThrowButton() {
    const b = $('#btn-throw');
    if (!b) return;
    const live = prefs.throws !== false && state && state.phase !== 'gameOver' && !reviewingBoard && throwers().length > 0 && state.players.filter((p) => !p.bankrupt).length > 1;
    b.hidden = !live;
    if (!live) closeThrowPop();
  }
  /** Open the throw menu on a player (from a click on their character or piece), or with a target picker. */
  function openThrowPop(to, x, y) {
    if (!state || state.phase === 'gameOver' || $('#btn-throw').hidden) return;
    const from = throwerId();
    if (from == null) return;
    if (to === from) { toast('That’s you — tap another player to throw at them.'); return; }
    const others = state.players.filter((p) => !p.bankrupt && p.id !== from);
    if (to == null || !others.some((p) => p.id === to)) to = (throwTarget != null && others.some((p) => p.id === throwTarget) ? throwTarget : (others.find((p) => p.id === state.current) || others[0]).id);
    throwTarget = to;
    const pop = $('#throw-pop');
    const host = $('.board-view').getBoundingClientRect();
    pop.classList.toggle('by-tap', x != null);
    pop.hidden = false;
    renderThrowPop();
    // sit next to the tap on wide screens; dock along the bottom of the board on phones
    if (x != null && host.width >= 560) {
      const w = pop.offsetWidth, h = pop.offsetHeight;
      pop.style.left = `${Math.max(8, Math.min(host.width - w - 8, x - host.left - w / 2))}px`;
      pop.style.top = `${Math.max(8, Math.min(host.height - h - 8, y - host.top - h - 18))}px`;
      pop.classList.remove('is-docked');
    } else {
      pop.style.left = ''; pop.style.top = '';
      pop.classList.add('is-docked');
    }
    const first = pop.querySelector('[data-throw-item]:not(:disabled)') || pop.querySelector('[data-close-pop]');
    if (first) first.focus({ preventScroll: true });
  }
  function closeThrowPop() {
    const pop = $('#throw-pop');
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    clearInterval(popTimer); popTimer = null;
  }
  function renderThrowPop() {
    const pop = $('#throw-pop');
    if (!pop || pop.hidden || !state) return;
    const from = throwerId();
    if (from == null) { closeThrowPop(); return; }
    const t = player(throwTarget), am = ammoOf(from);
    const others = state.players.filter((p) => !p.bankrupt && p.id !== from);
    const reloading = am.left <= 0;
    const secs = reloading ? Math.ceil((am.reloadAt - performance.now()) / 1000) : 0;
    const dots = Array.from({ length: AMMO }, (_, k) => `<i class="${k < am.left ? 'on' : ''}"></i>`).join('');
    pop.style.setProperty('--pc', pstyle(t).color);
    pop.innerHTML = `
      <div class="tp-head">${pic(t, 'pic-sm')}<p class="tp-title">Throw at <b>${esc(t.name)}</b>${throwers().length > 1 ? `<small> as ${esc(player(from).name)}</small>` : ''}</p>
        <button type="button" class="btn btn-icon btn-ghost tp-close" data-close-pop aria-label="Close throw menu">×</button></div>
      <div class="tp-items" role="group" aria-label="Pick something to throw. Each tap throws one.">${THROWS.map((x) => `<button type="button" class="tp-item" data-throw-item="${x.k}" ${reloading ? 'disabled' : ''} title="${esc(x.name)} — ${esc(x.note)}" aria-label="Throw ${esc(x.name.toLowerCase())}"><span aria-hidden="true">${x.icon}</span></button>`).join('')}</div>
      <div class="tp-ammo" aria-live="polite"><span class="tp-dots" aria-hidden="true">${dots}</span><span>${reloading ? `Reloading… ${secs}s` : `${am.left} of ${AMMO} left`}</span></div>
      ${others.length > 1 ? `<div class="tp-targets" role="group" aria-label="Throw at">${others.map((p) => `<button type="button" class="tp-target ${p.id === throwTarget ? 'is-on' : ''}" data-throw-to="${p.id}" aria-pressed="${p.id === throwTarget}">${tokenSVG(p)}${esc(p.name)}</button>`).join('')}</div>` : ''}
      <p class="tp-note">Just for fun — tap again to throw more. Never changes the game.</p>`;
    hydratePortraits(pop);
    clearInterval(popTimer); popTimer = null;
    if (reloading) popTimer = setInterval(() => { if (performance.now() >= am.reloadAt) ammoOf(from); renderThrowPop(); }, 1000);
  }
  /** One tap = one throw. Taps during a throw queue up and play back quickly. */
  function queueThrow(item) {
    const from = throwerId();
    if (from == null || throwTarget == null) return;
    const am = ammoOf(from);
    if (am.left <= 0) { toast('Out of throws — reloading.'); return; }
    am.left -= 1;
    if (am.left === 0) am.reloadAt = performance.now() + RELOAD_MS;
    throwQueue.push({ from, to: throwTarget, item, human: true });
    renderThrowPop();
    if (!throwing) runThrows();
  }
  /** Fly the item across the flat board: from one piece to another, then the target shakes. */
  async function throw2D(from, to, item, line, rapid) {
    const a = $(`#board .piece[data-pid="${from}"]`), b = $(`#board .piece[data-pid="${to}"]`);
    const t = THROWS.find((x) => x.k === item);
    const bubble = (el, html, cls, ms) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const n = document.createElement('div');
      n.className = `float-2d ${cls}`;
      n.innerHTML = html;
      n.style.left = `${r.left + r.width / 2}px`; n.style.top = `${r.top}px`;
      document.body.appendChild(n);
      setTimeout(() => n.remove(), ms);
    };
    if (line) bubble(a, `<span>${esc(line)}</span>`, 'is-speech', 2400);
    const face = ['😤', '😠', '🙄', '😡', '😒'][Math.floor(Math.random() * 5)];
    if (!a || !b || reducedMotion()) { bubble(b, face, 'is-face', 2000); await wait(600); return; }
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const x0 = ra.left + ra.width / 2, y0 = ra.top + ra.height * 0.3, x1 = rb.left + rb.width / 2, y1 = rb.top + rb.height * 0.3;
    const lift = Math.min(160, 40 + Math.hypot(x1 - x0, y1 - y0) * 0.25);
    const shots = item === 'darts' ? 3 : 1;
    if (Sound) Sound.play(item === 'darts' ? 'pew' : 'whoosh');
    await Promise.all(Array.from({ length: shots }, async (_, k) => {
      await wait(k * 150);
      const n = document.createElement('div');
      n.className = 'throw-2d';
      n.textContent = item === 'darts' ? '➶' : item === 'confetti' ? '🎉' : t.icon;
      document.body.appendChild(n);
      const frames = [];
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        frames.push({ transform: `translate(${x0 + (x1 - x0) * u}px, ${y0 + (y1 - y0) * u - Math.sin(Math.PI * u) * lift}px) translate(-50%, -50%) rotate(${item === 'plane' || item === 'darts' ? 0 : u * 540}deg)` });
      }
      await n.animate(frames, { duration: Math.min(900, 420 + lift * 2) * (rapid ? 0.6 : 1), easing: 'linear' }).finished.catch(() => {});
      n.remove();
    }));
    if (Sound) Sound.play(item === 'balloon' || item === 'pie' ? 'splat' : item === 'confetti' ? 'pop' : 'boing');
    if (item === 'balloon' || item === 'pie' || item === 'confetti') bubble(b, item === 'balloon' ? '💦' : item === 'pie' ? '🥧' : '🎉', 'is-splash', 900);
    b.animate([{ translate: '0 0', rotate: '0deg' }, { translate: '-4px -3px', rotate: '-10deg' }, { translate: '4px 0', rotate: '8deg' }, { translate: '-2px 0', rotate: '-4deg' }, { translate: '0 0', rotate: '0deg' }], { duration: 420 });
    for (const old of $$('.float-2d.is-face')) old.remove();
    bubble(b, face, 'is-face', 1800);
    await wait(rapid ? 250 : 700);
  }
  async function runThrows() {
    if (!state || throwing) return;
    if (busy) { toast('Wait for the current move to finish.'); throwQueue.length = 0; ammo[throwerId()] && renderThrowPop(); return; }
    throwing = true;
    busy = true;
    skipAnim = false;
    $('#btn-skip').hidden = reducedMotion();
    renderActions();
    let first = true, lastPair = null;
    const hud = $('#turn-hud');
    try {
      while (throwQueue.length && state) {
        const q = throwQueue.shift();
        if (!state.players[q.from] || !state.players[q.to] || state.players[q.from].bankrupt || state.players[q.to].bankrupt) continue;
        const t = THROWS.find((x) => x.k === q.item);
        const line = q.line != null ? q.line : first && Math.random() < 0.45 ? TAUNTS[Math.floor(Math.random() * TAUNTS.length)] : '';
        hud.hidden = false;
        hud.classList.remove('is-wait');
        hud.style.setProperty('--pc', pstyle(player(q.from)).color);
        hud.innerHTML = `${tokenSVG(player(q.from), 'hud-token')}<span class="hud-text"><strong>${esc(player(q.from).name)}</strong> ${esc(t.verb)} ${esc(player(q.to).name)}!</span>`;
        if (first) announce(`${player(q.from).name} ${t.verb} ${player(q.to).name}${line ? `: “${line}”` : ''}. Just for fun.`);
        const more = throwQueue.length > 0;
        try {
          if (use3D()) await World.throwAt(q.from, q.to, q.item, line, { reduced: reducedMotion(), rapid: !first, last: !more });
          else await throw2D(q.from, q.to, q.item, line, !first);
        } catch (e) { console.error(e); }
        if (skipAnim) throwQueue.length = 0; // Skip ends the whole run
        first = false;
        lastPair = q;
        // give late taps a moment to join the run
        if (!throwQueue.length && !skipAnim) await new Promise((r) => setTimeout(r, 140));
      }
    } finally {
      busy = false; throwing = false; skipAnim = false;
      $('#btn-skip').hidden = true;
    }
    if (use3D() && state) World.sync(state);
    renderAll();
    renderThrowPop();
    // computer players sometimes throw back (a short burst of their own)
    if (lastPair && lastPair.human && state && player(lastPair.to).isBot && Math.random() < 0.55) {
      setTimeout(() => {
        if (!state || busy || throwing || state.phase === 'gameOver' || $('#screen-game').hidden) { scheduleBot(); return; }
        const n = 1 + Math.floor(Math.random() * 3);
        for (let k = 0; k < n; k++) throwQueue.push({ from: lastPair.to, to: lastPair.from, item: THROWS[Math.floor(Math.random() * THROWS.length)].k, line: k ? '' : RETORTS[Math.floor(Math.random() * RETORTS.length)] });
        runThrows();
      }, 900);
      return;
    }
    scheduleBot();
  }

  /* ---------- roll multiplier, big roll button, auto-roll ---------- */
  const rollMult = {};          // pid -> 1 | 2 | 3 (per device, this session)
  const autoRoll = new Set();   // pids who roll automatically at the start of their turns
  let autoTimer = null;
  const multFee = (m) => (R.multFee && R.multFee[m]) || 0;
  function multFor(pid) {
    if (!multOn()) return 1;
    const m = rollMult[pid] || 1;
    return state && state.players[pid] && state.players[pid].cash >= multFee(m) ? m : 1;
  }
  const multOn = () => !(state && state.rules && state.rules.multiplier === false);
  function multControl(pid) {
    if (!R.multFee || !multOn()) return '';
    const cash = player(pid).cash, cur = multFor(pid);
    return `<div class="mult-row" role="group" aria-label="Roll multiplier"><span class="mult-label">Multiplier</span>${[1, 2, 3].map((m) => {
      const fee = multFee(m), off = cash < fee;
      return `<button type="button" class="mult-btn" data-mult="${m}" aria-pressed="${m === cur}" ${off || busy ? 'disabled' : ''} title="${m === 1 ? 'Normal roll' : `Costs ${money(fee)} — GO, card cash, taxes and Challenge payouts ×${m}`}">×${m}${fee ? `<small>${money(fee)}</small>` : ''}</button>`;
    }).join('')}</div>`;
  }
  function setMult(m) {
    if (!state || !canPlay(state.current)) return;
    const pid = state.current;
    if (player(pid).isBot) return;
    if (player(pid).cash < multFee(m)) { toast(`You need ${money(multFee(m))} for ×${m}.`); return; }
    rollMult[pid] = m;
    renderActions();
    syncRollDock();
    if (Sound) Sound.play(m > 1 ? 'coin' : 'step');
  }
  function syncRollDock() {
    const dock = $('#roll-dock');
    if (!dock) return;
    const s = state;
    const show = !!(s && use3D() && !busy && s.phase === 'preRoll' && canPlay(s.current) && !player(s.current).isBot && !reviewingBoard && !$('#screen-game').hidden);
    dock.hidden = !show;
    if (!show) return;
    const pid = s.current, p = player(pid), m = multFor(pid);
    dock.style.setProperty('--pc', pstyle(p).color);
    $('#mult-chip').hidden = !multOn();
    $('#mult-chip').textContent = `×${m}`;
    $('#mult-chip').classList.toggle('is-boost', m > 1);
    $('#mult-chip').setAttribute('aria-label', `Roll multiplier ×${m}${m > 1 ? `, costs ${money(multFee(m))}` : ''}. Tap to change.`);
    const auto = autoRoll.has(pid);
    $('#auto-chip').setAttribute('aria-pressed', auto);
    $('#auto-chip').classList.toggle('is-on', auto);
    $('#roll-big').classList.toggle('is-auto', auto);
    $('#roll-big .rb-label').textContent = p.inHold ? 'Doubles?' : s.extraRoll ? 'Again!' : auto ? 'Auto' : 'Roll';
    $('#roll-big').setAttribute('aria-label', `${p.inHold ? 'Roll for doubles' : s.extraRoll ? 'Roll again' : 'Roll the dice'}${m > 1 ? ` at ×${m}` : ''}${auto ? ' (auto-roll is on)' : ''}`);
  }
  function toggleAuto() {
    if (!state || player(state.current).isBot || !canPlay(state.current)) return;
    const pid = state.current;
    if (autoRoll.has(pid)) { autoRoll.delete(pid); toast(`Auto-roll off for ${player(pid).name}.`); } else { autoRoll.add(pid); toast(`Auto-roll on for ${player(pid).name} — you still make every decision.`); }
    syncRollDock();
    maybeAutoRoll();
  }
  function maybeAutoRoll() {
    clearTimeout(autoTimer);
    if (!state || busy || state.phase !== 'preRoll' || state.phase === 'gameOver') return;
    const pid = state.current;
    if (!autoRoll.has(pid) || player(pid).isBot || !canPlay(pid) || $$('dialog[open]').length || $('#screen-game').hidden) return;
    autoTimer = setTimeout(() => {
      if (state && !busy && state.phase === 'preRoll' && state.current === pid && autoRoll.has(pid) && !$$('dialog[open]').length) act({ type: 'roll' });
    }, 750);
  }

  /* ---------- juicy feedback: flying coins, big pop-ups, a shake for huge rents ---------- */
  const popQueue = [];
  let popBusy = false;
  function bigPop(html, cls, ms) {
    const host = $('#big-pop');
    if (!host || !host.closest('.board-view') || host.closest('.board-view').offsetParent === null) return;
    popQueue.push({ html, cls, ms: ms || 1500 });
    if (!popBusy) nextPop();
  }
  function nextPop() {
    const q = popQueue.shift(), el = $('#big-pop');
    if (!q) { popBusy = false; return; }
    popBusy = true;
    el.className = `big-pop ${q.cls || ''}`;
    el.style.setProperty('--life', `${q.ms}ms`);
    el.innerHTML = q.html;
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('show');
    setTimeout(() => { el.classList.remove('show'); el.hidden = true; nextPop(); }, reducedMotion() ? q.ms + 500 : q.ms);
  }
  function visibleCash(pid) {
    const els = $$(`[data-cash-of="${pid}"]`).filter((e) => e.offsetParent !== null);
    return els.find((e) => e.closest('#turn-card')) || els[0] || null;
  }
  function centerOf(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function flyCoins(from, pid, amount) {
    const to = visibleCash(pid);
    if (reducedMotion() || !to || !from) return;
    const t = to.getBoundingClientRect(), tx = t.right - 40, ty = t.top + t.height / 2;
    const n = Math.max(3, Math.min(12, Math.round(amount / 50)));
    for (let k = 0; k < n; k++) {
      const c = document.createElement('i');
      c.className = 'fly-coin';
      document.body.appendChild(c);
      const sx = from.x + (Math.random() - 0.5) * 40, sy = from.y + (Math.random() - 0.5) * 30;
      const mx = (sx + tx) / 2 + (Math.random() - 0.5) * 120, my = Math.min(sy, ty) - 60 - Math.random() * 60;
      const anim = c.animate([
        { transform: `translate(${sx}px, ${sy}px) scale(.6)`, opacity: 0 },
        { transform: `translate(${mx}px, ${my}px) scale(1.1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${tx}px, ${ty}px) scale(.7)`, opacity: 0.9 },
      ], { duration: 650 + Math.random() * 150, delay: k * 45, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'both' });
      anim.finished.then(() => {
        c.remove();
        if (k === 0) { to.classList.remove('is-bumped'); void to.offsetWidth; to.classList.add('is-bumped'); }
      }).catch(() => c.remove());
    }
  }
  function shakeBoard() {
    if (reducedMotion()) return;
    const v = $('.board-view');
    v.classList.remove('is-shaking'); void v.offsetWidth; v.classList.add('is-shaking');
    setTimeout(() => v.classList.remove('is-shaking'), 600);
  }
  function celebrate(prev, next) {
    const byName = {};
    next.players.forEach((p) => { byName[p.name] = p.id; });
    const boardMid = (() => { const w = $('.board-view'); return w && w.offsetParent !== null ? centerOf(w) : null; })();
    const lines = next.log.filter((l) => l.n > prev.logN).map((l) => l.text);
    for (const text of lines) {
      let m = /^(.+) paid \$([\d,]+) to (.+) \(rent on (.+)\)\.$/.exec(text);
      if (m && byName[m[3]] != null) {
        const amt = Number(m[2].replace(/,/g, '')), to = byName[m[3]], from = byName[m[1]];
        const src = from != null && visibleCash(from) ? centerOf(visibleCash(from)) : boardMid;
        flyCoins(src, to, amt);
        if (amt >= 150) bigPop(`<b>${amt >= 600 ? 'Ouch! ' : ''}${money(amt)}${amt >= 600 ? '' : ' rent'}</b><span>${esc(m[1])} → ${esc(m[3])} · ${esc(m[4])}</span>`, amt >= 600 ? 'is-rent is-huge' : 'is-rent', amt >= 600 ? 1900 : 1500);
        if (amt >= 600) { shakeBoard(); if (Sound) Sound.play('fanfare'); }
        continue;
      }
      m = /^(.+) collected \$([\d,]+) \((.+)\)\.$/.exec(text);
      if (m && byName[m[1]] != null) {
        const amt = Number(m[2].replace(/,/g, '')), pid = byName[m[1]];
        flyCoins(boardMid, pid, amt);
        const boosted = / ×\d$/.test(m[3]);
        if (/^passed GO/.test(m[3]) && boosted) bigPop(`<b>+${money(amt)}</b><span>${esc(m[1])} passed GO ${esc(m[3].slice(-2))}!</span>`, 'is-money is-boost', 1600);
        else if (amt >= 100 && !/^passed GO/.test(m[3])) bigPop(`<b>+${money(amt)}</b><span>${esc(m[1])} · ${esc(m[3])}</span>`, boosted ? 'is-money is-boost' : 'is-money', 1400);
      }
    }
    for (const [g, grp] of Object.entries(D.GROUPS)) {
      const o = next.props[grp.members[0]].owner;
      const full = (st) => o != null && grp.members.every((i) => st.props[i].owner === o);
      if (full(next) && !full(prev)) bigPop(`<b>Set complete!</b><span>${esc(player(o).name)} owns ${esc(grp.name)}</span>`, 'is-set', 1700);
    }
    const lb = next.lastBuild;
    if (lb && lb.seq === next.seq - 1 && lb.level > R.maxExpansions) bigPop(`<b>Landmark!</b><span>${esc(sp(lb.space).short)} · rent ${money(lb.to)}</span>`, 'is-set', 1700);
    next.players.forEach((p, k) => { if (p.bankrupt && !prev.players[k].bankrupt) { bigPop(`<b>Bankrupt!</b><span>${esc(p.name)} is out of the game</span>`, 'is-out', 1900); shakeBoard(); } });
  }

  /* ---------- campus sticker album (saved on this device; never affects play) ---------- */
  const ALBUM_KEY = 'coog-estates.album.v1';
  const cardLabel = (c) => c.title || (c.text.split(/[.!?]/)[0] || c.text).slice(0, 30);
  const STICKER_SETS = (() => {
    const sets = Object.entries(D.GROUPS).map(([g, grp]) => ({ k: 'g-' + g, name: grp.name, color: grp.color, items: grp.members.map((i) => ({ id: 'b' + i, label: sp(i).short, sub: sp(i).name })) }));
    sets.push({ k: 'move', name: 'Getting Around', color: '#3a3430', items: D.SPACES.filter((x) => x.type === 'transit' || x.type === 'utility').map((x) => ({ id: 'b' + x.i, label: x.short, sub: x.name })) });
    sets.push({ k: 'A', name: 'Campus Buzz cards', color: '#c8102e', items: D.DECKS.A.cards.map((c) => ({ id: 'c' + c.id, label: cardLabel(c), sub: c.text })) });
    sets.push({ k: 'B', name: 'Coog Fund cards', color: '#1d7a46', items: D.DECKS.B.cards.map((c) => ({ id: 'c' + c.id, label: cardLabel(c), sub: c.text })) });
    sets.push({ k: 'C', name: 'Cougar Challenges', color: '#b7791f', items: D.DECKS.C.cards.map((c) => ({ id: 'c' + c.id, label: c.title, sub: c.where })) });
    return sets;
  })();
  const STICKER_BY_ID = {};
  for (const set of STICKER_SETS) for (const it of set.items) STICKER_BY_ID[it.id] = Object.assign({ set }, it);
  function album() {
    const a = readJSON(ALBUM_KEY) || {};
    a.got = a.got || {}; a.sets = a.sets || {};
    return a;
  }
  const setDone = (a, set) => set.items.every((it) => a.got[it.id]);
  function completedSets(a) { a = a || album(); return STICKER_SETS.filter((set) => setDone(a, set)).length; }
  const UNLOCKS = [...D.LOOKS.outfit, ...D.LOOKS.shoes].filter((o) => o.unlock).sort((x, y) => x.unlock - y.unlock);
  const isUnlocked = (o) => !o.unlock || completedSets() >= o.unlock;
  const stickerQueue = [];
  let stickerBusy = false;
  function stickerPop(it, n, total) {
    stickerQueue.push({ it, n, total });
    if (!stickerBusy) nextSticker();
  }
  function nextSticker() {
    const q = stickerQueue.shift(), el = $('#sticker-pop');
    if (!q || !el) { stickerBusy = false; return; }
    stickerBusy = true;
    el.style.setProperty('--g', q.it.set.color);
    el.innerHTML = `<span class="sp-badge">New sticker</span><b>${esc(q.it.label)}</b><small>${esc(q.it.set.name)} · ${q.n}/${q.total}</small>`;
    el.hidden = false; void el.offsetWidth; el.classList.add('show');
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => { el.hidden = true; nextSticker(); }, 250); }, 1700);
  }
  function award(id) {
    if (DEMO || !STICKER_BY_ID[id]) return;
    const a = album();
    if (a.got[id]) return;
    const before = completedSets(a);
    a.got[id] = Date.now();
    const it = STICKER_BY_ID[id], set = it.set;
    const n = set.items.filter((x) => a.got[x.id]).length;
    if (setDone(a, set) && !a.sets[set.k]) a.sets[set.k] = Date.now();
    writeJSON(ALBUM_KEY, a);
    stickerPop(it, n, set.items.length);
    if (setDone(a, set)) {
      bigPop(`<b>Album set complete!</b><span>${esc(set.name)} badge earned</span>`, 'is-set', 1900);
      const after = completedSets(a);
      for (const u of UNLOCKS) if (before < u.unlock && after >= u.unlock) bigPop(`<b>Unlocked!</b><span>${esc(u.name)} — find it in Customize</span>`, 'is-boost', 2100);
    }
  }
  function awardStickers(prev, next) {
    const human = (pid) => pid != null && next.players[pid] && !next.players[pid].isBot && ownsTurn(pid);
    const l = next.landed;
    if (l && (!prev.landed || prev.landed.seq !== l.seq || prev.landed.space !== l.space) && human(l.pid) && E.isOwnable(sp(l.space))) award('b' + l.space);
    const c = next.lastCard;
    if (c && c.seq === next.seq - 1 && human(c.pid) && !String(c.id).startsWith('C')) award('c' + c.id); // Challenge stickers are earned by playing
    const pc = prev.challenge, nc = next.challenge;
    if (pc && pc.deck === 'C' && pc.stage !== 'result' && nc && nc.stage === 'result' && nc.outcome !== 'skip' && human(nc.pid)) award('c' + nc.cardId);
  }
  function openAlbum() {
    const a = album(), dlg = $('#dlg-album');
    const total = Object.keys(STICKER_BY_ID).length, got = Object.keys(a.got).filter((id) => STICKER_BY_ID[id]).length, done = completedSets(a);
    const sets = STICKER_SETS.map((set) => {
      const n = set.items.filter((it) => a.got[it.id]).length, full = n === set.items.length;
      return `<section class="album-set ${full ? 'is-done' : ''}" style="--g:${set.color}">
        <h3><span>${esc(set.name)}</span><small>${full ? '★ Badge earned' : `${n} / ${set.items.length}`}</small></h3>
        <ul class="album-grid">${set.items.map((it) => a.got[it.id]
          ? `<li class="sticker is-got" title="${esc(it.sub || it.label)}"><b>${esc(it.label)}</b></li>`
          : `<li class="sticker" aria-label="Not collected yet"><b aria-hidden="true">?</b></li>`).join('')}</ul></section>`;
    }).join('');
    const unlocks = UNLOCKS.map((u) => `<li class="${done >= u.unlock ? 'is-open' : ''}">${done >= u.unlock ? '🔓' : '🔒'} <b>${esc(u.name)}</b> <small>${u.unlock >= STICKER_SETS.length ? 'complete every set' : `complete ${u.unlock} set${u.unlock === 1 ? '' : 's'}`}</small></li>`).join('');
    dlg.innerHTML = `<div class="dialog-head"><h2 id="album-title">Campus sticker album</h2><button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">×</button></div>
      <div class="dialog-body">
        <div class="album-top"><div class="album-progress"><div style="width:${Math.round(100 * got / total)}%"></div></div><p><b>${got} of ${total}</b> stickers, <b>${done}</b> of ${STICKER_SETS.length} sets complete</p></div>
        <p class="muted album-how">Land on buildings, draw cards, and play Cougar Challenges to collect stickers. Saved on this device across games; it never changes play.</p>
        <ul class="album-unlocks">${unlocks}</ul>
        ${sets}
      </div>`;
    openDialog(dlg);
  }

  /* ---------- acting ---------- */
  async function act(action, remoteSeat, computer = false) {
    if (busy || !state || (online && $('#screen-game').hidden)) return false;
    const actor = E.actingPlayer(state);
    const hostComputer = computer && online?.role === 'host' && player(actor)?.isBot;
    if (online && !remoteSeat && !hostComputer && action?.type !== 'endGameNow' && !canPlay(actor)) return false;
    if (action && action.type === 'roll' && action.mult == null && !player(state.current).isBot) action = Object.assign({}, action, { mult: multFor(state.current) });
    if (isGuest()) {
      if (!remoteActions.has(action?.type) || !onlineRoom.guestPeer().send({ kind: 'action', seq: state.seq, action })) return false;
      online.pending = true;
      onlineStatusChanged();
      return true;
    }
    let next;
    try { next = E.dispatch(state, action); } catch (e) {
      if (!(e instanceof E.RuleError)) console.error(e);
      if (remoteSeat) return e instanceof E.RuleError ? e.message : 'That move could not be played.';
      toast(e.message);
      return false;
    }
    const prev = state;
    const hadActionFocus = !document.activeElement || document.activeElement === document.body || !!document.activeElement.closest('#control');
    state = next;
    saveGame();
    busy = true;
    skipAnim = false;
    $('#btn-skip').hidden = reducedMotion();
    renderActions();
    syncRollDock();
    renderHud({ type: action.type, pid: E.actingPlayer(prev) != null ? E.actingPlayer(prev) : prev.current });
    $('#shot-panel').hidden = true;
    // a new turn starts on the wide shot; a temporary Board View hands back to the follow camera
    if (use3D() && next.turnId !== prev.turnId && World.view === 'board') { World.setCamera('follow'); prefs.camView = 'follow'; savePrefs(); syncCamButtons(); }
    try { await animate(prev, next, action); } finally { busy = false; skipAnim = false; $('#btn-skip').hidden = true; }
    renderAll();
    refreshDialogs();
    showDeltas(prev, next);
    celebrate(prev, next);
    awardStickers(prev, next);
    const fresh = next.log.filter((l) => l.n > prev.logN).map((l) => l.text);
    if (fresh.length) announce(fresh.slice(-4).join(' '));
    if (online) sendOnlineState();
    if (state.phase === 'gameOver') {
      await wait(reducedMotion() ? 0 : 700);
      showResults();
      return true;
    }
    if (hadActionFocus && !$$('dialog[open]').length) focusPrimary();
    scheduleBot();
    maybeAutoRoll();
    return true;
  }
  function focusPrimary() {
    if (!state || state.phase === 'gameOver') return;
    const pid = E.actingPlayer(state);
    if (pid == null || player(pid).isBot) return;
    const b = $('#actions .btn-primary:not(:disabled)') || $('#actions .btn:not(:disabled)');
    if (b && isDesktop()) b.focus({ preventScroll: true });
  }

  let moving = false;
  async function animate(prev, next, action) {
    if (use3D()) {
      renderTurnDice(next);
      const base = { relaxed: 0.8, normal: 1, fast: 1.8 }[prefs.speed] || 1;
      const botTurn = player(prev.current).isBot && player(E.actingPlayer(prev) != null ? E.actingPlayer(prev) : prev.current).isBot;
      await World.animate(prev, next, action, { reduced: reducedMotion(), speed: botTurn ? base * 1.35 : base });
      displayPos = next.players.map((p) => p.pos);
      return;
    }
    const rm = reducedMotion() || skipAnim;
    const speed = STEP_MS[prefs.speed] || 200;
    if (action.type === 'roll' || action.type === 'rubPaw') {
      if (!rm) {
        rolling = true; renderTurnDice(next);
        const roll = Scene.rollDice(next.dice, DICE_MS[prefs.speed] || 1150);
        await wait(Math.min(420, (DICE_MS[prefs.speed] || 1150) * 0.4));
        rolling = false; renderTurnDice(next);
        await roll;
      } else Scene.showDice(next.dice);
    }
    renderCenter();
    renderTurnDice(next);
    const moves = next.anim || [];
    if (!moves.length) return;
    moving = true;
    // While a piece walks it is never "in" Academic Hold; it only enters the cell when a jump sends it there.
    const view = Object.assign({}, next, { players: next.players.map((p) => Object.assign({}, p, { inHold: p.id === next.current ? false : p.inHold })) });
    try {
      for (const m of moves) {
        if (rm) { displayPos[m.pid] = m.to; continue; }
        if (m.jump || !m.steps) {
          displayPos[m.pid] = m.to;
          view.players[m.pid].inHold = next.players[m.pid].inHold;
          await Scene.hop(view, displayPos, m.pid, 650, 1.6, true);
          continue;
        }
        const dir = Math.sign(m.steps), n = Math.abs(m.steps);
        const ms = Math.max(70, Math.min(speed, 3200 / n));
        let pos = m.from;
        for (let k = 0; k < n; k++) {
          pos = (pos + dir + 40) % 40;
          displayPos[m.pid] = pos;
          await Scene.hop(view, displayPos, m.pid, ms, 0.55, k === n - 1);
        }
        await wait(140);
      }
    } finally {
      moving = false;
    }
    displayPos = next.players.map((p) => p.pos);
    if (zoom > 1) centerOn(next.players[next.current].pos);
  }

  function scheduleBot() {
    clearTimeout(botTimer);
    if (isGuest() || !state || state.phase === 'gameOver' || reviewingBoard || $('#screen-game').hidden) return;
    const pid = E.actingPlayer(state);
    if (pid == null || !player(pid).isBot) return;
    botTimer = setTimeout(async () => {
      if (busy) { scheduleBot(); return; }
      if (!state || state.phase === 'gameOver' || $('#screen-game').hidden) return;
      const who = E.actingPlayer(state);
      if (who == null || !player(who).isBot) return;
      let a = null;
      try { a = Bot.decide(state, who); } catch (e) { console.error(e); }
      const ok = a ? await act(a, null, true) : false;
      if (!ok && !busy) {
        const f = Bot.fallback(state);
        if (f) await act(f, null, true);
      }
    }, BOT_DELAY[prefs.speed] || 650);
  }

  /* ---------- events ---------- */
  function bind() {
    $('#btn-online').addEventListener('click', () => onlineRoom.open());
    $('#btn-online-room').addEventListener('click', () => onlineRoom.open());
    $('#btn-new').addEventListener('click', async () => {
      const save = loadSave();
      if (save && save.state.phase !== 'gameOver') {
        const ok = await confirmBox({ title: 'Start a new game?', body: 'Your saved game on this device will be replaced.', ok: 'Start new game', danger: true });
        if (!ok) return;
      }
      onlineRoom.leave();
      openSetup();
    });
    $('#btn-resume').addEventListener('click', () => {
      const save = loadSave();
      if (!save) { toast('No saved game found.'); refreshTitle(); return; }
      onlineRoom.leave();
      state = save.state;
      enterGame();
    });
    $('#btn-howto').addEventListener('click', () => openDialog($('#dlg-help')));
    $('#btn-game-help').addEventListener('click', () => openDialog($('#dlg-help')));
    $('#btn-menu').addEventListener('click', openMenu);

    // setup
    $('#btn-setup-back').addEventListener('click', () => {
      if (setupRoom) { onlineRoom.closeRoom(); return; }
      showScreen('screen-title'); refreshTitle(); $('#btn-new').focus();
    });
    $('#btn-add-player').addEventListener('click', addSetupPlayer);
    $('#btn-shuffle').addEventListener('click', () => {
      if (setupRoom) { if (setupRoom.host) onlineRoom.shuffle(); return; }
      for (let i = setupRows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [setupRows[i], setupRows[j]] = [setupRows[j], setupRows[i]]; }
      renderSetupPlayers();
      toast(`${setupRows[0].name || 'Player 1'} goes first!`);
    });
    $('#setup-players').addEventListener('input', (e) => {
      const k = Number(e.target.dataset.k);
      if (e.target.dataset.f === 'name') { setupRows[k].name = e.target.value; if (lobbyView) lobbyView.setPlayers(lobbyRows()); }
    });
    $('#setup-players').addEventListener('change', (e) => {
      if (e.target.dataset.f === 'name') setupRows[Number(e.target.dataset.k)].name = e.target.value;
    });
    $('#setup-players').addEventListener('click', (e) => {
      const t = e.target.closest('[data-type]');
      if (t) {
        const k = Number(t.dataset.k);
        setupRows[k].isBot = t.dataset.type === 'bot';
        if (/^(Player|Computer) \d+$/.test(setupRows[k].name || '')) {
          // keep default names in step with the choice ("Computer 2" / "Player 2")
          const base = setupRows[k].isBot ? 'Computer' : 'Player';
          let j = 1; while (setupRows.some((r, i) => i !== k && (r.name || '').toLowerCase() === `${base} ${j}`.toLowerCase())) j++;
          setupRows[k].name = `${base} ${j}`;
        }
        renderSetupPlayers();
        $(`[data-k="${k}"][data-type="${t.dataset.type}"]`).focus();
        return;
      }
      const c = e.target.closest('[data-customize]');
      if (c) { openLookEditor(Number(c.dataset.customize)); return; }
      const r = e.target.closest('[data-remove]');
      if (!r) return;
      if (setupRoom) { if (setupRoom.host) onlineRoom.removePlayer(setupRows[Number(r.dataset.remove)]?.id); return; }
      if (setupRows.length <= 2) return;
      setupRows.splice(Number(r.dataset.remove), 1);
      renderSetupPlayers();
      $('#btn-add-player').focus();
    });
    $('#setup-form').addEventListener('change', () => {
      syncSetup();
      if (setupRoom?.host) onlineRoom.configure(readSetupConfig());
    });
    $('#setup-form').addEventListener('click', (e) => { const p = e.target.closest('[data-preset]'); if (p) applyPreset(p.dataset.preset); });
    $('#setup-form').addEventListener('submit', startFromSetup);

    // results
    $('#btn-results-new').addEventListener('click', () => {
      if (online) { onlineRoom.leave(); online = null; }
      openSetup();
    });
    $('#btn-results-title').addEventListener('click', () => {
      if (online) { leaveOnline(); return; }
      showScreen('screen-title'); refreshTitle(); $('#btn-new').focus();
    });
    $('#btn-results-board').addEventListener('click', () => {
      reviewingBoard = true;
      displayPos = state.players.map((p) => p.pos);
      showScreen('screen-game');
      if (!$('#board').children.length) buildBoard();
      Scene.buildPieces(state.players);
      setTab(isDesktop() ? 'players' : 'board');
      fitBoard();
      renderAll();
      $('#actions .btn').focus();
    });

    // tabs
    $('.tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) setTab(t.dataset.tab); });
    $('.tabs').addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const tabs = $$('.tab').filter((t) => getComputedStyle(t).display !== 'none');
      const k = tabs.indexOf(document.activeElement);
      if (k < 0) return;
      const n = tabs[(k + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      setTab(n.dataset.tab); n.focus();
    });

    // zoom
    $('#zoom-in').addEventListener('click', () => stepZoom(1));
    $('#zoom-out').addEventListener('click', () => stepZoom(-1));
    $('#zoom-fit').addEventListener('click', () => { setZoom(1, false); $('#board-scroll').scrollTo(0, 0); });
    $('#view-3d').addEventListener('click', () => setBoardView('3d'));
    $('#view-2d').addEventListener('click', () => setBoardView('2d'));
    const zoomStep = (f) => { if (!use3D()) return; World.zoomBy(f); };
    $('#z3-in').addEventListener('click', () => zoomStep(0.8));
    $('#z3-out').addEventListener('click', () => zoomStep(1.25));
    $('#cam-follow').addEventListener('click', () => setCamView(World.view === 'follow' ? 'board' : 'follow'));
    $('#cam-overhead').addEventListener('click', () => setCamView(World.view === 'overhead' ? 'follow' : 'overhead'));
    $('#cam-explore').addEventListener('click', () => setCamView(World.view === 'explore' ? 'follow' : 'explore'));
    $('#cam-reset').addEventListener('click', () => {
      if (busy) { toast('You can reset the camera when the animation finishes.'); return; }
      const back = World.yawSteps;
      prefs.camYaw = 0; prefs.camView = 'follow'; prefs.camZoom = 1; savePrefs();
      World.resetZoom();
      if (World.view === 'explore') World.setCamera('board');
      const turn = back === 0 ? Promise.resolve() : World.rotate(back === 3 ? 1 : back === 1 ? -1 : 2);
      turn.then(() => World.setCamera('follow')).then(() => { syncCamButtons(); if (state) World.sync(state); });
    });
    $('#cam-left').addEventListener('click', () => turnCamera(1));
    $('#cam-right').addEventListener('click', () => turnCamera(-1));
    $('#btn-skip').addEventListener('click', skipAnimations);
    $('#btn-album').addEventListener('click', openAlbum);
    $('#mult-chip').addEventListener('click', () => { if (!state) return; const cur = multFor(state.current); let n = cur % 3 + 1; while (n !== 1 && player(state.current).cash < multFee(n)) n = n % 3 + 1; setMult(n); });
    $('#auto-chip').addEventListener('click', toggleAuto);
    (() => {
      // tap to roll; hold for ~0.6 s to toggle auto-roll
      const b = $('#roll-big');
      let timer = null, held = false;
      b.addEventListener('pointerdown', (e) => { if (e.button > 0) return; held = false; clearTimeout(timer); timer = setTimeout(() => { held = true; toggleAuto(); if (navigator.vibrate) navigator.vibrate(30); }, 600); b.classList.add('is-pressing'); });
      const cancel = () => { clearTimeout(timer); b.classList.remove('is-pressing'); };
      b.addEventListener('pointerleave', cancel);
      b.addEventListener('pointercancel', cancel);
      b.addEventListener('pointerup', cancel);
      b.addEventListener('click', (e) => {
        if (held) { held = false; e.preventDefault(); return; }
        if (!state || busy || state.phase !== 'preRoll' || player(state.current).isBot) return;
        if (Sound) Sound.play('dice');
        act({ type: 'roll' });
      });
    })();
    $('#btn-throw').addEventListener('click', () => ($('#throw-pop').hidden ? openThrowPop(null) : closeThrowPop()));
    $('#throw-pop').addEventListener('click', (e) => {
      const it = e.target.closest('[data-throw-item]');
      if (it) { queueThrow(it.dataset.throwItem); return; }
      const to = e.target.closest('[data-throw-to]');
      if (to) { throwTarget = Number(to.dataset.throwTo); renderThrowPop(); const b = $(`#throw-pop [data-throw-to="${throwTarget}"]`); if (b) b.focus(); return; }
      if (e.target.closest('[data-close-pop]')) { closeThrowPop(); $('#btn-throw').focus(); }
    });
    $('#throw-pop').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeThrowPop(); $('#btn-throw').focus(); } });
    document.addEventListener('pointerdown', (e) => {
      const pop = $('#throw-pop');
      if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest('#btn-throw') && !e.target.closest('.world-canvas') && !e.target.closest('#board')) closeThrowPop();
    });
    // 2D: tapping a player's piece opens the throw menu on them
    $('#board').addEventListener('click', (e) => {
      if (!state) return;
      let best = null, bestD = 30;
      for (const el of $$('#board .piece')) {
        const r = el.getBoundingClientRect();
        const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
        if (d < bestD) { bestD = d; best = el; }
      }
      if (!best) return;
      const pid = Number(best.dataset.pid);
      if (pid === throwerId()) return; // your own piece: let the tile open as usual
      e.stopPropagation();
      openThrowPop(pid, e.clientX, e.clientY);
    }, true);
    $('#btn-mute').addEventListener('click', () => { prefs.muted = !prefs.muted; savePrefs(); syncMute(); });
    document.addEventListener('pointerdown', () => Sound && Sound.unlock(), { once: true });
    if (World && World.available) {
      World.sound = (n) => Sound && Sound.play(n);
      World.onTile = (i) => openDeed(i);
      World.onStatue = () => rubStatue();
      let zoomSave = null;
      World.onZoom = (z) => { prefs.camZoom = z; clearTimeout(zoomSave); zoomSave = setTimeout(savePrefs, 300); };
      World.onViewChange = (v) => { prefs.camView = v; savePrefs(); syncCamButtons(); };
      World.onCharacter = (pid, x, y) => (state && pid === throwerId() ? openDeed(player(pid).pos) : openThrowPop(pid, x, y));
      World.canThrow = () => !!(state && !busy && state.phase === 'preRoll' && canPlay(state.current) && !player(state.current).isBot && !$$('dialog[open]').length);
      World.onThrow = () => act({ type: 'roll' });
    }
    bindPinch();
    new ResizeObserver(() => fitBoard()).observe($('#board-scroll'));
    matchMedia('(min-width: 980px)').addEventListener('change', () => { if (state) setTab($('#layout').dataset.tab); });

    // board keyboard nav
    $('#board').addEventListener('click', (e) => {
      const t = e.target.closest('.tile');
      if (t) { setBoardFocus(Number(t.dataset.i), false); openDeed(Number(t.dataset.i)); }
    });
    $('#board').addEventListener('keydown', (e) => {
      const t = e.target.closest('.tile');
      if (!t) return;
      const i = Number(t.dataset.i);
      let n = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % 40;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i + 39) % 40;
      if (e.key === 'Home') n = 0;
      if (e.key === 'End') n = 39;
      if (n != null) { e.preventDefault(); setBoardFocus(n, true); }
    });

    // delegated clicks for game panels and dialogs
    document.addEventListener('click', async (e) => {
      const closeBtn = e.target.closest('[data-close]');
      if (closeBtn) { closeDialog(closeBtn.closest('dialog')); return; }
      const deed = e.target.closest('[data-deed]');
      if (deed) { openDeed(Number(deed.dataset.deed)); return; }
      const mb = e.target.closest('[data-mult]');
      if (mb && !mb.disabled) { setMult(Number(mb.dataset.mult)); return; }
      const actBtn = e.target.closest('[data-act]');
      if (actBtn && !actBtn.disabled) {
        if (e.detail > 1 || (actBtn.closest('#actions') && !actionsSettled())) return;
        await act(JSON.parse(actBtn.dataset.act));
        return;
      }
      const f = e.target.closest('[data-filter]');
      if (f) { spaceFilter = f.dataset.filter; renderSpaces(); $(`[data-filter="${spaceFilter}"]`).focus(); return; }
      const ui = e.target.closest('[data-ui]');
      if (ui && !ui.disabled) {
        if (e.detail > 1 || (ui.closest('#actions') && !actionsSettled())) return;
        return uiCommand(ui.dataset.ui);
      }
      const m = e.target.closest('[data-menu]');
      if (m) return menuCommand(m.dataset.menu);
    });
    document.addEventListener('submit', (e) => {
      const f = e.target.closest('[data-ui-form="bid"]');
      if (!f) return;
      e.preventDefault();
      if (!actionsSettled()) return;
      const v = Number($('#bid-input').value);
      if (!v) { toast('Enter a bid amount.'); $('#bid-input').focus(); return; }
      act({ type: 'bid', amount: Math.floor(v) });
    });
    // dialog click on backdrop closes (except confirm)
    for (const d of $$('dialog')) {
      d.addEventListener('click', (e) => { if (e.target === d && d.id !== 'dlg-confirm') d.close(); });
    }
    // trade dialog inputs
    $('#dlg-trade').addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'partner') {
        tradeDraft.to = Number(t.value);
        tradeDraft.get = { props: [], cash: 0, passes: [] };
        renderTrade();
        $(`#dlg-trade input[name="partner"][value="${t.value}"]`).focus();
        return;
      }
      const side = t.dataset.side;
      if (!side) return;
      if (t.dataset.prop) {
        const i = Number(t.dataset.prop), arr = tradeDraft[side].props;
        if (t.checked) arr.push(i); else arr.splice(arr.indexOf(i), 1);
      } else if (t.dataset.pass) {
        const arr = tradeDraft[side].passes;
        if (t.checked) arr.push(t.dataset.pass); else arr.splice(arr.indexOf(t.dataset.pass), 1);
      }
      updateTradeStatus();
    });
    $('#dlg-trade').addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.cash == null) return;
      tradeDraft[t.dataset.side].cash = Math.max(0, Math.floor(Number(t.value) || 0));
      updateTradeStatus();
    });
    $('#dlg-trade').addEventListener('click', async (e) => {
      if (e.target.id !== 'btn-send-trade') return;
      const draft = JSON.parse(JSON.stringify(tradeDraft));
      closeDialog($('#dlg-trade'));
      await act({ type: 'proposeTrade', trade: draft });
    });
    $('#dlg-menu').addEventListener('change', (e) => {
      if (e.target.id === 'menu-speed') { prefs.speed = e.target.value; savePrefs(); }
      if (e.target.id === 'menu-motion') { prefs.reduceMotion = e.target.checked; savePrefs(); }
      if (e.target.id === 'menu-throws') { prefs.throws = e.target.checked; savePrefs(); syncThrowButton(); }
    });

    bindChallengeDialog();
    bindLookEditor();
    $('#board').addEventListener('click', (e) => { if (e.target.closest('#statue-btn')) { e.stopPropagation(); rubStatue(); } }, true);
    $('#dlg-explore').addEventListener('click', (e) => {
      const b = e.target.closest('[data-practice]');
      if (!b) return;
      const game = b.dataset.practice;
      startPractice(game, D.DECKS.C.cards.find((c) => c.game === game));
    });

    // keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if ($('#screen-game').hidden || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.target.closest && e.target.closest('input, select, textarea')) return;
      if ($$('dialog[open]').length) return;
      if (e.key === '?') { e.preventDefault(); openDialog($('#dlg-help')); return; }
      if (e.key === '[' || e.key === ']') { e.preventDefault(); turnCamera(e.key === '[' ? 1 : -1); return; }
      if (['1', '2', '3'].includes(e.key) && state && state.phase === 'preRoll' && !player(state.current).isBot) { e.preventDefault(); setMult(Number(e.key)); return; }
      if ((e.key === 'g' || e.key === 'G') && !$('#btn-throw').hidden) { e.preventDefault(); openThrowPop(null); return; }
      if ((e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') && use3D()) { e.preventDefault(); World.zoomBy(e.key === '+' || e.key === '=' ? 0.8 : 1.25); return; }
      if ((e.key === 'v' || e.key === 'V') && use3D()) { e.preventDefault(); setCamView(World.view === 'follow' ? 'board' : 'follow'); return; }
      const k = e.key.toLowerCase();
      if (k.length !== 1) return;
      const b = $(`#actions [data-key="${k}"]`);
      if (b && !b.disabled) { e.preventDefault(); if (actionsSettled()) b.click(); }
    });
  }

  function setBoardFocus(i, focus) {
    const tiles = $$('#board .tile');
    tiles.forEach((t) => { t.tabIndex = Number(t.dataset.i) === i ? 0 : -1; });
    boardFocus = i;
    if (focus) {
      const t = $(`#board .tile[data-i="${i}"]`);
      t.focus();
      if (zoom > 1) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  async function uiCommand(cmd) {
    switch (cmd) {
      case 'manage': openManage(); break;
      case 'trade': openTrade(); break;
      case 'results': showResults(); break;
      case 'challenge': syncChallengeDialog(true); break;
      case 'explore': { const i = exploreHere(); if (i != null) openExplore(i); break; }
      case 'bankrupt': {
        const d = state.debts[0], p = player(d.debtor);
        const ok = await confirmBox({
          title: `Declare bankruptcy?`,
          body: `${p.name} will leave the game. ${d.payees.length === 1 && d.payees[0].to != null ? `${player(d.payees[0].to).name} receives all of ${p.name}’s cash, deeds, and Hold Passes.` : 'Their deeds return to the bank.'}`,
          ok: 'Declare bankruptcy', danger: true,
        });
        if (ok) await act({ type: 'bankrupt' });
        break;
      }
      default: break;
    }
  }
  async function menuCommand(cmd) {
    const dlg = $('#dlg-menu');
    if (cmd === 'help') { closeDialog(dlg); openDialog($('#dlg-help')); }
    if (cmd === 'album') { closeDialog(dlg); openAlbum(); }
    if (cmd === 'room') { closeDialog(dlg); onlineRoom.open(); }
    if (cmd === 'quit') {
      closeDialog(dlg);
      clearTimeout(botTimer);
      saveGame();
      showScreen('screen-title'); refreshTitle(); $('#btn-resume').focus();
    }
    if (cmd === 'end') {
      closeDialog(dlg);
      const ok = await confirmBox({ title: 'End the game now?', body: 'Players will be ranked by net worth. This can’t be undone.', ok: 'End game', danger: true });
      if (ok) await act({ type: 'endGameNow' });
    }
  }

  // Results screen reached via "View final board" uses the Game over action → back to results.
  function syncMute() {
    if (Sound) Sound.setMuted(prefs.muted);
    if (World && World.available) World.setMuted(prefs.muted);
    const b = $('#btn-mute');
    b.classList.toggle('is-muted', !!prefs.muted);
    b.setAttribute('aria-pressed', !!prefs.muted);
    b.setAttribute('aria-label', prefs.muted ? 'Unmute sound' : 'Mute sound');
  }

  /* ---------- money changes beside balances ---------- */
  /** Cash amounts count up or down to their new value instead of jumping (instant with reduced motion). */
  const cashTweens = {};
  function countCash(pid, from, to) {
    if (reducedMotion() || from === to) return;
    const ms = Math.min(900, 380 + Math.abs(to - from) / 4);
    // show the old amount right away so the new one never flashes before the count starts
    const cur = cashTweens[pid];
    if (cur) from = Math.round(cur.from + (cur.to - cur.from) * Math.min(1, (performance.now() - cur.start) / cur.ms));
    for (const el of $$(`[data-cash-of="${pid}"] > strong`)) el.textContent = money(from);
    cashTweens[pid] = { from, to, start: performance.now(), ms };
    const tick = (now) => {
      const tw = cashTweens[pid];
      if (!tw || !state || !state.players[pid]) return;
      const k = Math.min(1, (now - tw.start) / tw.ms), e = 1 - Math.pow(1 - k, 3);
      const v = k >= 1 ? state.players[pid].cash : Math.round(tw.from + (tw.to - tw.from) * e);
      for (const el of $$(`[data-cash-of="${pid}"] > strong`)) {
        el.textContent = money(v);
        el.classList.toggle('is-counting', k < 1);
        el.classList.toggle('is-up', tw.to > tw.from);
      }
      if (k < 1) requestAnimationFrame(tick); else delete cashTweens[pid];
    };
    requestAnimationFrame(tick);
  }
  function showDeltas(prev, next) {
    let bought = null;
    for (const [i, pr] of Object.entries(next.props)) if (prev.props[i].owner == null && pr.owner != null) bought = { i: Number(i), pid: pr.owner };
    let any = false;
    next.players.forEach((p, k) => {
      const d = p.cash - prev.players[k].cash;
      if (!d) return;
      any = true;
      const note = bought && bought.pid === k ? ` · ${sp(bought.i).short}` : '';
      const text = `${d > 0 ? '+' : '−'}${money(Math.abs(d))}${note}`;
      countCash(k, prev.players[k].cash, p.cash);
      for (const host of $$(`[data-cash-of="${k}"]`)) {
        const chip = document.createElement('span');
        chip.className = `cash-delta ${d > 0 ? 'up' : 'down'}`;
        chip.textContent = text;
        host.appendChild(chip);
        setTimeout(() => chip.remove(), reducedMotion() ? 3500 : 2600);
      }
    });
    if (any && Sound) Sound.play('coin');
  }

  /* ---------- character portraits (same model as the board) ---------- */
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const portraitUrls = {};
  function lookOf(p) { return p.look || D.defaultLook(p.style || p.id || 0); }
  function portraitImg(look, color, cls, alt) {
    if (!World || !World.available) return '';
    const key = JSON.stringify(look) + color;
    return `<img class="portrait ${cls || ''}" alt="${esc(alt || '')}" data-look='${esc(JSON.stringify(look))}' data-color="${color}" src="${portraitUrls[key] || BLANK}">`;
  }
  function pic(p, cls) {
    const look = lookOf(p), color = pstyle(p).color;
    const img = portraitImg(look, color, cls, '');
    return img ? `<span class="pic ${cls || ''}">${img}${tokenSVG(p, 'pic-token')}</span>` : tokenSVG(p, cls);
  }
  function hydratePortraits(root) {
    if (!World || !World.available) return;
    for (const img of root.querySelectorAll('img.portrait[data-look]')) {
      if (img.src !== BLANK) continue;
      const look = JSON.parse(img.dataset.look), color = img.dataset.color, key = JSON.stringify(look) + color;
      if (portraitUrls[key]) { img.src = portraitUrls[key]; continue; }
      World.portrait(look, color).then((url) => {
        portraitUrls[key] = url;
        for (const other of document.querySelectorAll('img.portrait[data-look]')) if (other.dataset.color === color && other.dataset.look === img.dataset.look) other.src = url;
      }).catch(() => {});
    }
  }

  function init() {
    onlineRoom = (linkRooms ? window.CoogLinkRoom : window.CoogOnline).createRoom({
      onLobby: showRoomSetup,
      onStartGame(config, pid) {
        online = { role: 'host', pid };
        prefs = Object.assign(prefs, { speed: config.speed, throws: config.throws, reduceMotion: config.reduceMotion });
        savePrefs();
        state = E.newGame(config);
        sendOnlineState();
        enterGame();
      },
      onStart(names, mode) {
        online = { role: 'host', pid: 0 };
        state = E.newGame({ players: names.map((name) => ({ name })), mode });
        sendOnlineState();
        enterGame();
      },
      onPeerReady: (seat) => sendOnlineState([seat]),
      onAction: receiveOnlineAction,
      onSnapshot: receiveOnlineState,
      onStatus: onlineStatusChanged,
      onError(message) {
        if (!isGuest()) return;
        online.pending = false;
        onlineStatusChanged();
        if (typeof message.message === 'string') toast(message.message);
      },
      onLeave: leaveOnline,
      canLeave: () => !busy,
      onUnavailable: () => toast('Online play needs a browser with WebRTC support.'),
    });
    applyMotionPref();
    syncMute();
    bind();
    if (DEMO) {
      const names = ['Hao', 'Bea', 'Sam', 'Ana'];
      state = E.newGame({ players: names.map((name) => ({ name, isBot: true })) });
      enterGame();
      toast('Demo game: four computer players. Your saved game is untouched.');
      return;
    }
    refreshTitle();
    showScreen('screen-title');
    onlineRoom.openFromLink?.();
  }
  init();

  // expose a tiny hook for automated testing in the browser console
  window.CoogUI = { get state() { return state; }, act, loadSave, load(s) { state = E.migrate(s); saveGame(); enterGame(); } };
})();
