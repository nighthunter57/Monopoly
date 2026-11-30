/* Run with: node tests/engine.test.js */
'use strict';
const assert = require('assert');
const D = require('../js/data.js');
const E = require('../js/engine.js');
const B = require('../js/bot.js');
const Ch = require('../js/challenges.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n    ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n    ')); }
}
const go = (s, a) => E.dispatch(s, a);
const reload = (s) => JSON.parse(JSON.stringify(s));
function game(n = 2, extra = {}) {
  return E.newGame(Object.assign({ seed: 42, players: Array.from({ length: n }, (_, i) => ({ name: 'P' + (i + 1) })) }, extra));
}
function topCard(s, deck, id) { s.decks[deck] = [id, ...s.decks[deck].filter((c) => c !== id)]; }
function owner(s, i, pid, extra) { Object.assign(s.props[i], { owner: pid }, extra || {}); }

function checkInvariants(s) {
  const levels = Object.values(s.props).reduce((n, p) => n + Math.min(p.level, 4), 0);
  assert.strictEqual(s.bankExpansions + levels, D.RULES.expansionSupply, 'expansion supply conserved');
  const marks = Object.values(s.props).filter((p) => p.level === 5).length;
  assert.strictEqual(s.bankLandmarks + marks, D.RULES.landmarkSupply, 'landmark supply conserved');
  assert(s.bankExpansions >= 0, 'bank expansions non-negative');
  for (const p of s.players) {
    assert(p.cash >= 0, `${p.name} cash negative: ${p.cash}`);
    if (p.bankrupt) assert.strictEqual(E.propsOf(s, p.id).length, 0, 'bankrupt player owns nothing');
  }
  for (const k of ['A', 'B']) {
    const held = s.players.flatMap((p) => p.passes.concat(p.paws)).filter((c) => c.startsWith(k));
    assert.strictEqual(s.decks[k].length + held.length, D.DECKS[k].cards.length, `deck ${k} card count`);
  }
  const live = s.challenge && s.challenge.deck === 'C' ? 1 : 0;
  assert.strictEqual(s.decks.C.length + s.discard.C.length + live, D.DECKS.C.cards.length, 'challenge deck count');
  if (s.challenge) assert.strictEqual(s.phase === 'challenge' || s.phase === 'gameOver', true, 'challenge phase while a challenge is open');
  for (const [g, grp] of Object.entries(D.GROUPS)) {
    const lv = grp.members.map((m) => s.props[m].level);
    assert(Math.max(...lv) - Math.min(...lv) <= 1, `even building in ${g}`);
    if (Math.max(...lv) > 0) {
      assert(grp.members.every((m) => s.props[m].owner === s.props[grp.members[0]].owner), `built group ${g} has one owner`);
      assert(grp.members.every((m) => !s.props[m].mortgaged), `built group ${g} has no mortgages`);
    }
  }
}

function playOut(s, maxSteps = 40000) {
  let steps = 0;
  while (s.phase !== 'gameOver' && steps < maxSteps) {
    const pid = E.actingPlayer(s);
    let a = B.decide(s, pid);
    try { s = go(s, a); }
    catch (e) { a = B.fallback(s); s = go(s, a); }
    checkInvariants(s);
    if (steps % 97 === 0) s = reload(s); // simulate save/resume mid-game
    steps++;
  }
  return { s, steps };
}

console.log('\nScenarios');

test('declining a purchase opens an auction; zero bids leaves it with the bank', () => {
  let s = game(3);
  s = go(s, { type: 'roll', dice: [1, 2] }); // lands on 3 (Moody Towers)
  assert.strictEqual(s.phase, 'awaitBuy');
  s = go(s, { type: 'decline' });
  assert.strictEqual(s.phase, 'auction');
  assert.deepStrictEqual(s.auction.active, [0, 1, 2]);
  s = go(s, { type: 'pass' }); s = go(s, { type: 'pass' }); s = go(s, { type: 'pass' });
  assert.strictEqual(s.auction, null);
  assert.strictEqual(s.props[3].owner, null);
  assert.strictEqual(s.phase, 'postRoll');
  assert(s.players.every((p) => p.cash === 1500));
});

test('auction with bids sells to the last bidder standing', () => {
  let s = game(3);
  s = go(s, { type: 'roll', dice: [1, 2] });
  s = go(s, { type: 'decline' });
  s = go(s, { type: 'bid', amount: 10 });   // P1
  s = go(s, { type: 'bid', amount: 40 });   // P2
  assert.throws(() => go(s, { type: 'bid', amount: 40 }), /at least \$41/);
  s = go(s, { type: 'pass' });              // P3 out
  s = go(s, { type: 'pass' });              // P1 out -> P2 wins
  assert.strictEqual(s.props[3].owner, 1);
  assert.strictEqual(s.players[1].cash, 1460);
  assert.strictEqual(s.phase, 'postRoll');
});

test('reloading during an auction resumes the same bidding state', () => {
  let s = game(3);
  s = go(s, { type: 'roll', dice: [1, 2] });
  s = go(s, { type: 'decline' });
  s = go(s, { type: 'bid', amount: 30 });
  const r = reload(s);
  assert.strictEqual(r.phase, 'auction');
  assert.strictEqual(E.actingPlayer(r), 1);
  let t = go(r, { type: 'pass' });
  t = go(t, { type: 'pass' });
  assert.strictEqual(t.props[3].owner, 0);
  assert.strictEqual(t.players[0].cash, 1470);
  // and the dice/deck RNG continues identically after reload
  const a = go(go(s, { type: 'pass' }), { type: 'pass' });
  assert.deepStrictEqual(go(a, { type: 'endTurn' }).seed, go(t, { type: 'endTurn' }).seed);
});

test('doubles give another roll; three doubles in a row go to Academic Hold without moving', () => {
  let s = game(2);
  s = go(s, { type: 'roll', dice: [3, 3] }); // 6 Tuition Due -> pays 150
  assert.strictEqual(s.phase, 'preRoll'); assert.strictEqual(s.current, 0);
  s = go(s, { type: 'roll', dice: [2, 2] }); // 10 visiting
  assert.strictEqual(s.phase, 'preRoll');
  const before = s.players[0].pos;
  s = go(s, { type: 'roll', dice: [4, 4] });
  assert.strictEqual(before, 10);
  assert.strictEqual(s.players[0].pos, 10);
  assert.strictEqual(s.players[0].inHold, true);
  assert.strictEqual(s.phase, 'postRoll');
  assert.throws(() => go(s, { type: 'roll' }));
});

test('leaving Academic Hold: doubles move you but give no extra roll', () => {
  let s = game(2);
  Object.assign(s.players[0], { pos: 10, inHold: true });
  s = go(s, { type: 'roll', dice: [5, 5] }); // to 20 park
  assert.strictEqual(s.players[0].inHold, false);
  assert.strictEqual(s.players[0].pos, 20);
  assert.strictEqual(s.phase, 'postRoll');
});

test('leaving Academic Hold: fine, Hold Pass, and the forced fine on the third failed try', () => {
  let s = game(2);
  Object.assign(s.players[0], { pos: 10, inHold: true });
  s = go(s, { type: 'payFine' });
  assert.strictEqual(s.players[0].cash, 1450); assert.strictEqual(s.players[0].inHold, false);
  assert.strictEqual(s.phase, 'preRoll');

  s = game(2);
  s.decks.B = s.decks.B.filter((c) => c !== 'B6');
  Object.assign(s.players[0], { pos: 10, inHold: true, passes: ['B6'] });
  s = go(s, { type: 'usePass' });
  assert.strictEqual(s.players[0].inHold, false);
  assert.deepStrictEqual(s.players[0].passes, []);
  assert.strictEqual(s.decks.B[s.decks.B.length - 1], 'B6');
  checkInvariants(s);

  s = game(2);
  Object.assign(s.players[0], { pos: 10, inHold: true });
  s = go(s, { type: 'roll', dice: [1, 2] }); assert.strictEqual(s.players[0].pos, 10); s = go(s, { type: 'endTurn' });
  s = go(s, { type: 'roll', dice: [2, 4] }); s = go(s, { type: 'endTurn' }); // P2 -> Tuition Due
  s = go(s, { type: 'roll', dice: [1, 2] }); assert.strictEqual(s.players[0].pos, 10); s = go(s, { type: 'endTurn' });
  s = go(s, { type: 'roll', dice: [1, 3] }); s = go(s, { type: 'endTurn' }); // P2 -> visiting
  s = go(s, { type: 'roll', dice: [4, 6] }); // third try: pay 50, move 10 -> 20
  assert.strictEqual(s.players[0].inHold, false);
  assert.strictEqual(s.players[0].pos, 20);
  assert.strictEqual(s.players[0].cash, 1450);
});

test('third failed Hold attempt with no cash: debt first, then the move happens after paying', () => {
  let s = game(2);
  Object.assign(s.players[0], { pos: 10, inHold: true, holdTurns: 2, cash: 20 });
  owner(s, 11, 0);
  s = go(s, { type: 'roll', dice: [4, 6] });
  assert.strictEqual(s.phase, 'debt');
  assert.strictEqual(s.players[0].pos, 10);
  assert.throws(() => go(s, { type: 'payDebt' }), /Sell or mortgage/);
  s = go(s, { type: 'mortgage', space: 11 }); // +70
  s = go(s, { type: 'payDebt' });
  assert.strictEqual(s.players[0].pos, 20);
  assert.strictEqual(s.players[0].cash, 40);
  assert.strictEqual(s.phase, 'postRoll');
});

test('crossing GO on a card collects the salary', () => {
  let s = game(2);
  s.players[0].pos = 21;
  topCard(s, 'A', 'A4'); // Advance to PGH (11) -> passes GO
  s = go(s, { type: 'roll', dice: [1, 3] }); // 21 -> 25 Campus Buzz
  assert.strictEqual(s.players[0].pos, 11);
  assert.strictEqual(s.players[0].cash, 1700);
  assert.strictEqual(s.phase, 'awaitBuy');
});

test('advance to GO card pays exactly once', () => {
  let s = game(2);
  topCard(s, 'A', 'A1');
  s.players[0].pos = 13;
  s = go(s, { type: 'roll', dice: [1, 1] }); // 15 Campus Buzz -> GO
  assert.strictEqual(s.players[0].pos, 0);
  assert.strictEqual(s.players[0].cash, 1700);
});

test('moving backward onto a card space draws from that deck; backward over GO pays nothing', () => {
  let s = game(2);
  s.players[0].pos = 21;
  topCard(s, 'A', 'A8'); topCard(s, 'B', 'B2'); // back 3 -> 22 Coog Fund -> collect 40
  s = go(s, { type: 'roll', dice: [1, 3] });
  assert.strictEqual(s.players[0].pos, 22);
  assert.strictEqual(s.players[0].cash, 1540);
  assert.strictEqual(s.lastCard.id, 'B2');

  s = game(2);
  topCard(s, 'A', 'A8');
  s.players[0].pos = 13;
  s = go(s, { type: 'roll', dice: [1, 1] }); // 15 -> back 3 -> 12 AH, no GO salary
  assert.strictEqual(s.players[0].pos, 12);
  assert.strictEqual(s.players[0].cash, 1500);
  assert.strictEqual(s.phase, 'awaitBuy');
});

test('no rent is charged on a mortgaged deed', () => {
  let s = game(2);
  owner(s, 3, 1, { mortgaged: true });
  s = go(s, { type: 'roll', dice: [1, 2] });
  assert.strictEqual(s.players[0].cash, 1500);
  assert.strictEqual(s.phase, 'postRoll');
  owner(s, 1, 1);
  assert.strictEqual(E.rentFor(s, 3, 0), 0);
  assert.strictEqual(E.rentFor(s, 1, 0), 6); // full group (even with a mortgaged member) doubles base rent
});

test('rent doubles for a full group and scales with Expansions; transit/utility rent', () => {
  const s = game(2);
  owner(s, 1, 1); owner(s, 3, 1);
  assert.strictEqual(E.rentFor(s, 1, 0), 6);
  s.props[1].level = 2; s.props[3].level = 2;
  assert.strictEqual(E.rentFor(s, 1, 0), 3 * D.GROUPS.live.mult[2]); // each set has its own Expansion rent curve
  s.props[11].owner = 1; s.props[12].owner = 1; s.props[14].owner = 1; s.props[11].level = 3;
  assert.strictEqual(E.rentFor(s, 11, 0), E.streetRent(11, 3));
  assert.strictEqual(E.streetRent(29, 1), 120, 'CBB: first Expansion is 5× its $24 base (whole set $48 → $120)');
  s.props[11].owner = null; s.props[12].owner = null; s.props[14].owner = null; s.props[11].level = 0;
  owner(s, 4, 1); owner(s, 17, 1);
  assert.strictEqual(E.rentFor(s, 4, 0), 50);
  owner(s, 13, 1);
  assert.strictEqual(E.rentFor(s, 13, 7), 28);
  owner(s, 32, 1);
  assert.strictEqual(E.rentFor(s, 13, 7), 70);
});

test('running out of Expansion pieces blocks building', () => {
  let s = game(2);
  owner(s, 1, 0); owner(s, 3, 0);
  s.bankExpansions = 1;
  s = go(s, { type: 'build', space: 1 });
  assert.strictEqual(s.bankExpansions, 0);
  assert.throws(() => go(s, { type: 'build', space: 3 }), /out of Expansion pieces/);
  s = go(s, { type: 'sell', space: 1 });
  assert.strictEqual(s.bankExpansions, 1);
  s = go(s, { type: 'build', space: 3 });
  assert.throws(() => go(s, { type: 'build', space: 3 }), /out of Expansion|evenly/);
});

test('build and sell evenly; no mortgaging while a group has Expansions', () => {
  let s = game(2);
  owner(s, 5, 0); owner(s, 7, 0); owner(s, 9, 0);
  s = go(s, { type: 'build', space: 5 });
  assert.throws(() => go(s, { type: 'build', space: 5 }), /evenly/);
  assert.throws(() => go(s, { type: 'mortgage', space: 7 }), /Sell all Expansions/);
  s = go(s, { type: 'build', space: 7 });
  s = go(s, { type: 'build', space: 9 });
  s = go(s, { type: 'build', space: 9 });
  assert.throws(() => go(s, { type: 'sell', space: 5 }), /evenly/);
  checkInvariants(s);
});

test('going bankrupt during a rent payment hands everything to the creditor', () => {
  let s = game(3);
  owner(s, 1, 2); owner(s, 3, 2); s.props[1].level = 4; s.props[3].level = 4; s.bankExpansions -= 8;
  owner(s, 11, 0, { mortgaged: true }); owner(s, 12, 0); s.props[12].level = 0;
  s.players[0].cash = 30;
  s.players[0].passes = ['A10']; s.decks.A = s.decks.A.filter((c) => c !== 'A10');
  s = go(s, { type: 'roll', dice: [1, 2] }); // Moody Towers at 4 Expansions = 5 × 90 = 450
  assert.strictEqual(s.phase, 'debt');
  assert.strictEqual(E.actingPlayer(s), 0);
  s = go(s, { type: 'bankrupt' });
  assert.strictEqual(s.players[0].bankrupt, true);
  assert.strictEqual(s.props[11].owner, 2); assert.strictEqual(s.props[11].mortgaged, true);
  assert.strictEqual(s.props[12].owner, 2);
  assert.deepStrictEqual(s.players[2].passes, ['A10']);
  assert.strictEqual(s.players[2].cash, 1530);
  assert.strictEqual(s.current, 1);
  assert.strictEqual(s.phase, 'preRoll');
  checkInvariants(s);
});

test('bankruptcy to the bank returns deeds unmortgaged and ends a 2-player game', () => {
  let s = game(2);
  owner(s, 1, 0, { mortgaged: true });
  s.players[0].cash = 100;
  s = go(s, { type: 'roll', dice: [2, 4] }); // Tuition 150
  assert.strictEqual(s.phase, 'debt');
  s = go(s, { type: 'bankrupt' });
  assert.strictEqual(s.phase, 'gameOver');
  assert.deepStrictEqual(s.winners, [1]);
  assert.strictEqual(s.props[1].owner, null);
  assert.strictEqual(s.props[1].mortgaged, false);
  assert.strictEqual(s.results[0].pid, 1);
});

test('a non-current player can go into debt from a card and resolve it', () => {
  let s = game(3);
  topCard(s, 'A', 'A1');
  s.players[0].pos = 6;
  topCard(s, 'B', 'B8'); // collect 10 from each
  s.players[2].cash = 5;
  s = go(s, { type: 'roll', dice: [1, 1] }); // 8 Coog Fund
  assert.strictEqual(s.phase, 'debt');
  assert.strictEqual(E.actingPlayer(s), 2);
  s = go(s, { type: 'bankrupt' });
  assert.strictEqual(s.players[2].bankrupt, true);
  assert.strictEqual(s.players[0].cash, 1500 + 10 + 5);
  assert.strictEqual(s.phase, 'preRoll'); // doubles -> roll again
  assert.strictEqual(s.current, 0);
});

test('trades swap deeds, cash and passes; deeds in built groups are locked', () => {
  let s = game(2);
  owner(s, 1, 0); owner(s, 39, 1);
  s.players[1].passes = ['B6']; s.decks.B = s.decks.B.filter((c) => c !== 'B6');
  s = go(s, { type: 'proposeTrade', trade: { to: 1, give: { props: [1], cash: 100 }, get: { props: [39], passes: ['B6'] } } });
  assert.strictEqual(s.phase, 'trade');
  assert.strictEqual(E.actingPlayer(s), 1);
  const r = go(s, { type: 'rejectTrade' });
  assert.strictEqual(r.phase, 'preRoll');
  s = go(s, { type: 'acceptTrade' });
  assert.strictEqual(s.props[1].owner, 1); assert.strictEqual(s.props[39].owner, 0);
  assert.strictEqual(s.players[0].cash, 1400); assert.strictEqual(s.players[1].cash, 1600);
  assert.deepStrictEqual(s.players[0].passes, ['B6']);
  owner(s, 3, 1); s.props[1].level = 1; s.props[3].level = 1; s.bankExpansions -= 2;
  assert.throws(() => go(s, { type: 'proposeTrade', trade: { to: 1, get: { props: [3] } } }), /Sell the Expansions/);
});

test('Quick Semester ends after every player has had the same number of turns', () => {
  let s = game(3, { mode: 'quick', rounds: 2 });
  const rolls = [[1, 2], [2, 2], [1, 3], [3, 4], [1, 2], [2, 3], [1, 4]];
  let k = 0;
  while (s.phase !== 'gameOver') {
    const pid = E.actingPlayer(s);
    if (s.phase === 'preRoll') s = go(s, { type: 'roll', dice: rolls[k++ % rolls.length] });
    else if (s.phase === 'awaitBuy') s = go(s, { type: 'decline' });
    else if (s.phase === 'auction') s = go(s, { type: 'pass' });
    else if (s.phase === 'postRoll') s = go(s, { type: 'endTurn' });
    else if (s.phase === 'debt') s = go(s, s.players[pid].cash >= s.debts[0].total ? { type: 'payDebt' } : { type: 'bankrupt' });
    else throw new Error('unexpected phase ' + s.phase);
  }
  assert.deepStrictEqual(s.players.map((p) => p.turns), [2, 2, 2]);
  assert.strictEqual(s.endReason, 'semester');
  assert(s.results.length === 3 && s.winners.length >= 1);
});

test('the active player can mortgage to afford a purchase before deciding', () => {
  let s = game(2);
  owner(s, 1, 0);
  s.players[0].cash = 50;
  s = go(s, { type: 'roll', dice: [1, 2] }); // Moody Towers $70
  assert.throws(() => go(s, { type: 'buy' }), /needs \$70/);
  s = go(s, { type: 'mortgage', space: 1 });
  s = go(s, { type: 'buy' });
  assert.strictEqual(s.props[3].owner, 0);
  assert.strictEqual(s.players[0].cash, 10);
});

test('nearest-utility card rolls fresh dice at 10×', () => {
  let s = game(2);
  owner(s, 32, 1);
  topCard(s, 'A', 'A7');
  s.players[0].pos = 10;
  s = go(s, { type: 'roll', dice: [2, 3] }); // 15 -> nearest utility 32
  owner(s, 32, 1);
  assert.strictEqual(s.players[0].pos, 32);
  const d = s.cardDice;
  assert(d && d.length === 2);
  assert.strictEqual(s.players[1].cash, 1500 + (d[0] + d[1]) * 10);
});

/* ---------------- Cougar Challenges ---------------- */
function atChallenge(n, cardId, extra) {
  const s = game(n, extra);
  s.decks.C = [cardId, ...s.decks.C.filter((c) => c !== cardId)];
  return s;
}
const solve = (s) => s.challenge.puzzle;
function soloMoves(game, g, win) {
  switch (game) {
    case 'commute': return [{ type: 'pick', pick: win ? g.best : (g.best + 1) % 3 }];
    case 'seat': return [{ type: 'pick', pick: win ? g.answer : (g.answer + 1) % 12 }];
    case 'casa': return [{ type: 'line', line: g.wrong }, { type: 'fix', fix: win ? g.correctFix : (g.correctFix + 1) % g.fixes.length }];
    default: throw new Error('no script for ' + game);
  }
}

test('Challenge Box: offer shows before anything is paid; skipping costs $50 and discards the card', () => {
  let s = atChallenge(2, 'C5');
  s = go(s, { type: 'roll', dice: [1, 1] }); // space 2 = Challenge Box (doubles)
  assert.strictEqual(s.phase, 'challenge');
  assert.strictEqual(s.challenge.stage, 'offer');
  assert.strictEqual(s.challenge.cardId, 'C5');
  assert.strictEqual(s.players[0].cash, 1500);
  checkInvariants(s);
  s = go(s, { type: 'challengeSkip' });
  assert.strictEqual(s.players[0].cash, 1450);
  assert.strictEqual(s.challenge, null);
  assert.deepStrictEqual(s.discard.C, ['C5']);
  assert.strictEqual(s.phase, 'preRoll', 'doubles bonus roll is still available after skipping');
  checkInvariants(s);
});

test('Challenge Box: solo win pays $100, solo loss charges $75, then the doubles bonus roll is available', () => {
  for (const win of [true, false]) {
    let s = atChallenge(2, 'C5');
    s = go(s, { type: 'roll', dice: [1, 1] });
    s = go(s, { type: 'challengePlay' });
    for (const m of soloMoves('commute', solve(s), win)) s = go(s, { type: 'challengeMove', move: m });
    assert.strictEqual(s.challenge.stage, 'result');
    assert.strictEqual(s.challenge.outcome, win ? 'win' : 'lose');
    assert.strictEqual(s.players[0].cash, win ? 1600 : 1425);
    assert.throws(() => go(s, { type: 'challengeMove', move: { type: 'pick', pick: 0 } }), /isn’t in progress/);
    const r = reload(s);
    assert.strictEqual(r.players[0].cash, s.players[0].cash, 'reload keeps the single payout');
    s = go(r, { type: 'challengeClose' });
    assert.strictEqual(s.phase, 'preRoll');
    assert.strictEqual(s.current, 0);
    assert.strictEqual(s.players[0].cash, win ? 1600 : 1425, 'closing does not pay again');
    checkInvariants(s);
  }
});

test('Challenge Box: CASA uses the spec example and both picks must be right', () => {
  let s = atChallenge(2, 'C1');
  s = go(s, { type: 'roll', dice: [1, 1] });
  const g = solve(s);
  assert.deepStrictEqual(g.lines, ['2(x + 3) = 14', '2x + 3 = 14', '2x = 11']);
  assert.strictEqual(g.fixes[g.correctFix], '2x + 6 = 14');
  assert.strictEqual(g.hint, 'What happens to the 3 when you distribute the 2?');
  s = go(s, { type: 'challengePlay' });
  s = go(s, { type: 'challengeMove', move: { type: 'hint' } });
  s = go(s, { type: 'challengeMove', move: { type: 'line', line: 1 } });
  s = go(s, { type: 'challengeMove', move: { type: 'fix', fix: g.correctFix } });
  assert.strictEqual(s.challenge.outcome, 'win');
  assert.match(s.challenge.summary, /2x \+ 6/);
});

test('Duel: opponent is the next active player; choices are private until both lock in; loss pays opponent $25', () => {
  let s = atChallenge(3, 'C6');
  s.players[1].bankrupt = true; // skip a bankrupt seat when choosing the opponent
  s = go(s, { type: 'roll', dice: [1, 1] });
  assert.strictEqual(s.challenge.opp, 2);
  s = go(s, { type: 'challengePlay' });
  const throws = [['rock', 'paper'], ['scissors', 'rock']];
  for (const [c, o] of throws) {
    assert.strictEqual(E.actingPlayer(s), 0);
    s = go(s, { type: 'challengeMove', move: { throw: c } });
    assert.strictEqual(E.actingPlayer(s), 2, 'opponent chooses next');
    assert.throws(() => go(s, { type: 'challengeMove', player: 0, move: { throw: 'rock' } }), /decision/);
    s = go(s, { type: 'challengeMove', move: { throw: o } });
    assert.strictEqual(E.challengeTurn(s).kind, 'reveal');
    s = go(s, { type: 'challengeMove', move: { type: 'reveal' } });
  }
  assert.strictEqual(s.challenge.outcome, 'lose');
  assert.strictEqual(s.players[0].cash, 1425);
  assert.strictEqual(s.players[2].cash, 1525);
  s = go(s, { type: 'challengeClose' });
  checkInvariants(s);
});

test('Duel tie: no money changes hands; five-throw limit', () => {
  let s = atChallenge(2, 'C6');
  s = go(s, { type: 'roll', dice: [1, 1] });
  s = go(s, { type: 'challengePlay' });
  const throws = [['rock', 'scissors'], ['rock', 'paper'], ['paper', 'paper'], ['rock', 'rock'], ['scissors', 'scissors']];
  for (const [c, o] of throws) {
    s = go(s, { type: 'challengeMove', move: { throw: c } });
    s = go(s, { type: 'challengeMove', move: { throw: o } });
    s = go(s, { type: 'challengeMove', move: { type: 'reveal' } });
  }
  assert.strictEqual(s.challenge.stage, 'result');
  assert.strictEqual(s.challenge.outcome, 'tie');
  assert.deepStrictEqual(s.players.map((p) => p.cash), [1500, 1500]);
});

test('Duel win pays the challenger $100 and nothing to the opponent', () => {
  let s = atChallenge(2, 'C6');
  s = go(s, { type: 'roll', dice: [1, 1] });
  s = go(s, { type: 'challengePlay' });
  for (let k = 0; k < 2; k++) {
    s = go(s, { type: 'challengeMove', move: { throw: 'paper' } });
    s = go(s, { type: 'challengeMove', move: { throw: 'rock' } });
    s = go(s, { type: 'challengeMove', move: { type: 'reveal' } });
  }
  assert.strictEqual(s.challenge.outcome, 'win');
  assert.deepStrictEqual(s.players.map((p) => p.cash), [1600, 1500]);
});

test('Challenge fine the player cannot afford goes through normal debt after the result', () => {
  let s = atChallenge(2, 'C7');
  s.players[0].cash = 50;
  owner(s, 1, 0);
  s = go(s, { type: 'roll', dice: [1, 1] });
  s = go(s, { type: 'challengePlay' });
  for (const m of soloMoves('seat', solve(s), false)) s = go(s, { type: 'challengeMove', move: m });
  assert.strictEqual(s.challenge.stage, 'result');
  assert.strictEqual(s.phase, 'challenge', 'result is shown before debt');
  s = go(s, { type: 'challengeClose' });
  assert.strictEqual(s.phase, 'debt');
  assert.strictEqual(s.debts[0].total, 75);
  s = go(s, { type: 'mortgage', space: 1 });
  s = go(s, { type: 'payDebt' });
  assert.strictEqual(s.phase, 'preRoll', 'doubles bonus roll survives the debt');
  assert.strictEqual(s.players[0].cash, 50 + 30 - 75);
  checkInvariants(s);
});

test('Challenge fine can bankrupt the challenger', () => {
  let s = atChallenge(2, 'C7');
  s.players[0].cash = 10;
  s = go(s, { type: 'roll', dice: [1, 1] });
  s = go(s, { type: 'challengePlay' });
  for (const m of soloMoves('seat', solve(s), false)) s = go(s, { type: 'challengeMove', move: m });
  s = go(s, { type: 'challengeClose' });
  s = go(s, { type: 'bankrupt' });
  assert.strictEqual(s.phase, 'gameOver');
  assert.deepStrictEqual(s.winners, [1]);
});

test('Reload mid-challenge keeps the drawn card, puzzle, and private choices', () => {
  let s = atChallenge(3, 'C2');
  s = go(s, { type: 'roll', dice: [1, 1] });
  s = go(s, { type: 'challengePlay' });
  s = go(s, { type: 'challengeMove', move: { aim: 2, power: 1 } });
  const r = reload(s);
  assert.strictEqual(r.challenge.cardId, 'C2');
  assert.deepStrictEqual(r.challenge.puzzle, s.challenge.puzzle);
  assert.deepStrictEqual(r.challenge.progress.rounds[0].c, { aim: 2, power: 1 });
  assert.strictEqual(E.actingPlayer(r), 1);
  // finishing from the reloaded save gives the same pins as finishing from the original
  const finish = (x) => { while (x.phase === 'challenge' && x.challenge.stage === 'play') x = go(x, B.decide(x, E.actingPlayer(x))); return x; };
  const a = finish(s), b = finish(r);
  assert.deepStrictEqual(a.challenge.progress, b.challenge.progress);
  assert.strictEqual(a.challenge.outcome, b.challenge.outcome);
});

test('Challenge deck reshuffles its discard pile when empty', () => {
  let s = game(2);
  s.discard.C = s.decks.C.slice(1);
  s.decks.C = s.decks.C.slice(0, 1);
  const last = s.decks.C[0];
  s.players[0].pos = 32;
  s = go(s, { type: 'roll', dice: [1, 1] }); // 34 Challenge Box
  assert.strictEqual(s.challenge.cardId, last);
  s = go(s, { type: 'challengeSkip' });
  assert.strictEqual(s.decks.C.length, 0);
  s.players[0].pos = 32;
  s = go(s, { type: 'roll', dice: [1, 1] });
  assert.strictEqual(s.decks.C.length + s.discard.C.length + 1, 10);
  assert.notStrictEqual(s.challenge, null);
  checkInvariants(s);
});

test('Rub the Paw: decide before moving; reroll sets movement and doubles; card returns to Campus Buzz', () => {
  let s = game(2);
  s.players[0].paws = ['A6']; s.decks.A = s.decks.A.filter((c) => c !== 'A6');
  s = go(s, { type: 'roll', dice: [3, 3] });
  assert.strictEqual(s.phase, 'rolled');
  assert.strictEqual(s.players[0].pos, 0, 'nothing moves before the decision');
  assert.strictEqual(s.doubles, 0, 'doubles not counted yet');
  const r = reload(s);
  assert.strictEqual(r.phase, 'rolled');
  s = go(r, { type: 'rubPaw', dice: [2, 3] });
  assert.strictEqual(s.players[0].pos, 5);
  assert.strictEqual(s.doubles, 0);
  assert.strictEqual(s.extraRoll, false);
  assert.deepStrictEqual(s.players[0].paws, []);
  assert.strictEqual(s.decks.A[s.decks.A.length - 1], 'A6');
  checkInvariants(s);
  // keeping the roll uses the first dice
  let k = game(2);
  k.players[0].paws = ['A6']; k.decks.A = k.decks.A.filter((c) => c !== 'A6');
  k = go(k, { type: 'roll', dice: [3, 3] });
  k = go(k, { type: 'keepRoll' });
  assert.strictEqual(k.players[0].pos, 6);
  assert.strictEqual(k.extraRoll, true);
  assert.deepStrictEqual(k.players[0].paws, ['A6']);
});

test('Rub the Paw drawn from Campus Buzz is kept; quizzes pay or charge $25', () => {
  let s = game(2);
  topCard(s, 'A', 'A6');
  s.players[0].pos = 13;
  s = go(s, { type: 'roll', dice: [1, 1] });
  assert.deepStrictEqual(s.players[0].paws, ['A6']);
  checkInvariants(s);
  for (const [cardId, deck, from, right, want] of [['A12', 'A', 13, true, 1525], ['A12', 'A', 13, false, 1475], ['B11', 'B', 6, true, 1525], ['B11', 'B', 6, false, 1500]]) {
    let q = game(2);
    topCard(q, deck, cardId);
    q.players[0].pos = from;
    q = go(q, { type: 'roll', dice: [1, 1] });
    assert.strictEqual(q.phase, 'challenge');
    assert.strictEqual(q.challenge.stage, 'play', 'quiz cards cannot be skipped');
    const g = q.challenge.puzzle;
    q = go(q, { type: 'challengeMove', move: { type: 'pick', pick: right ? g.answer : (g.answer + 1) % 3 } });
    q = go(q, { type: 'challengeClose' });
    assert.strictEqual(q.players[0].cash, want, `${cardId} ${right}`);
    checkInvariants(q);
  }
  let w = game(2);
  topCard(w, 'B', 'B16');
  w.players[0].pos = 6;
  w = go(w, { type: 'roll', dice: [1, 1] });
  assert.strictEqual(w.players[0].cash, 1525);
});

test('Version 1 saves migrate with a Challenge deck and empty paw slots', () => {
  const s = game(2);
  delete s.decks.C; delete s.discard; delete s.challenge; delete s.bankLandmarks;
  for (const p of s.players) { delete p.paws; delete p.look; }
  s.v = 1;
  const m = E.migrate(reload(s));
  assert.strictEqual(m.v, E.SAVE_VERSION);
  assert.strictEqual(m.decks.C.length, 10);
  assert.strictEqual(m.bankLandmarks, 12);
  assert.ok(m.players.every((p) => p.look && p.look.body));
  checkInvariants(m);
  go(m, { type: 'roll', dice: [1, 2] });
});

test('Landmark Upgrade: built on top of 4 Expansions, evenly; sells back to 4; supply tracked', () => {
  let s = game(2);
  owner(s, 1, 0); owner(s, 3, 0);
  s.players[0].cash = 5000;
  for (let k = 0; k < 4; k++) { s = go(s, { type: 'build', space: 1 }); s = go(s, { type: 'build', space: 3 }); }
  assert.strictEqual(s.bankExpansions, 24);
  const before = E.rentFor(s, 1, 0);
  s = go(s, { type: 'build', space: 1 });
  assert.strictEqual(s.props[1].level, 5);
  assert.strictEqual(s.bankLandmarks, 11);
  assert.strictEqual(s.bankExpansions, 24, 'a Landmark keeps its Expansion pieces');
  assert.strictEqual(s.lastBuild.from, before);
  assert.strictEqual(s.lastBuild.to, E.streetRent(1, 5));
  assert.strictEqual(s.lastBuild.to, 390, 'Cougar Village Landmark = 3 × 130');
  assert.throws(() => go(s, { type: 'build', space: 1 }), /Landmark|evenly/);
  assert.throws(() => go(s, { type: 'sell', space: 3 }), /evenly/);
  s.bankLandmarks = 0;
  assert.throws(() => go(s, { type: 'build', space: 3 }), /out of Landmark/);
  s.bankLandmarks = 11;
  s = go(s, { type: 'sell', space: 1 });
  assert.strictEqual(s.props[1].level, 4);
  assert.strictEqual(s.bankLandmarks, 12);
  checkInvariants(s);
});

test('Player appearance is validated and saved with the match', () => {
  const s = E.newGame({ seed: 3, players: [{ name: 'A', look: { body: 'cougar', fur: 2, outfit: 'varsity', shoes: 'boots', acc: { cap: true } } }, { name: 'B', look: { body: 'robot', skin: 99 } }] });
  assert.strictEqual(s.players[0].look.body, 'cougar');
  assert.strictEqual(s.players[0].look.outfit, 'varsity');
  assert.strictEqual(s.players[0].look.acc.cap, true);
  assert.strictEqual(s.players[1].look.body, D.defaultLook(1).body, 'unknown body falls back to default');
  assert.strictEqual(s.players[1].look.skin, D.defaultLook(1).skin);
  assert.deepStrictEqual(reload(s).players[0].look, s.players[0].look);
});

test('roll multiplier: fee up front, multiplies GO salary, taxes and card cash, not rent; resets next turn', () => {
  let s = game(2);
  s.players[0].pos = 36;
  s = go(s, { type: 'roll', dice: [2, 4], mult: 3 }); // 36 -> 2 (Challenge Box), passes GO
  assert.strictEqual(s.mult, 3);
  assert.strictEqual(s.players[0].cash, 1500 - 70 + 600, 'paid $70, collected 3 × $200');
  s = go(s, { type: 'challengeSkip' });
  assert.strictEqual(s.players[0].cash, 1500 - 70 + 600 - 150, 'skip fee × 3');
  s = go(s, { type: 'endTurn' });
  assert.strictEqual(s.mult, 1, 'multiplier resets for the next player');
  // tax at ×2
  let t = game(2);
  t.players[0].pos = 2;
  t = go(t, { type: 'roll', dice: [1, 3], mult: 2 }); // 2 -> 6 Tuition Due ($150)
  assert.strictEqual(t.players[0].cash, 1500 - 30 - 300);
  // rent is not multiplied
  let r = game(2);
  owner(r, 3, 1);
  r.players[0].pos = 1;
  r = go(r, { type: 'roll', dice: [1, 1], mult: 2 }); // 1 -> 3 Moody Towers (base rent $5)
  assert.strictEqual(r.players[0].cash, 1500 - 30 - 5);
  // card cash at ×2
  let c = game(2);
  topCard(c, 'A', 'A11'); // collect $150
  c.players[0].pos = 13;
  c = go(c, { type: 'roll', dice: [1, 1], mult: 2 }); // 13 -> 15 Campus Buzz
  assert.strictEqual(c.players[0].cash, 1500 - 30 + 300);
  // can't afford the fee
  let p = game(2);
  p.players[0].cash = 50;
  assert.throws(() => go(p, { type: 'roll', mult: 3 }), /need \$70/);
});

test('house rules: starting cash, GO salary, no auctions, no multiplier, no challenges, park jackpot', () => {
  const mk = (rules) => E.newGame({ seed: 3, rules, players: [{ name: 'A' }, { name: 'B' }] });
  let s = mk({ startCash: 2000, goSalary: 400 });
  assert.strictEqual(s.players[0].cash, 2000);
  s.players[0].pos = 36;
  s = go(s, { type: 'roll', dice: [3, 4] }); // 36 -> 3, passes GO
  assert.strictEqual(s.players[0].cash >= 2000 + 400 - 60, true);
  // bad values fall back to the defaults; old saves without rules behave like the standard game
  assert.deepStrictEqual(E.normRules({ startCash: 7, goSalary: 'x' }).startCash, 1500);
  // auctions off: declining leaves the deed with the bank
  let a = mk({ auctions: false });
  a = go(a, { type: 'roll', dice: [1, 2] }); // -> 3 Moody Towers
  a = go(a, { type: 'decline' });
  assert.strictEqual(a.auction, null);
  assert.strictEqual(a.props[3].owner, null);
  assert.notStrictEqual(a.phase, 'auction');
  // multiplier off: ×3 is ignored, no fee
  let m = mk({ multiplier: false });
  m = go(m, { type: 'roll', dice: [1, 2], mult: 3 });
  assert.strictEqual(m.mult, 1);
  // challenges off: the box is just a rest stop
  let c = mk({ challenges: false });
  c = go(c, { type: 'roll', dice: [1, 1] }); // -> 2 Challenge Box
  assert.strictEqual(c.challenge, null);
  assert.notStrictEqual(c.phase, 'challenge');
  // park jackpot: taxes feed the pot; landing on the park collects it
  let p = mk({ parkPot: true });
  p.players[0].pos = 2;
  p = go(p, { type: 'roll', dice: [1, 3] }); // 2 -> 6 Tuition Due
  assert.strictEqual(p.pot, 150);
  p.players[0].pos = 16; p.phase = 'preRoll'; p.doubles = 0;
  const before = p.players[0].cash;
  p = go(p, { type: 'roll', dice: [1, 3] }); // 16 -> 20 the park
  assert.strictEqual(p.players[0].cash, before + 150);
  assert.strictEqual(p.pot, 0);
});

console.log('\nFull simulated games');
test('computer-only games of each mode finish with consistent state', () => {
  const GAMES = 150;
  const stats = { classic: [], quick: [] };
  let stalemates = 0;
  for (const mode of ['classic', 'quick']) {
    for (let seed = 1; seed <= GAMES; seed++) {
      const n = 2 + (seed % 5);
      const s0 = E.newGame({ seed, mode, rounds: 12, players: Array.from({ length: n }, (_, i) => ({ name: 'Bot' + i, isBot: true })) });
      let { s, steps } = playOut(s0, 30000);
      if (s.phase !== 'gameOver') {
        assert.strictEqual(mode, 'classic', `quick seed ${seed} did not finish`);
        stalemates++;
        s = go(s, { type: 'endGameNow' });
        assert.strictEqual(s.endReason, 'ended');
      }
      assert(s.results.length === n && s.winners.length >= 1, 'results recorded');
      if (mode === 'quick' && s.endReason === 'semester') {
        const t = s.players.filter((p) => !p.bankrupt).map((p) => p.turns);
        assert(t.every((x) => x === 12), `equal turns in quick mode: ${t}`);
      }
      stats[mode].push({ steps, round: s.round });
    }
  }
  assert(stalemates <= GAMES * 0.05, `too many classic stalemates: ${stalemates}`);
  const avg = (a, k) => Math.round(a.reduce((n, x) => n + x[k], 0) / a.length);
  const med = (a, k) => a.map((x) => x[k]).sort((x, y) => x - y)[a.length >> 1];
  console.log(`    classic: median ${med(stats.classic, 'round')} rounds, ${stalemates}/${GAMES} stalemates ended early; quick: avg ${avg(stats.quick, 'steps')} actions per game`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
