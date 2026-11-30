/* Coog Estates — computer player. decide(state, pid) returns one legal action. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const D = isNode ? require('./data.js') : root.CoogData;
  const E = isNode ? require('./engine.js') : root.CoogEngine;
  const Ch = isNode ? require('./challenges.js') : root.CoogChallenges;
  const api = factory(D, E, Ch);
  if (isNode) module.exports = api; else root.CoogBot = api;
})(typeof self !== 'undefined' ? self : this, function (D, E, Ch) {
  'use strict';
  const R = D.RULES;

  // Computer difficulty (a house rule): easy keeps more cash and never haggles; hard buys and bids boldly.
  const level = (s) => (s.rules && s.rules.botLevel) || 'normal';
  const TUNE = {
    easy: { reserve: 1.4, buyLeft: 260, bid: 0.7, trades: true, multAt: Infinity },
    normal: { reserve: 1, buyLeft: 120, bid: 0.85, trades: true, multAt: 2500 },
    hard: { reserve: 0.75, buyLeft: 40, bid: 1, trades: true, multAt: 1800 },
  };
  const tune = (s) => TUNE[level(s)] || TUNE.normal;
  function wouldComplete(s, pid, i) {
    const sp = D.SPACES[i];
    if (sp.type !== 'prop') return false;
    return D.GROUPS[sp.group].members.every((m) => m === i || s.props[m].owner === pid);
  }
  function blocksOpponent(s, pid, i) {
    const sp = D.SPACES[i];
    if (sp.type !== 'prop') return false;
    return s.players.some((o) => o.id !== pid && !o.bankrupt && wouldComplete(s, o.id, i));
  }
  function inFullGroup(s, pid, i) {
    const g = D.SPACES[i].group;
    return !!g && E.ownsGroup(s, pid, g);
  }
  function unownedCount(s) {
    return Object.values(s.props).filter((p) => p.owner == null).length;
  }
  function valueFor(s, pid, i) {
    const sp = D.SPACES[i];
    let v = sp.price;
    if (wouldComplete(s, pid, i)) v *= 1.6;
    else if (blocksOpponent(s, pid, i)) v *= 1.25;
    if (s.props[i].mortgaged) v -= E.mortgageValue(i);
    return v;
  }

  /** Cash to keep on hand: more when opponents can charge big rents (so building doesn't leave us broke). */
  function reserveFor(s, pid) {
    let worst = 0;
    for (const [i, pr] of Object.entries(s.props)) {
      if (pr.owner == null || pr.owner === pid || pr.mortgaged || D.SPACES[i].type !== 'prop') continue;
      worst = Math.max(worst, E.rentFor(s, Number(i), 7));
    }
    return Math.round(Math.max(250, Math.min(800, Math.round(worst * 0.35))) * tune(s).reserve);
  }
  function manage(s, pid) {
    const p = s.players[pid];
    const mine = E.propsOf(s, pid);
    const reserve = reserveFor(s, pid);
    // Lift mortgages on complete groups first, then expand, then lift other mortgages.
    for (const i of mine) {
      const sp = D.SPACES[i];
      if (s.props[i].mortgaged && sp.type === 'prop' && E.ownsGroup(s, pid, sp.group)
          && !E.whyNotUnmortgage(s, pid, i) && p.cash - E.unmortgageCost(i) >= 300) return { type: 'unmortgage', space: i };
    }
    // Rent added by the next Expansion on deed i (or lost by selling one).
    // whole-set rent counts as level 0 when comparing (base × 2)
    const at = (i, L) => (L > 0 ? E.streetRent(i, L) : D.SPACES[i].base * 2);
    const gain = (i) => at(i, s.props[i].level + 1) - at(i, s.props[i].level);
    const loss = (i) => at(i, s.props[i].level) - at(i, s.props[i].level - 1);
    const buildable = mine.filter((i) => !E.whyNotBuild(s, pid, i)).sort((a, b) => gain(b) - gain(a));
    if (buildable.length && p.cash - E.buildCost(buildable[0]) >= reserve) return { type: 'build', space: buildable[0] };
    if (s.bankExpansions === 0) {
      // Supply is exhausted: move a low-value piece to a high-value deed (rent strictly rises, so no loops).
      const s1 = Object.assign({}, s, { bankExpansions: 1 });
      const target = mine.filter((i) => !E.whyNotBuild(s1, pid, i)).sort((a, b) => gain(b) - gain(a))[0];
      if (target != null && p.cash - E.buildCost(target) >= reserve) {
        const donor = mine.filter((i) => !E.whyNotSell(s, pid, i) && D.SPACES[i].group !== D.SPACES[target].group)
          .sort((a, b) => loss(a) - loss(b))[0];
        if (donor != null && loss(donor) < gain(target) * 0.7) return { type: 'sell', space: donor };
      }
    }
    for (const i of mine) {
      if (s.props[i].mortgaged && !E.whyNotUnmortgage(s, pid, i) && p.cash - E.unmortgageCost(i) >= 700) return { type: 'unmortgage', space: i };
    }
    return null;
  }

  function raiseFunds(s, pid) {
    const mine = E.propsOf(s, pid);
    const sellable = mine.filter((i) => !E.whyNotSell(s, pid, i))
      .sort((a, b) => E.buildCost(a) - E.buildCost(b));
    if (sellable.length) return { type: 'sell', space: sellable[0] };
    const mortgageable = mine.filter((i) => !E.whyNotMortgage(s, pid, i)).sort((a, b) => {
      const ca = inFullGroup(s, pid, a) ? 1 : 0;
      const cb = inFullGroup(s, pid, b) ? 1 : 0;
      return ca - cb || D.SPACES[a].price - D.SPACES[b].price;
    });
    if (mortgageable.length) return { type: 'mortgage', space: mortgageable[0] };
    return null;
  }

  function sideValue(s, pid, side, receiving) {
    let v = side.cash + side.passes.length * 40;
    for (const i of side.props) v += receiving ? valueFor(s, pid, i) : D.SPACES[i].price * (inFullGroup(s, pid, i) ? 2 : 1);
    return v;
  }

  /** At most one offer per turn: complete a group missing one deed, or consolidate a split group. */
  function offer(s, pid) {
    if (s.tradesThisTurn || !tune(s).trades) return null;
    const p = s.players[pid];
    const groups = Object.keys(D.GROUPS).map((g) => {
      const mem = D.GROUPS[g].members;
      return { g, mem, mine: mem.filter((i) => s.props[i].owner === pid).length };
    }).filter((x) => x.mine > 0 && x.mine < x.mem.length).sort((a, b) => (b.mine / b.mem.length) - (a.mine / a.mem.length));
    for (const { g, mem, mine } of groups) {
      const missing = mem.filter((i) => s.props[i].owner !== pid);
      if (missing.some((i) => s.props[i].owner == null)) continue; // still for sale at the bank
      if (missing.length === 1) {
        const want = missing[0], other = s.props[want].owner;
        if (s.players[other].bankrupt || E.tradeLocked(s, want)) continue;
        const swap = E.propsOf(s, pid).find((i) => !E.tradeLocked(s, i) && !inFullGroup(s, pid, i)
          && D.SPACES[i].group !== g && wouldComplete(s, other, i));
        if (swap != null) {
          const diff = Math.max(0, Math.ceil((D.SPACES[want].price - D.SPACES[swap].price) / 10) * 10);
          if (p.cash - diff >= 150) return { type: 'proposeTrade', trade: { to: other, give: { props: [swap], cash: diff }, get: { props: [want] } } };
        }
        const cash = Math.ceil((D.SPACES[want].price * 1.8 + 60) / 10) * 10;
        if (p.cash - cash >= 150) return { type: 'proposeTrade', trade: { to: other, give: { cash }, get: { props: [want] } } };
        continue;
      }
      // Split group: buy a deed from a player who holds fewer of this group than we do.
      for (const want of missing) {
        const other = s.props[want].owner;
        const theirs = mem.filter((i) => s.props[i].owner === other).length;
        if (theirs > mine || E.tradeLocked(s, want)) continue;
        const cash = Math.ceil((D.SPACES[want].price * 1.4 + 30) / 10) * 10;
        if (p.cash - cash >= 300) return { type: 'proposeTrade', trade: { to: other, give: { cash }, get: { props: [want] } } };
      }
    }
    return null;
  }

  /** Would moving by this roll be painful enough to spend Rub the Paw? */
  function badRoll(s, pid, d) {
    const dbl = d[0] === d[1];
    if (dbl && s.doubles >= 2) return true;
    const to = (s.players[pid].pos + d[0] + d[1]) % 40;
    const sp = D.SPACES[to], pr = s.props[to];
    if (sp.type === 'gotohold') return true;
    if (pr && pr.owner != null && pr.owner !== pid && !pr.mortgaged && E.rentFor(s, to, d[0] + d[1]) >= 150) return true;
    return false;
  }

  function decide(s, pid) {
    const p = s.players[pid];
    switch (s.phase) {
      case 'rolled':
        return { type: badRoll(s, pid, s.rolled.dice) ? 'rubPaw' : 'keepRoll' };
      case 'challenge': {
        const c = s.challenge;
        if (c.stage === 'offer') return { type: p.cash < D.CHALLENGE.lose && p.cash >= D.CHALLENGE.skip ? 'challengeSkip' : 'challengePlay' };
        if (c.stage === 'result') return { type: 'challengeClose' };
        const t = E.challengeTurn(s);
        return { type: 'challengeMove', move: Ch.botMove(c.game, c.puzzle, c.progress, t ? t.role : 'challenger', c.seed + pid) };
      }
      case 'auction': {
        const au = s.auction;
        const value = valueFor(s, pid, au.space) * (wouldComplete(s, pid, au.space) ? 1 : tune(s).bid);
        const step = au.high < value * 0.6 ? 20 : 10;
        const next = Math.max(R.minBid, au.high + step);
        if (next <= value && p.cash - next >= 60) return { type: 'bid', amount: next };
        return { type: 'pass' };
      }
      case 'debt': {
        const d = s.debts[0];
        if (p.cash >= d.total) return { type: 'payDebt' };
        return raiseFunds(s, pid) || { type: 'bankrupt' };
      }
      case 'awaitBuy': {
        const i = s.pending.space, price = D.SPACES[i].price;
        if (p.cash >= price && (wouldComplete(s, pid, i) || p.cash - price >= tune(s).buyLeft)) return { type: 'buy' };
        return { type: 'decline' };
      }
      case 'trade': {
        const t = s.trade;
        const get = sideValue(s, pid, t.give, true);   // what the bot receives
        const lose = sideValue(s, pid, t.get, false);  // what the bot gives up
        const getsGroup = t.give.props.some((i) => wouldComplete(s, pid, i));
        const handsGroup = t.get.props.some((i) => wouldComplete(s, t.from, i));
        let need = lose * 1.2 + 25;
        if (handsGroup) need = getsGroup ? lose * 0.9 : lose * 1.8 + 40;
        const ok = get >= need && p.cash - t.get.cash >= 50;
        return { type: ok ? 'acceptTrade' : 'rejectTrade' };
      }
      case 'preRoll': {
        const m = manage(s, pid) || offer(s, pid);
        if (m) return m;
        if (p.inHold) {
          const early = unownedCount(s) > 8;
          if (early && p.passes.length) return { type: 'usePass' };
          if (early && p.cash >= 300) return { type: 'payFine' };
        }
        const useMult = (!s.rules || s.rules.multiplier !== false) && !p.inHold && p.cash >= tune(s).multAt;
        return { type: 'roll', mult: useMult ? 2 : 1 };
      }
      case 'postRoll': {
        return manage(s, pid) || { type: 'endTurn' };
      }
      default:
        return null;
    }
  }

  /** Last-resort action if a decision was rejected, so a computer seat never stalls the table. */
  function fallback(s) {
    switch (s.phase) {
      case 'auction': return { type: 'pass' };
      case 'debt': return s.players[s.debts[0].debtor].cash >= s.debts[0].total ? { type: 'payDebt' } : { type: 'bankrupt' };
      case 'awaitBuy': return { type: 'decline' };
      case 'trade': return { type: 'rejectTrade' };
      case 'preRoll': return { type: 'roll', mult: s.players[pid].cash >= 2500 && !s.players[pid].inHold ? 2 : 1 };
      case 'postRoll': return { type: 'endTurn' };
      case 'rolled': return { type: 'keepRoll' };
      case 'challenge': {
        const c = s.challenge;
        if (c.stage === 'offer') return { type: 'challengeSkip' };
        if (c.stage === 'result') return { type: 'challengeClose' };
        const t = E.challengeTurn(s);
        return { type: 'challengeMove', move: Ch.botMove(c.game, c.puzzle, c.progress, t ? t.role : 'challenger', c.seed + 7) };
      }
      default: return null;
    }
  }

  return { decide, fallback };
});
