/* Coog Estates — rules engine.
 * Pure and deterministic: dispatch(state, action) returns a new plain-JSON state (or throws a
 * RuleError). Dice and deck shuffles come from a seeded PRNG stored in the state, so a saved
 * game resumes exactly where it left off. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const D = isNode ? require('./data.js') : root.CoogData;
  const Ch = isNode ? require('./challenges.js') : root.CoogChallenges;
  const api = factory(D, Ch);
  if (isNode) module.exports = api; else root.CoogEngine = api;
})(typeof self !== 'undefined' ? self : this, function (D, Ch) {
  'use strict';

  const R = D.RULES;
  const SAVE_VERSION = 3;
  const BOARD = D.SPACES.length;

  class RuleError extends Error {}
  const fail = (msg) => { throw new RuleError(msg); };
  const money = (n) => '$' + n.toLocaleString('en-US');

  /* ---------- randomness ---------- */
  function rnd(s) {
    s.seed = (s.seed + 0x6D2B79F5) >>> 0;
    let t = s.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const die = (s) => 1 + Math.floor(rnd(s) * 6);
  function shuffled(s, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd(s) * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- lookups ---------- */
  const space = (i) => D.SPACES[i];
  const isOwnable = (sp) => sp.type === 'prop' || sp.type === 'transit' || sp.type === 'utility';
  const groupOf = (i) => space(i).group;
  const members = (g) => D.GROUPS[g].members;
  const alive = (s) => s.players.filter((p) => !p.bankrupt);
  const propsOf = (s, pid) => Object.keys(s.props).map(Number).filter((i) => s.props[i].owner === pid);

  function ownsGroup(s, pid, g) {
    return members(g).every((i) => s.props[i].owner === pid);
  }
  function countOwned(s, pid, type) {
    return D.SPACES.filter((sp) => sp.type === type && s.props[sp.i].owner === pid).length;
  }
  function expansionsOwned(s, pid) {
    return propsOf(s, pid).reduce((n, i) => n + s.props[i].level, 0);
  }
  function buildCost(i) { return D.GROUPS[groupOf(i)].build; }
  function mortgageValue(i) { return Math.floor(space(i).price / 2); }
  function unmortgageCost(i) { return Math.ceil(mortgageValue(i) * R.unmortgageRate); }

  /** Rent on a campus building at an upgrade level (1–4 Expansions, 5 = Landmark). Each set can have its own curve. */
  function streetRent(i, level) {
    const sp = space(i);
    const curve = (D.GROUPS[sp.group] && D.GROUPS[sp.group].mult) || R.levelMult;
    const r = sp.base * curve[level];
    return r >= 100 ? Math.round(r / 5) * 5 : r; // keep big rents on tidy $5 steps
  }
  /** Rent owed for landing on space i. For utilities pass the dice total. */
  function rentFor(s, i, diceTotal, opts) {
    const sp = space(i), pr = s.props[i];
    opts = opts || {};
    if (!pr || pr.owner == null || pr.mortgaged) return 0;
    if (sp.type === 'prop') {
      if (pr.level > 0) return streetRent(i, pr.level);
      return ownsGroup(s, pr.owner, sp.group) ? sp.base * 2 : sp.base;
    }
    if (sp.type === 'transit') {
      const n = countOwned(s, pr.owner, 'transit');
      return R.transitRent[n - 1] * (opts.mult || 1);
    }
    if (sp.type === 'utility') {
      const mult = opts.utilMult || (countOwned(s, pr.owner, 'utility') >= 2 ? R.utilMult[1] : R.utilMult[0]);
      return (diceTotal || 0) * mult;
    }
    return 0;
  }

  const E_rent = (s, i) => rentFor(s, i, 7);

  function netWorth(s, pid) {
    const p = s.players[pid];
    if (p.bankrupt) return 0;
    let total = p.cash;
    for (const i of propsOf(s, pid)) {
      const pr = s.props[i];
      total += pr.mortgaged ? space(i).price - mortgageValue(i) : space(i).price;
      if (pr.level) total += pr.level * buildCost(i);
    }
    return total;
  }

  /* ---------- who may act ---------- */
  /** Player whose input the game is waiting on. */
  function actingPlayer(s) {
    switch (s.phase) {
      case 'auction': return s.auction.active[s.auction.turn];
      case 'debt': return s.debts[0].debtor;
      case 'trade': return s.trade.to;
      case 'challenge': return challengeActor(s);
      case 'gameOver': return null;
      default: return s.current;
    }
  }
  /** Role ('challenger'|'opponent') and turn info for the current challenge step. */
  function challengeTurn(s) {
    const c = s.challenge;
    if (!c || c.stage !== 'play') return null;
    return Ch.turn(c.game, c.puzzle, c.progress);
  }
  function challengeActor(s) {
    const c = s.challenge;
    if (c.stage !== 'play') return c.pid;
    const t = challengeTurn(s);
    if (!t) return c.pid;
    if (t.role === 'opponent') return c.opp;
    if (t.kind === 'reveal' && c.opp != null && s.players[c.pid].isBot && !s.players[c.opp].isBot) return c.opp;
    return c.pid;
  }
  /** Player allowed to build / sell / mortgage right now, or null. */
  function manager(s) {
    if (s.phase === 'debt') return s.debts[0].debtor;
    if (s.phase === 'preRoll' || s.phase === 'postRoll' || s.phase === 'awaitBuy') return s.current;
    return null;
  }

  /* ---------- validation helpers (return a reason string, or null when allowed) ---------- */
  function whyNotBuild(s, pid, i) {
    const sp = space(i), pr = s.props[i];
    if (!sp || sp.type !== 'prop') return 'Only campus buildings can be expanded.';
    if (pr.owner !== pid) return 'You do not own this deed.';
    if (!ownsGroup(s, pid, sp.group)) return `Own all of ${D.GROUPS[sp.group].name} first.`;
    if (members(sp.group).some((m) => s.props[m].mortgaged)) return 'Unmortgage every deed in this group first.';
    if (pr.level >= R.maxLevel) return 'Already has a Landmark Upgrade.';
    const min = Math.min(...members(sp.group).map((m) => s.props[m].level));
    if (pr.level > min) return 'Build evenly: expand the other deeds in this group first.';
    if (pr.level === R.maxExpansions) { if (s.bankLandmarks <= 0) return 'The bank is out of Landmark Upgrades.'; }
    else if (s.bankExpansions <= 0) return 'The bank is out of Expansion pieces.';
    if (s.players[pid].cash < buildCost(i)) return `You need ${money(buildCost(i))}.`;
    return null;
  }
  function whyNotSell(s, pid, i) {
    const sp = space(i), pr = s.props[i];
    if (!sp || sp.type !== 'prop') return 'No Expansions here.';
    if (pr.owner !== pid) return 'You do not own this deed.';
    if (pr.level <= 0) return 'No Expansions to sell.';
    const max = Math.max(...members(sp.group).map((m) => s.props[m].level));
    if (pr.level < max) return 'Sell evenly: sell from the most-expanded deeds first.';
    return null;
  }
  function whyNotMortgage(s, pid, i) {
    const sp = space(i), pr = s.props[i];
    if (!sp || !isOwnable(sp)) return 'Not a deed.';
    if (pr.owner !== pid) return 'You do not own this deed.';
    if (pr.mortgaged) return 'Already mortgaged.';
    if (sp.type === 'prop' && members(sp.group).some((m) => s.props[m].level > 0)) return 'Sell all Expansions in this group first.';
    return null;
  }
  function whyNotUnmortgage(s, pid, i) {
    const sp = space(i), pr = s.props[i];
    if (!sp || !isOwnable(sp)) return 'Not a deed.';
    if (pr.owner !== pid) return 'You do not own this deed.';
    if (!pr.mortgaged) return 'Not mortgaged.';
    if (s.players[pid].cash < unmortgageCost(i)) return `You need ${money(unmortgageCost(i))}.`;
    return null;
  }
  function tradeLocked(s, i) {
    const sp = space(i);
    return sp.type === 'prop' && members(sp.group).some((m) => s.props[m].level > 0);
  }
  function whyNotTrade(s, t) {
    if (!t || t.to == null) return 'Choose a trading partner.';
    const from = s.current;
    if (t.to === from) return 'You cannot trade with yourself.';
    const other = s.players[t.to];
    if (!other || other.bankrupt) return 'That player is out of the game.';
    const sides = [[from, t.give], [t.to, t.get]];
    let items = 0;
    for (const [pid, side] of sides) {
      const p = s.players[pid];
      for (const i of side.props) {
        if (!s.props[i] || s.props[i].owner !== pid) return `${p.name} does not own ${space(i).short}.`;
        if (tradeLocked(s, i)) return `Sell the Expansions in ${D.GROUPS[groupOf(i)].name} before trading ${space(i).short}.`;
      }
      for (const c of side.passes) if (!p.passes.includes(c)) return `${p.name} does not hold that Hold Pass.`;
      if (!Number.isInteger(side.cash) || side.cash < 0) return 'Cash must be a whole number of dollars.';
      if (side.cash > p.cash) return `${p.name} only has ${money(p.cash)}.`;
      items += side.props.length + side.passes.length + (side.cash > 0 ? 1 : 0);
    }
    if (!t.give.props.length && !t.give.passes.length && !t.give.cash) {
      if (!t.get.props.length && !t.get.passes.length && !t.get.cash) return 'Add something to the trade.';
    }
    if (!items) return 'Add something to the trade.';
    return null;
  }

  /* ---------- logging ---------- */
  function log(s, text, kind) {
    s.logN += 1;
    s.log.push({ n: s.logN, text, kind: kind || 'info', round: s.round });
    if (s.log.length > 150) s.log.splice(0, s.log.length - 150);
  }
  function tx(s, text) {
    s.lastTx = { text, seq: s.seq };
    log(s, text, 'money');
  }

  /* ---------- money ---------- */
  function gain(s, pid, amount, reason) {
    s.players[pid].cash += amount;
    tx(s, `${s.players[pid].name} collected ${money(amount)} (${reason}).`);
  }
  /** Charge a player. payees: [{to: playerId|null(bank), amount}]. Returns true if paid in full,
   * otherwise queues a debt the player must settle (raise funds or declare bankruptcy). */
  function charge(s, from, payees, reason) {
    payees = payees
      .filter((x) => x.amount > 0)
      .map((x) => ({ to: x.to != null && s.players[x.to].bankrupt ? null : x.to, amount: x.amount }));
    const total = payees.reduce((n, x) => n + x.amount, 0);
    if (!total) return true;
    const p = s.players[from];
    if (p.cash >= total) {
      payAll(s, from, payees, reason);
      return true;
    }
    s.debts.push({ debtor: from, payees, total, reason });
    log(s, `${p.name} owes ${money(total)} for ${reason} but has only ${money(p.cash)}.`, 'warn');
    return false;
  }
  function payAll(s, from, payees, reason) {
    const p = s.players[from];
    const toPot = rules(s).parkPot && !/^roll multiplier/.test(reason);
    for (const x of payees) {
      p.cash -= x.amount;
      if (x.to != null) s.players[x.to].cash += x.amount;
      else if (toPot) s.pot = (s.pot || 0) + x.amount;
    }
    const total = payees.reduce((n, x) => n + x.amount, 0);
    const toPlayers = payees.filter((x) => x.to != null);
    let who = 'the bank';
    if (toPlayers.length === 1 && payees.length === 1) who = s.players[toPlayers[0].to].name;
    else if (toPlayers.length > 1) who = toPlayers.map((x) => s.players[x.to].name).join(', ');
    tx(s, `${p.name} paid ${money(total)} to ${who} (${reason}).`);
  }

  /* ---------- movement ---------- */
  /** House rules for this game (older saves have none, so they get the standard rules). */
  function normRules(r) {
    const H = R.houseDefaults, O = R.houseOptions, x = Object.assign({}, H, r || {});
    const pick = (k) => (O[k].includes(x[k]) ? x[k] : H[k]);
    return {
      startCash: pick('startCash'), goSalary: pick('goSalary'), botLevel: pick('botLevel'),
      auctions: x.auctions !== false, multiplier: x.multiplier !== false, challenges: x.challenges !== false, parkPot: !!x.parkPot,
    };
  }
  const rules = (s) => s.rules || R.houseDefaults;
  /** The roll multiplier applies to the player whose turn it is, for everything that roll sets off. */
  function boost(s, pid) { return pid === s.current ? (s.mult || 1) : 1; }
  const boostNote = (s, pid) => (boost(s, pid) > 1 ? ` ×${boost(s, pid)}` : '');
  function collectGo(s, pid) {
    gain(s, pid, rules(s).goSalary * boost(s, pid), 'passed GO' + boostNote(s, pid));
  }
  function moveSteps(s, pid, steps, opts) {
    const p = s.players[pid];
    const from = p.pos;
    const to = (((from + steps) % BOARD) + BOARD) % BOARD;
    s.anim.push({ pid, from, to, steps });
    p.pos = to;
    if (steps < 0) log(s, `${p.name} moved back ${-steps} spaces to ${space(to).short}.`);
    if (steps > 0 && from + steps >= BOARD) collectGo(s, pid);
    land(s, pid, opts || {});
  }
  function advanceTo(s, pid, target, opts) {
    const from = s.players[pid].pos;
    const steps = (target - from + BOARD) % BOARD;
    log(s, `${s.players[pid].name} advanced to ${space(target).short}.`);
    moveSteps(s, pid, steps, opts);
  }
  function sendToHold(s, pid, why) {
    const p = s.players[pid];
    s.anim.push({ pid, from: p.pos, to: R.holdIndex, steps: 0, jump: true });
    p.pos = R.holdIndex;
    p.inHold = true;
    p.holdTurns = 0;
    if (pid === s.current) { s.extraRoll = false; s.doubles = 0; }
    log(s, `${p.name} was sent to Academic Hold (${why}).`, 'warn');
  }

  function land(s, pid, opts) {
    const p = s.players[pid];
    const sp = space(p.pos);
    s.landed = { pid, space: sp.i, seq: s.seq, turn: s.turnId || 0 };
    switch (sp.type) {
      case 'prop': case 'transit': case 'utility': {
        const pr = s.props[sp.i];
        if (pr.owner == null) {
          s.pending = { type: 'buy', space: sp.i, pid };
          log(s, `${p.name} landed on ${sp.short}. It is for sale at ${money(sp.price)}.`);
          return;
        }
        if (pr.owner === pid) { log(s, `${p.name} landed on their own deed, ${sp.short}.`); return; }
        if (pr.mortgaged) {
          log(s, `${p.name} landed on ${sp.short}. It is mortgaged, so no rent is due.`);
          return;
        }
        let total = s.dice ? s.dice[0] + s.dice[1] : 0;
        if (sp.type === 'utility' && opts.utilMult) {
          const d = [die(s), die(s)];
          s.cardDice = d;
          total = d[0] + d[1];
          log(s, `${p.name} rolled ${d[0]} + ${d[1]} = ${total} for the utility bill.`);
        }
        const rent = rentFor(s, sp.i, total, opts);
        log(s, `${p.name} landed on ${sp.short}, owned by ${s.players[pr.owner].name}. Rent is ${money(rent)}.`);
        charge(s, pid, [{ to: pr.owner, amount: rent }], `rent on ${sp.short}`);
        return;
      }
      case 'card': drawCard(s, pid, sp.deck); return;
      case 'challenge':
        if (!rules(s).challenges) { log(s, `${p.name} takes a breather at ${sp.short} (Challenge Boxes are off).`); return; }
        drawChallenge(s, pid); return;
      case 'park':
        if (rules(s).parkPot && s.pot > 0) {
          const pot = s.pot; s.pot = 0;
          gain(s, pid, pot, `the ${sp.short} jackpot`);
          return;
        }
        log(s, `${p.name} is relaxing at ${sp.short}.`);
        return;
      case 'tax':
        log(s, `${p.name} landed on ${sp.short}.`);
        charge(s, pid, [{ to: null, amount: sp.amount * boost(s, pid) }], sp.name + boostNote(s, pid));
        return;
      case 'gotohold': sendToHold(s, pid, 'landed on Go to Academic Hold'); return;
      case 'go': log(s, `${p.name} landed on GO.`); return;
      case 'hold': log(s, `${p.name} is just visiting Academic Hold.`); return;
      default: log(s, `${p.name} is relaxing at ${sp.short}.`);
    }
  }

  /* ---------- cards ---------- */
  function drawCard(s, pid, deck) {
    const id = s.decks[deck].shift();
    const card = D.CARD_BY_ID[id];
    const p = s.players[pid];
    s.lastCard = { deck, id, pid, seq: s.seq };
    log(s, `${p.name} drew ${D.DECKS[deck].name}: “${card.text}”`, 'card');
    if (card.act.type !== 'pass' && card.act.type !== 'paw') s.decks[deck].push(id);
    const a = card.act;
    switch (a.type) {
      case 'advance': advanceTo(s, pid, a.to); break;
      case 'nearest': {
        let i = p.pos;
        do { i = (i + 1) % BOARD; } while (space(i).type !== a.kind);
        advanceTo(s, pid, i, a.kind === 'transit' ? { mult: 2 } : { utilMult: R.utilMult[1] });
        break;
      }
      case 'back': moveSteps(s, pid, -a.n); break;
      case 'hold': sendToHold(s, pid, 'card'); break;
      case 'pass': p.passes.push(id); log(s, `${p.name} keeps the Hold Pass.`); break;
      case 'paw': p.paws.push(id); log(s, `${p.name} keeps Rub the Paw for one reroll.`); break;
      case 'quiz': startInteractive(s, pid, { deck, cardId: id, game: a.game, stakes: a.game }); break;
      case 'gain': gain(s, pid, a.amount * boost(s, pid), D.DECKS[deck].name + boostNote(s, pid)); break;
      case 'pay': charge(s, pid, [{ to: null, amount: a.amount * boost(s, pid) }], D.DECKS[deck].name + boostNote(s, pid)); break;
      case 'payEach':
        charge(s, pid, alive(s).filter((o) => o.id !== pid).map((o) => ({ to: o.id, amount: a.amount * boost(s, pid) })), D.DECKS[deck].name + boostNote(s, pid));
        break;
      case 'collectEach':
        for (const o of alive(s)) if (o.id !== pid) charge(s, o.id, [{ to: pid, amount: a.amount * boost(s, pid) }], D.DECKS[deck].name + boostNote(s, pid));
        break;
      case 'repairs': {
        const n = expansionsOwned(s, pid);
        if (!n) { log(s, `${p.name} owns no Expansions, so nothing is due.`); break; }
        charge(s, pid, [{ to: null, amount: n * a.amount * boost(s, pid) }], `${n} Expansion${n === 1 ? '' : 's'} × ${money(a.amount)}${boostNote(s, pid)}`);
        break;
      }
      default: break;
    }
  }
  function returnPass(s, id) {
    s.decks[D.CARD_BY_ID[id].deck].push(id);
  }

  /* ---------- Cougar Challenges & interactive cards ---------- */
  function nextActive(s, pid) {
    let k = pid;
    do { k = (k + 1) % s.players.length; } while (s.players[k].bankrupt);
    return k;
  }
  function drawChallenge(s, pid) {
    if (!s.decks.C.length) {
      s.decks.C = shuffled(s, s.discard.C);
      s.discard.C = [];
      log(s, 'The Cougar Challenge deck is reshuffled.', 'card');
    }
    const id = s.decks.C.shift();
    startInteractive(s, pid, { deck: 'C', cardId: id, game: D.CARD_BY_ID[id].game, stakes: 'challenge' });
  }
  function startInteractive(s, pid, info) {
    const g = Ch.GAMES[info.game];
    const card = D.CARD_BY_ID[info.cardId];
    const opp = g.duel ? nextActive(s, pid) : null;
    const seed = Math.floor(rnd(s) * 2147483647);
    const ctx = { rotation: s.casaTurn || 0 };
    if (info.game === 'casa') s.casaTurn = (s.casaTurn || 0) + 1;
    const puzzle = Ch.gen(info.game, seed, ctx);
    s.challenge = Object.assign({}, info, {
      pid, opp, seed, puzzle, progress: Ch.init(info.game, puzzle),
      stage: info.stakes === 'challenge' ? 'offer' : 'play', outcome: null, payouts: [], summary: null,
    });
    s.lastCard = { deck: info.deck, id: info.cardId, pid, seq: s.seq };
    const who = s.players[pid].name;
    if (info.deck === 'C') log(s, `${who} opened a Cougar Challenge Box: ${card.title}${opp != null ? ` vs. ${s.players[opp].name}` : ''}.`, 'card');
    else log(s, `${who} drew ${D.DECKS[info.deck].name}: ${card.title}.`, 'card');
  }
  function finishChallenge(s) {
    const c = s.challenge, P = D.CHALLENGE;
    const out = Ch.outcome(c.game, c.puzzle, c.progress);
    const names = { c: s.players[c.pid].name, o: c.opp != null ? s.players[c.opp].name : '' };
    c.outcome = out;
    c.summary = Ch.summary(c.game, c.puzzle, c.progress, names);
    c.stage = 'result';
    const title = D.CARD_BY_ID[c.cardId].title;
    // the roller's payouts follow their roll multiplier; an opponent's bonus does not
    const pay = (pid, amount) => { amount *= boost(s, pid); c.payouts.push({ pid, amount: -amount }); charge(s, pid, [{ to: null, amount }], title + boostNote(s, pid)); };
    const earn = (pid, amount) => { amount *= boost(s, pid); c.payouts.push({ pid, amount }); gain(s, pid, amount, title + boostNote(s, pid)); };
    if (c.stakes === 'challenge') {
      if (out === 'win') earn(c.pid, P.win);
      else if (out === 'lose') { pay(c.pid, P.lose); if (c.opp != null) earn(c.opp, P.oppBonus); }
      else log(s, `${title} ends in a tie. No money changes hands.`);
    } else {
      const q = P.quiz[c.stakes];
      if (out === 'win') earn(c.pid, q.win);
      else if (q.lose) pay(c.pid, q.lose);
    }
    log(s, `${title}: ${out === 'win' ? `${names.c} wins` : out === 'lose' ? (c.opp != null ? `${names.o} wins` : `${names.c} doesn’t make it`) : 'tie'}. ${c.summary}`, 'card');
  }
  function closeChallenge(s) {
    const c = s.challenge;
    if (c.deck === 'C') s.discard.C.push(c.cardId);
    s.challenge = null;
  }

  /* ---------- rolling ---------- */
  function resolveMoveRoll(s, d) {
    const pid = s.current;
    const sum = d[0] + d[1], dbl = d[0] === d[1];
    if (dbl) {
      s.doubles += 1;
      if (s.doubles >= 3) { sendToHold(s, pid, 'three doubles in a row'); return; }
      s.extraRoll = true;
    } else s.extraRoll = false;
    moveSteps(s, pid, sum);
  }

  /* ---------- flow ---------- */
  /** After any resolution step, decide what the game is waiting on next. */
  function settle(s) {
    if (s.phase === 'gameOver') return;
    if (s.challenge) { s.phase = 'challenge'; return; }
    if (s.debts.length) { s.phase = 'debt'; return; }
    if (s.pending) { s.phase = 'awaitBuy'; return; }
    if (s.auction) { s.phase = 'auction'; return; }
    if (s.forceEnd) { s.forceEnd = false; nextTurn(s); return; }
    if (s.cont) {
      const c = s.cont; s.cont = null;
      if (c.kind === 'move' && !s.players[c.pid].bankrupt) moveSteps(s, c.pid, c.steps);
      settle(s);
      return;
    }
    const p = s.players[s.current];
    s.phase = s.extraRoll && !p.inHold ? 'preRoll' : 'postRoll';
    if (s.phase === 'preRoll' && s.extraRoll) log(s, `Doubles! ${p.name} rolls again.`);
  }

  function nextTurn(s) {
    const prev = s.current;
    s.players[prev].turns += 1;
    s.doubles = 0;
    s.extraRoll = false;
    s.cardDice = null;
    s.tradesThisTurn = 0;
    s.landed = null;
    s.turnId = (s.turnId || 0) + 1;
    s.mult = 1;
    if (checkGameOver(s)) return;
    const n = s.players.length;
    let next = prev;
    do { next = (next + 1) % n; } while (s.players[next].bankrupt);
    if (next <= prev) {
      if (s.mode === 'quick' && s.round >= s.roundLimit) { endGame(s, 'semester'); return; }
      s.round += 1;
      log(s, `Round ${s.round}${s.mode === 'quick' ? ` of ${s.roundLimit}` : ''} begins.`, 'round');
    }
    s.current = next;
    s.phase = 'preRoll';
    const p = s.players[next];
    log(s, p.inHold ? `${p.name}'s turn — in Academic Hold (attempt ${p.holdTurns + 1} of ${R.maxHoldAttempts}).` : `${p.name}'s turn.`, 'turn');
  }

  function checkGameOver(s) {
    if (alive(s).length <= 1) { endGame(s, 'lastStanding'); return true; }
    return false;
  }

  function standings(s) {
    const rows = s.players.map((p) => ({
      pid: p.id, name: p.name, cash: p.cash, netWorth: netWorth(s, p.id),
      props: propsOf(s, p.id), bankrupt: p.bankrupt, bankruptSeq: p.bankruptSeq,
    }));
    rows.sort((a, b) => {
      if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
      if (a.bankrupt) return b.bankruptSeq - a.bankruptSeq;
      return b.netWorth - a.netWorth || b.cash - a.cash;
    });
    let rank = 0;
    rows.forEach((r, k) => {
      const prev = rows[k - 1];
      if (!prev || prev.bankrupt !== r.bankrupt || r.bankrupt || prev.netWorth !== r.netWorth || prev.cash !== r.cash) rank = k + 1;
      r.rank = rank;
    });
    return rows;
  }

  function endGame(s, reason) {
    s.phase = 'gameOver';
    s.pending = null; s.auction = null; s.debts = []; s.cont = null; s.trade = null; s.forceEnd = false;
    s.endReason = reason;
    s.results = standings(s);
    s.winners = s.results.filter((r) => r.rank === 1 && !r.bankrupt).map((r) => r.pid);
    const names = s.winners.map((w) => s.players[w].name).join(' & ');
    const why = reason === 'semester' ? `The semester is over after ${s.roundLimit} rounds.`
      : reason === 'lastStanding' ? 'Every other player is bankrupt.' : 'The game was ended early.';
    log(s, `${why} ${names} ${s.winners.length > 1 ? 'tie' : 'wins'}!`, 'end');
  }

  function goBankrupt(s, pid, debt) {
    const p = s.players[pid];
    // Expansions go back to the bank at half price; that cash joins the estate.
    for (const i of propsOf(s, pid)) {
      const pr = s.props[i];
      if (pr.level) {
        p.cash += pr.level * Math.floor(buildCost(i) / 2);
        s.bankExpansions += Math.min(pr.level, R.maxExpansions);
        if (pr.level > R.maxExpansions) s.bankLandmarks += 1;
        pr.level = 0;
      }
    }
    const livePayees = debt.payees.filter((x) => x.to != null && !s.players[x.to].bankrupt);
    const creditor = debt.payees.length === 1 && livePayees.length === 1 ? livePayees[0].to : null;
    if (creditor != null) {
      const c = s.players[creditor];
      c.cash += p.cash;
      for (const i of propsOf(s, pid)) s.props[i].owner = creditor;
      c.passes.push(...p.passes);
      c.paws.push(...p.paws);
      log(s, `${p.name} is bankrupt! ${c.name} takes ${money(p.cash)} and every deed (mortgages stay in place).`, 'bankrupt');
    } else {
      // Owed to the bank (or to several players): cash is shared among player creditors, deeds return to the bank.
      for (const x of livePayees) {
        s.players[x.to].cash += Math.min(x.amount, Math.floor(p.cash / livePayees.length));
      }
      for (const i of propsOf(s, pid)) Object.assign(s.props[i], { owner: null, mortgaged: false, level: 0 });
      for (const c of p.passes) returnPass(s, c);
      for (const c of p.paws) returnPass(s, c);
      log(s, `${p.name} is bankrupt! Their deeds return to the bank, unmortgaged and for sale again.`, 'bankrupt');
    }
    p.cash = 0; p.passes = []; p.paws = []; p.inHold = false; p.holdTurns = 0;
    p.bankrupt = true; p.bankruptSeq = s.seq;
    s.debts = s.debts.filter((d) => d.debtor !== pid);
    if (pid === s.current) { s.forceEnd = true; s.cont = null; s.pending = null; s.extraRoll = false; }
    checkGameOver(s);
  }

  /* ---------- actions ---------- */
  function needPhase(s, ...phases) {
    if (!phases.includes(s.phase)) fail(`That isn't possible right now.`);
  }
  function needActor(s, a, pid) {
    if (a.player != null && a.player !== pid) fail(`It is ${s.players[pid].name}'s decision.`);
  }
  function validDice(d) {
    return Array.isArray(d) && d.length === 2 && d.every((x) => Number.isInteger(x) && x >= 1 && x <= 6) ? d.slice() : null;
  }

  const handlers = {
    roll(s, a) {
      needPhase(s, 'preRoll');
      needActor(s, a, s.current);
      const pid = s.current, p = s.players[pid];
      const m = rules(s).multiplier && [1, 2, 3].includes(a.mult) ? a.mult : 1;
      const fee = R.multFee[m] || 0;
      if (fee && p.cash < fee) fail(`You need ${money(fee)} to roll at ×${m}.`);
      const d = validDice(a.dice) || [die(s), die(s)];
      s.dice = d; s.cardDice = null;
      s.mult = m;
      if (fee) charge(s, pid, [{ to: null, amount: fee }], `roll multiplier ×${m}`);
      const sum = d[0] + d[1], dbl = d[0] === d[1];
      log(s, `${p.name} rolled ${d[0]} + ${d[1]} = ${sum}${dbl ? ' (doubles)' : ''}.`, 'roll');
      if (p.inHold) {
        s.extraRoll = false;
        if (dbl) {
          p.inHold = false; p.holdTurns = 0;
          log(s, `${p.name} rolled doubles and leaves Academic Hold.`);
          moveSteps(s, pid, sum);
        } else {
          p.holdTurns += 1;
          if (p.holdTurns >= R.maxHoldAttempts) {
            p.inHold = false; p.holdTurns = 0;
            log(s, `Third try without doubles — ${p.name} must pay the ${money(R.holdFine)} fine and move.`, 'warn');
            if (charge(s, pid, [{ to: null, amount: R.holdFine }], 'Academic Hold fine')) moveSteps(s, pid, sum);
            else s.cont = { kind: 'move', pid, steps: sum };
          } else {
            log(s, `No doubles. ${p.name} stays in Academic Hold (${R.maxHoldAttempts - p.holdTurns} tr${R.maxHoldAttempts - p.holdTurns === 1 ? 'y' : 'ies'} left).`);
          }
        }
      } else if (p.paws.length) {
        // Rub the Paw: decide to keep or reroll before anything is evaluated.
        s.rolled = { dice: d };
        s.phase = 'rolled';
        log(s, `${p.name} can keep this roll or Rub the Paw to reroll both dice.`);
        return;
      } else {
        resolveMoveRoll(s, d);
      }
      settle(s);
    },

    keepRoll(s, a) {
      needPhase(s, 'rolled');
      needActor(s, a, s.current);
      const d = s.rolled.dice;
      s.rolled = null;
      log(s, `${s.players[s.current].name} keeps the roll.`);
      resolveMoveRoll(s, d);
      settle(s);
    },

    rubPaw(s, a) {
      needPhase(s, 'rolled');
      needActor(s, a, s.current);
      const p = s.players[s.current];
      const id = p.paws.shift();
      returnPass(s, id);
      const d = validDice(a.dice) || [die(s), die(s)];
      s.dice = d; s.rolled = null;
      log(s, `${p.name} rubs the paw and rerolls: ${d[0]} + ${d[1]} = ${d[0] + d[1]}${d[0] === d[1] ? ' (doubles)' : ''}.`, 'roll');
      resolveMoveRoll(s, d);
      settle(s);
    },

    challengePlay(s, a) {
      needPhase(s, 'challenge');
      const c = s.challenge;
      if (c.stage !== 'offer') fail('The challenge has already started.');
      needActor(s, a, c.pid);
      c.stage = 'play';
      log(s, `${s.players[c.pid].name} accepts the challenge.`);
    },

    challengeSkip(s, a) {
      needPhase(s, 'challenge');
      const c = s.challenge;
      if (c.stage !== 'offer') fail('You can only skip before the challenge starts.');
      needActor(s, a, c.pid);
      c.outcome = 'skip';
      log(s, `${s.players[c.pid].name} skips ${D.CARD_BY_ID[c.cardId].title}.`);
      charge(s, c.pid, [{ to: null, amount: D.CHALLENGE.skip * boost(s, c.pid) }], 'skipping a Cougar Challenge' + boostNote(s, c.pid));
      closeChallenge(s);
      settle(s);
    },

    challengeMove(s, a) {
      needPhase(s, 'challenge');
      const c = s.challenge;
      if (c.stage !== 'play') fail('The challenge isn’t in progress.');
      const t = challengeTurn(s);
      needActor(s, a, challengeActor(s));
      try {
        c.progress = Ch.apply(c.game, c.puzzle, c.progress, a.move, t.role);
      } catch (e) {
        fail(e.message);
      }
      if (Ch.done(c.game, c.puzzle, c.progress)) finishChallenge(s);
    },

    challengeClose(s, a) {
      needPhase(s, 'challenge');
      const c = s.challenge;
      if (c.stage !== 'result') fail('Finish the challenge first.');
      needActor(s, a, c.pid);
      closeChallenge(s);
      settle(s);
    },

    buy(s, a) {
      needPhase(s, 'awaitBuy');
      needActor(s, a, s.current);
      const i = s.pending.space, sp = space(i), p = s.players[s.current];
      if (p.cash < sp.price) fail(`${p.name} needs ${money(sp.price)} but has ${money(p.cash)}.`);
      p.cash -= sp.price;
      s.props[i].owner = p.id;
      s.pending = null;
      tx(s, `${p.name} bought ${sp.short} for ${money(sp.price)}.`);
      settle(s);
    },

    decline(s, a) {
      needPhase(s, 'awaitBuy');
      needActor(s, a, s.current);
      const i = s.pending.space;
      s.pending = null;
      if (!rules(s).auctions) {
        log(s, `${s.players[s.current].name} passed on ${space(i).short}. It stays with the bank (auctions are off).`);
        settle(s);
        return;
      }
      const order = [];
      for (let k = 0; k < s.players.length; k++) {
        const p = s.players[(s.current + k) % s.players.length];
        if (!p.bankrupt) order.push(p.id);
      }
      s.auction = { space: i, high: 0, bidder: null, active: order, turn: 0 };
      log(s, `${s.players[s.current].name} declined ${space(i).short}. Auction opens — minimum bid ${money(R.minBid)}.`, 'auction');
      s.phase = 'auction';
    },

    bid(s, a) {
      needPhase(s, 'auction');
      const au = s.auction, pid = au.active[au.turn];
      needActor(s, a, pid);
      const amt = a.amount, p = s.players[pid];
      if (!Number.isInteger(amt)) fail('Bids must be whole dollars.');
      const min = Math.max(R.minBid, au.high + 1);
      if (amt < min) fail(`The bid must be at least ${money(min)}.`);
      if (amt > p.cash) fail(`${p.name} only has ${money(p.cash)}.`);
      au.high = amt; au.bidder = pid;
      log(s, `${p.name} bids ${money(amt)}.`, 'auction');
      au.turn = (au.turn + 1) % au.active.length;
      endAuctionIfDone(s);
    },

    pass(s, a) {
      needPhase(s, 'auction');
      const au = s.auction, pid = au.active[au.turn];
      needActor(s, a, pid);
      au.active.splice(au.turn, 1);
      if (au.turn >= au.active.length) au.turn = 0;
      log(s, `${s.players[pid].name} drops out of the auction.`, 'auction');
      endAuctionIfDone(s);
    },

    endTurn(s, a) {
      needPhase(s, 'postRoll');
      needActor(s, a, s.current);
      nextTurn(s);
    },

    payFine(s, a) {
      needPhase(s, 'preRoll');
      needActor(s, a, s.current);
      const p = s.players[s.current];
      if (!p.inHold) fail('You are not in Academic Hold.');
      if (p.cash < R.holdFine) fail(`You need ${money(R.holdFine)}.`);
      p.cash -= R.holdFine;
      p.inHold = false; p.holdTurns = 0;
      tx(s, `${p.name} paid the ${money(R.holdFine)} fine and leaves Academic Hold. Roll to move.`);
    },

    usePass(s, a) {
      needPhase(s, 'preRoll');
      needActor(s, a, s.current);
      const p = s.players[s.current];
      if (!p.inHold) fail('You are not in Academic Hold.');
      if (!p.passes.length) fail('You have no Hold Pass.');
      const id = p.passes.shift();
      returnPass(s, id);
      p.inHold = false; p.holdTurns = 0;
      log(s, `${p.name} used a Hold Pass and leaves Academic Hold. Roll to move.`);
    },

    build(s, a) {
      const pid = manager(s);
      if (pid == null) fail('You cannot build right now.');
      const why = whyNotBuild(s, pid, a.space); if (why) fail(why);
      const p = s.players[pid], pr = s.props[a.space];
      const before = E_rent(s, a.space);
      p.cash -= buildCost(a.space);
      if (pr.level === R.maxExpansions) s.bankLandmarks -= 1; else s.bankExpansions -= 1;
      pr.level += 1;
      s.lastBuild = { space: a.space, level: pr.level, from: before, to: E_rent(s, a.space), seq: s.seq };
      tx(s, pr.level > R.maxExpansions
        ? `${p.name} built a Landmark Upgrade on ${space(a.space).short} for ${money(buildCost(a.space))}. Rent ${money(before)} → ${money(s.lastBuild.to)}.`
        : `${p.name} built Expansion ${pr.level} on ${space(a.space).short} for ${money(buildCost(a.space))}. Rent ${money(before)} → ${money(s.lastBuild.to)}.`);
    },

    sell(s, a) {
      const pid = manager(s);
      if (pid == null) fail('You cannot sell right now.');
      const why = whyNotSell(s, pid, a.space); if (why) fail(why);
      const p = s.players[pid], pr = s.props[a.space], v = Math.floor(buildCost(a.space) / 2);
      const landmark = pr.level > R.maxExpansions;
      p.cash += v; pr.level -= 1;
      if (landmark) s.bankLandmarks += 1; else s.bankExpansions += 1;
      tx(s, `${p.name} sold ${landmark ? 'the Landmark Upgrade' : 'an Expansion'} on ${space(a.space).short} for ${money(v)}.`);
    },

    mortgage(s, a) {
      const pid = manager(s);
      if (pid == null) fail('You cannot mortgage right now.');
      const why = whyNotMortgage(s, pid, a.space); if (why) fail(why);
      const p = s.players[pid], v = mortgageValue(a.space);
      s.props[a.space].mortgaged = true; p.cash += v;
      tx(s, `${p.name} mortgaged ${space(a.space).short} for ${money(v)}.`);
    },

    unmortgage(s, a) {
      const pid = manager(s);
      if (pid == null) fail('You cannot unmortgage right now.');
      const why = whyNotUnmortgage(s, pid, a.space); if (why) fail(why);
      const p = s.players[pid], v = unmortgageCost(a.space);
      s.props[a.space].mortgaged = false; p.cash -= v;
      tx(s, `${p.name} paid ${money(v)} to lift the mortgage on ${space(a.space).short}.`);
    },

    payDebt(s) {
      needPhase(s, 'debt');
      const d = s.debts[0], p = s.players[d.debtor];
      if (p.cash < d.total) fail(`${p.name} needs ${money(d.total)} but has ${money(p.cash)}. Sell or mortgage first.`);
      const payees = d.payees.map((x) => ({ to: x.to != null && s.players[x.to].bankrupt ? null : x.to, amount: x.amount }));
      s.debts.shift();
      payAll(s, d.debtor, payees, d.reason);
      settle(s);
    },

    bankrupt(s) {
      needPhase(s, 'debt');
      const d = s.debts.shift();
      goBankrupt(s, d.debtor, d);
      settle(s);
    },

    proposeTrade(s, a) {
      needPhase(s, 'preRoll', 'postRoll');
      const t = normTrade(a.trade);
      const why = whyNotTrade(s, t); if (why) fail(why);
      s.trade = Object.assign({ from: s.current }, t);
      s.tradeReturn = s.phase;
      s.tradesThisTurn = (s.tradesThisTurn || 0) + 1;
      s.phase = 'trade';
      log(s, `${s.players[s.current].name} offers a trade to ${s.players[t.to].name}.`, 'trade');
    },

    acceptTrade(s) {
      needPhase(s, 'trade');
      const t = s.trade;
      // Re-validate in case anything changed (e.g. a reloaded save).
      const why = whyNotTrade(s, t);
      if (why) {
        log(s, `Trade cancelled: ${why}`, 'warn');
        s.trade = null; s.phase = s.tradeReturn; s.tradeReturn = null;
        return;
      }
      const A = s.players[t.from], B = s.players[t.to];
      for (const i of t.give.props) s.props[i].owner = B.id;
      for (const i of t.get.props) s.props[i].owner = A.id;
      A.cash += t.get.cash - t.give.cash;
      B.cash += t.give.cash - t.get.cash;
      for (const c of t.give.passes) { A.passes.splice(A.passes.indexOf(c), 1); B.passes.push(c); }
      for (const c of t.get.passes) { B.passes.splice(B.passes.indexOf(c), 1); A.passes.push(c); }
      tx(s, `${B.name} accepted ${A.name}'s trade: ${describeSide(s, t.give)} for ${describeSide(s, t.get)}.`);
      s.trade = null; s.phase = s.tradeReturn; s.tradeReturn = null;
    },

    rejectTrade(s) {
      needPhase(s, 'trade');
      log(s, `${s.players[s.trade.to].name} declined the trade.`, 'trade');
      s.trade = null; s.phase = s.tradeReturn; s.tradeReturn = null;
    },

    endGameNow(s) {
      endGame(s, 'ended');
    },
  };

  function endAuctionIfDone(s) {
    const au = s.auction;
    const sp = space(au.space);
    if (au.active.length === 0) {
      log(s, `No bids for ${sp.short}. It stays with the bank.`, 'auction');
      s.auction = null;
      settle(s);
    } else if (au.active.length === 1 && au.bidder === au.active[0]) {
      const p = s.players[au.bidder];
      p.cash -= au.high;
      s.props[au.space].owner = p.id;
      tx(s, `${p.name} won the auction for ${sp.short} at ${money(au.high)}.`);
      s.auction = null;
      settle(s);
    }
  }

  function normSide(x) {
    x = x || {};
    return {
      props: Array.isArray(x.props) ? [...new Set(x.props.map(Number))] : [],
      cash: Number(x.cash) || 0,
      passes: Array.isArray(x.passes) ? [...new Set(x.passes)] : [],
    };
  }
  function normTrade(t) {
    t = t || {};
    return { to: t.to == null ? null : Number(t.to), give: normSide(t.give), get: normSide(t.get) };
  }
  function describeSide(s, side) {
    const parts = side.props.map((i) => space(i).short);
    if (side.cash) parts.push(money(side.cash));
    if (side.passes.length) parts.push(`${side.passes.length} Hold Pass${side.passes.length > 1 ? 'es' : ''}`);
    return parts.length ? parts.join(', ') : 'nothing';
  }

  /* ---------- public ---------- */
  function newGame(cfg) {
    const n = cfg.players.length;
    if (n < 2 || n > 6) fail('Choose 2 to 6 players.');
    const seed = (cfg.seed != null ? cfg.seed : Math.floor(Math.random() * 4294967296)) >>> 0;
    const quick = cfg.mode === 'quick';
    const s = {
      v: SAVE_VERSION,
      mode: quick ? 'quick' : 'classic',
      roundLimit: quick ? (cfg.rounds || 12) : null,
      round: 1, seed,
      players: cfg.players.map((p, i) => ({
        id: i, name: String(p.name || `Player ${i + 1}`).slice(0, 18), isBot: !!p.isBot,
        look: normLook(p.look, i),
        style: i % D.PLAYER_STYLES.length,
        cash: normRules(cfg.rules).startCash, pos: 0, inHold: false, holdTurns: 0, passes: [],
        paws: [], bankrupt: false, bankruptSeq: null, turns: 0,
      })),
      current: 0, phase: 'preRoll', dice: null, cardDice: null, doubles: 0, extraRoll: false, mult: 1,
      props: {}, bankExpansions: R.expansionSupply, bankLandmarks: R.landmarkSupply, decks: {},
      pending: null, auction: null, debts: [], cont: null, forceEnd: false,
      trade: null, tradeReturn: null, tradesThisTurn: 0,
      challenge: null, discard: { C: [] }, rolled: null, casaTurn: 0, turnId: 0,
      log: [], logN: 0, lastTx: null, lastCard: null, landed: null, anim: [], seq: 0,
      results: null, winners: null, endReason: null,
      rules: normRules(cfg.rules), pot: 0,
    };
    for (const sp of D.SPACES) if (isOwnable(sp)) s.props[sp.i] = { owner: null, level: 0, mortgaged: false };
    for (const k of Object.keys(D.DECKS)) s.decks[k] = shuffled(s, D.DECKS[k].cards.map((c) => c.id));
    log(s, `${quick ? `Quick Semester — ${s.roundLimit} rounds` : 'Classic game'} with ${n} players. ${s.players[0].name} goes first.`, 'turn');
    return s;
  }

  function dispatch(state, action) {
    if (!action || !handlers[action.type]) fail('Unknown action.');
    if (state.phase === 'gameOver') fail('The game is over.');
    const s = JSON.parse(JSON.stringify(state));
    s.anim = [];
    handlers[action.type](s, action);
    s.seq += 1;
    return s;
  }

  /** Bring an older save up to the current format (adds Challenge deck, Rub the Paw slots). */
  function migrate(s) {
    if (!s || !Array.isArray(s.players)) return s;
    if (s.v === 1) {
      for (const p of s.players) p.paws = p.paws || [];
      s.challenge = null; s.rolled = null; s.casaTurn = 0; s.turnId = 0;
      s.discard = { C: [] };
      s.decks.C = shuffled(s, D.DECKS.C.cards.map((c) => c.id));
      s.v = 2;
    }
    if (s.v === 2) {
      s.bankLandmarks = R.landmarkSupply;
      s.players.forEach((p, i) => { p.look = normLook(p.look, i); });
      s.v = 3;
    }
    return s;
  }
  /** Keep only known appearance options; fall back to the seat's default look. */
  function normLook(look, seat) {
    const d = D.defaultLook(seat), L = D.LOOKS;
    look = look || {};
    const pickK = (v, list, def) => (list.some((o) => o.k === v) ? v : def);
    const pickI = (v, list, def) => (Number.isInteger(v) && v >= 0 && v < list.length ? v : def);
    return {
      body: pickK(look.body, L.body, d.body), skin: pickI(look.skin, L.skin, d.skin), fur: pickI(look.fur, L.fur, d.fur),
      hair: pickK(look.hair, L.hair, d.hair), hairColor: pickI(look.hairColor, L.hairColor, d.hairColor),
      outfit: pickK(look.outfit, L.outfit, d.outfit), pants: pickI(look.pants, L.pants, d.pants), shoes: pickK(look.shoes, L.shoes, d.shoes),
      acc: { backpack: look.acc ? !!look.acc.backpack : d.acc.backpack, glasses: look.acc ? !!look.acc.glasses : d.acc.glasses, cap: look.acc ? !!look.acc.cap : d.acc.cap },
      // looks saved before pets existed have no pet
      pet: pickK(look.pet, L.pet, look.body ? 'none' : d.pet),
    };
  }

  function isValidSave(s) {
    return !!(s && s.v === SAVE_VERSION && Array.isArray(s.players) && s.props && s.decks && typeof s.phase === 'string');
  }

  return {
    RuleError, SAVE_VERSION, normRules, newGame, dispatch, isValidSave, migrate, challengeTurn, challengeActor, normLook,
    actingPlayer, manager, rentFor, netWorth, standings, ownsGroup, propsOf, expansionsOwned, countOwned,
    buildCost, mortgageValue, unmortgageCost, tradeLocked,
    whyNotBuild, whyNotSell, whyNotMortgage, whyNotUnmortgage, whyNotTrade,
    isOwnable, money, describeSide, streetRent,
  };
});
