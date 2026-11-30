/* Coog Estates — board, deck and rule data.
 * Unofficial fan project. Not affiliated with or endorsed by the University of Houston. */
(function (root) {
  'use strict';

  const RULES = {
    startCash: 1500,
    goSalary: 200,
    holdFine: 50,
    holdIndex: 10,
    maxHoldAttempts: 3,
    maxLevel: 5,              // 4 Expansions, then a Landmark Upgrade as level 5
    maxExpansions: 4,
    expansionSupply: 32,      // finite bank supply of Expansion pieces
    landmarkSupply: 12,       // Landmark Upgrades; a Landmark keeps its 4 Expansion pieces inside it
    minBid: 10,
    levelMult: [1, 5, 15, 40, 55, 70], // fallback rent curve; each set in GROUPS has its own tuned mult
    transitRent: [25, 50, 100, 200],
    utilMult: [4, 10],
    unmortgageRate: 1.1,
    quickRoundOptions: [8, 12, 16, 20],
    // Roll multiplier: pay a small fee before rolling and that roll's GO salary, card cash, taxes and
    // Challenge payouts are multiplied (rents, prices, fines and auctions are not). The fee roughly offsets
    // the extra expected GO salary, so it adds risk and reward rather than a free bonus.
    multFee: { 1: 0, 2: 30, 3: 70 },
    // House rules chosen at setup (saved with each game). Defaults are the standard game.
    houseDefaults: { startCash: 1500, goSalary: 200, auctions: true, multiplier: true, challenges: true, parkPot: false, botLevel: 'normal' },
    houseOptions: { startCash: [1000, 1500, 2000, 2500], goSalary: [200, 300, 400], botLevel: ['easy', 'normal', 'hard'] },
  };

  // Property sets: each academic set is a UH college and the buildings it calls home
  // (like countries and their cities). Campus housing, student life and athletics bookend them.
  const GROUPS = {
    // mult: rent = base rent × mult[level] for 1–4 Expansions and the Landmark (index 0 unused).
    // Tuned with 3,200 simulated four-player games so every set is worth completing and games end in ~40 rounds.
    live:  { name: 'Campus Living',                  short: 'Campus Living',    color: '#9c6b4e', build: 50,  mult: [1, 5, 15, 45, 90, 130] },
    life:  { name: 'Student Life',                   short: 'Student Life',     color: '#4fb0b8', build: 50,  mult: [1, 4, 11, 30, 50, 66] },
    class: { name: 'Liberal Arts & Social Sciences', short: 'Liberal Arts',     color: '#8e6cc4', build: 100, mult: [1, 5, 14, 40, 62, 80] },
    nsm:   { name: 'Natural Sciences & Mathematics', short: 'NSM',              color: '#e99a2c', build: 100, mult: [1, 5, 14, 38, 58, 74] },
    egr:   { name: 'Cullen College of Engineering',  short: 'Engineering',      color: '#3f9e5b', build: 125, mult: [1, 5, 16, 44, 58, 72] },
    biz:   { name: 'Bauer College of Business',      short: 'Bauer',            color: '#2f6db5', build: 150, mult: [1, 5, 15, 40, 52, 64] },
    arts:  { name: 'McGovern College of the Arts',   short: 'McGovern Arts',    color: '#d4537e', build: 200, mult: [1, 5, 15, 42, 56, 70] },
    ath:   { name: 'Cougar Athletics',               short: 'Cougar Athletics', color: '#c8102e', build: 150, mult: [1, 5, 17, 46, 62, 80] },
  };

  const SPACES = [
    { type: 'go', short: 'GO', name: 'GO', note: 'Collect $200 in financial aid each time you pass or land here.' },
    { type: 'prop', group: 'live', short: 'Cougar Village', name: 'Cougar Village', price: 60, base: 3 },
    { type: 'challenge', short: 'Challenge Box', name: 'Cougar Challenge Box', note: 'Draw a Cougar Challenge card: play it for $100 or pay $50 to skip.' },
    { type: 'prop', group: 'live', short: 'Moody Towers', name: 'Moody Towers', price: 70, base: 5 },
    { type: 'transit', short: 'Purple Line S', name: 'Purple Line (South Stop)', price: 200 },
    { type: 'prop', group: 'life', short: 'Student Center', name: 'Student Center South', price: 100, base: 6 },
    { type: 'tax', short: 'Tuition Due', name: 'Tuition Due', amount: 150 },
    { type: 'prop', group: 'life', short: 'Cougar Woods', name: 'Cougar Woods Dining Commons', price: 100, base: 6 },
    { type: 'card', deck: 'B', short: 'Coog Fund', name: 'Coog Fund' },
    { type: 'prop', group: 'life', short: 'UH Rec Center', name: 'Campus Recreation and Wellness Center', price: 120, base: 8 },
    { type: 'hold', short: 'Academic Hold', name: 'Academic Hold', note: 'Landed here by roll? You are just visiting.' },
    { type: 'prop', group: 'class', short: 'PGH', name: 'Philip Guthrie Hoffman Hall', price: 140, base: 10 },
    { type: 'prop', group: 'class', short: 'AH', name: 'Agnes Arnold Hall', price: 140, base: 10 },
    { type: 'utility', short: 'Central Plant', name: 'Central Plant (Chilled Water & Power)', price: 150 },
    { type: 'prop', group: 'class', short: 'McElhinney', name: 'Charles F. McElhinney Hall', price: 160, base: 12 },
    { type: 'card', deck: 'A', short: 'Campus Buzz', name: 'Campus Buzz' },
    { type: 'prop', group: 'nsm', short: 'Fleming', name: 'Fleming Building', price: 180, base: 14 },
    { type: 'transit', short: 'Cougar Line', name: 'Cougar Line Shuttle', price: 200 },
    { type: 'prop', group: 'nsm', short: 'SR1', name: 'Science & Research Building 1', price: 180, base: 14 },
    { type: 'prop', group: 'nsm', short: 'SEC', name: 'Science & Engineering Classroom Building', price: 200, base: 16 },
    { type: 'park', short: 'Lynn Eusan Park', name: 'Lynn Eusan Park', note: 'A free rest stop. Nothing happens here.' },
    { type: 'prop', group: 'egr', short: 'Eng. Lecture Hall', name: 'Engineering Lecture Hall', price: 220, base: 18 },
    { type: 'card', deck: 'B', short: 'Coog Fund', name: 'Coog Fund' },
    { type: 'prop', group: 'egr', short: 'Engineering 1', name: 'Engineering Building 1', price: 220, base: 18 },
    { type: 'prop', group: 'egr', short: 'Engineering 2', name: 'Engineering Building 2', price: 240, base: 20 },
    { type: 'card', deck: 'A', short: 'Campus Buzz', name: 'Campus Buzz' },
    { type: 'prop', group: 'biz', short: 'Melcher', name: 'Melcher Hall', price: 260, base: 22 },
    { type: 'transit', short: 'Purple Line N', name: 'Purple Line (Stadium Stop)', price: 200 },
    { type: 'prop', group: 'biz', short: 'Cemo', name: 'Cemo Hall', price: 260, base: 22 },
    { type: 'prop', group: 'biz', short: 'CBB', name: 'Classroom and Business Building', price: 280, base: 24 },
    { type: 'gotohold', short: 'Go to Academic Hold', name: 'Go to Academic Hold', note: 'Go directly to Academic Hold. Do not pass GO, do not collect $200.' },
    { type: 'prop', group: 'arts', short: 'Wortham', name: 'Lyndall Finley Wortham Theatre', price: 300, base: 26 },
    { type: 'utility', short: 'Campus Wi-Fi', name: 'Campus Wi-Fi Network', price: 150 },
    { type: 'prop', group: 'arts', short: 'Blaffer', name: 'Blaffer Art Museum', price: 300, base: 26 },
    { type: 'challenge', short: 'Challenge Box', name: 'Cougar Challenge Box', note: 'Draw a Cougar Challenge card: play it for $100 or pay $50 to skip.' },
    { type: 'prop', group: 'arts', short: 'Moores', name: 'Moores Opera House', price: 320, base: 28 },
    { type: 'transit', short: 'Night Shuttle', name: 'Cougar Line Night Shuttle', price: 200 },
    { type: 'prop', group: 'ath', short: 'Fertitta', name: 'Fertitta Center', price: 350, base: 35 },
    { type: 'tax', short: 'Parking Citation', name: 'Parking Citation', amount: 75 },
    { type: 'prop', group: 'ath', short: 'TDECU', name: 'TDECU Stadium', price: 400, base: 50 },
  ];
  SPACES.forEach((s, i) => { s.i = i; });

  const GROUP_MEMBERS = {};
  for (const s of SPACES) {
    if (s.group) (GROUP_MEMBERS[s.group] = GROUP_MEMBERS[s.group] || []).push(s.i);
  }
  for (const g of Object.keys(GROUPS)) GROUPS[g].members = GROUP_MEMBERS[g];

  const DECKS = {
    A: {
      name: 'Campus Buzz',
      cards: [
        { id: 'A1', text: 'Commencement rehearsal! Advance to GO and collect $200.', act: { type: 'advance', to: 0 } },
        { id: 'A2', text: 'Opening night! Advance to Moores Opera House. If you pass GO, collect $200.', act: { type: 'advance', to: 35 } },
        { id: 'A3', text: 'Game day! Advance to TDECU Stadium.', act: { type: 'advance', to: 39 } },
        { id: 'A4', text: 'Group project meeting. Advance to PGH. If you pass GO, collect $200.', act: { type: 'advance', to: 11 } },
        { id: 'A5', text: 'Catch the next ride. Advance to the nearest transit stop. If it is owned, pay the owner double fare.', act: { type: 'nearest', kind: 'transit' } },
        { id: 'A6', title: 'Rub the Paw', text: 'Rub the Paw! Keep this card. Once, after you see a roll and before you move, you may reroll both dice. The new roll decides your move and doubles.', act: { type: 'paw' } },
        { id: 'A7', text: 'Laptop died. Advance to the nearest utility. If it is owned, roll the dice and pay the owner 10× the roll.', act: { type: 'nearest', kind: 'utility' } },
        { id: 'A8', text: 'Wrong building! Step back 3 spaces.', act: { type: 'back', n: 3 } },
        { id: 'A9', text: 'Your advisor flagged your account. Go directly to Academic Hold. Do not pass GO.', act: { type: 'hold' } },
        { id: 'A10', text: 'Advisor override: HOLD PASS. Keep this card until you need it to leave Academic Hold.', act: { type: 'pass' } },
        { id: 'A11', text: 'Scholarship refund posts to your account. Collect $150.', act: { type: 'gain', amount: 150 } },
        { id: 'A12', title: 'Wrong Testing Center', text: 'Wrong Testing Center? Read your mock CASA appointment and pick the building for your exam. Correct: collect $25. Wrong: pay $25.', act: { type: 'quiz', game: 'testing' } },
        { id: 'A13', text: 'Elected Student Government treasurer. Pay each player $50 for the welcome mixer.', act: { type: 'payEach', amount: 50 } },
        { id: 'A14', text: 'Facilities inspection. Pay $25 for each Expansion you own.', act: { type: 'repairs', amount: 25 } },
        { id: 'A15', text: 'Your tutoring gig pays out. Collect $50.', act: { type: 'gain', amount: 50 } },
        { id: 'A16', text: 'Career fair! Advance to Engineering Building 1. If you pass GO, collect $200.', act: { type: 'advance', to: 23 } },
      ],
    },
    B: {
      name: 'Coog Fund',
      cards: [
        { id: 'B1', text: 'Registration cleared early. Advance to GO and collect $200.', act: { type: 'advance', to: 0 } },
        { id: 'B2', text: 'Bookstore buyback. Collect $40.', act: { type: 'gain', amount: 40 } },
        { id: 'B3', text: 'Financial aid disbursement. Collect $200.', act: { type: 'gain', amount: 200 } },
        { id: 'B4', text: 'Lab fee assessed. Pay $100.', act: { type: 'pay', amount: 100 } },
        { id: 'B5', text: 'Health center co-pay. Pay $50.', act: { type: 'pay', amount: 50 } },
        { id: 'B6', text: 'Registrar waiver: HOLD PASS. Keep this card until you need it to leave Academic Hold.', act: { type: 'pass' } },
        { id: 'B7', text: 'Missing transcript. Go directly to Academic Hold. Do not pass GO.', act: { type: 'hold' } },
        { id: 'B8', text: 'It is your birthday at Cougar Woods! Collect $10 from each player.', act: { type: 'collectEach', amount: 10 } },
        { id: 'B9', text: 'Research stipend approved. Collect $100.', act: { type: 'gain', amount: 100 } },
        { id: 'B10', text: 'Textbooks and access codes. Pay $75.', act: { type: 'pay', amount: 75 } },
        { id: 'B11', title: 'Before the RAD', text: 'Before the RAD. Name what replaced the underground Student Center Satellite. Correct: collect $25.', act: { type: 'quiz', game: 'rad' } },
        { id: 'B12', text: 'Residence damage assessment. Pay $40 for each Expansion you own.', act: { type: 'repairs', amount: 40 } },
        { id: 'B13', text: 'Intramural championship prize. Collect $25.', act: { type: 'gain', amount: 25 } },
        { id: 'B14', text: 'Parking permit renewal. Pay $50.', act: { type: 'pay', amount: 50 } },
        { id: 'B15', text: 'Intramural sign-ups! Advance to the UH Rec Center. If you pass GO, collect $200.', act: { type: 'advance', to: 9 } },
        { id: 'B16', title: 'Free Wednesday Lunch', text: 'Free Wednesday Lunch! Stop by the A.D. Bruce Religion Center. Collect $25 for the money you saved on lunch.', act: { type: 'gain', amount: 25 } },
      ],
    },
  };

  // Cougar Challenge deck — drawn only on Challenge Box spaces.
  DECKS.C = {
    name: 'Cougar Challenge',
    cards: [
      { id: 'C1', game: 'casa', title: 'CASA Find the Mistake', type: 'Solo', art: 'cbb', where: 'CBB Room 234 · CASA Tutoring',
        text: 'A student shows their work on the whiteboard. Tap the first incorrect line, then choose the correction. Both must be right. One tutor hint is free.' },
      { id: 'C2', game: 'bowl', title: 'Basement Bowl-Off', type: '1v1', art: 'scs', where: 'Student Center South · Games Room',
        text: 'Each player bowls one frame. Pick an aim and a power, then both shots are revealed. A strike ends your frame; otherwise take one more shot. Most pins wins.' },
      { id: 'C3', game: 'climb', title: 'Climb the Rec', type: 'Solo', art: 'rec', where: 'Campus Recreation and Wellness Center',
        text: 'Start on the bottom row and reach the top in five moves or fewer, stepping only to neighboring holds marked with your route symbol.' },
      { id: 'C4', game: 'robot', title: 'Robot Lunch Run', type: 'Solo', art: 'robot', where: 'Pickup → residence hall',
        text: 'Plot a route for a six-wheeled delivery robot. Avoid blocked paths; grassy ramps cost 2 battery. Arrive before the battery runs out.' },
      { id: 'C5', game: 'commute', title: 'Make It to Class', type: 'Solo', art: 'cougarline', where: 'Garage → PGH by Cougar Line',
        text: 'Compare walking, waiting, and riding times for three routes on the shuttle tracker. Pick the one that gets you to PGH earliest.' },
      { id: 'C6', game: 'rps', title: 'Shasta Showdown', type: '1v1', art: 'statue', where: 'By the bronze cougar statue',
        text: 'Rock, paper, scissors. First to two points wins. Ties score nothing but count toward a five-throw limit; at the limit, the higher score wins or it’s a tie.' },
      { id: 'C7', game: 'seat', title: 'Find a Quiet Seat', type: 'Solo', art: 'library', where: 'M.D. Anderson Library',
        text: 'Use three clues to find the one study carrel that matches them all.' },
      { id: 'C8', game: 'ticket', title: 'Student Section Rush', type: 'Solo', art: 'fertitta', where: 'Fertitta Center',
        text: 'Read your mock ticket, choose the right entrance on the map, and pick the open seat the ticket points you to.' },
      { id: 'C9', game: 'art', title: 'Campus Art Hunt', type: 'Solo', art: 'artsdistrict', where: 'UH Arts District',
        text: 'Match a close-up to the full artwork. Shape and pattern clues are given, so color isn’t needed.' },
      { id: 'C10', game: 'toss', title: 'Fiesta Ring Toss', type: '1v1', art: 'fiesta', where: 'Frontier Fiesta booth',
        text: 'Three throws each at the same booth. Near pegs are easy (1 pt), far pegs are hard (3 pts). Pick a peg, a lane, and a throw strength. Highest total wins.' },
    ],
  };
  const CHALLENGE = {
    win: 100, lose: 75, skip: 50, oppBonus: 25,
    quiz: { testing: { win: 25, lose: 25 }, rad: { win: 25, lose: 0 } },
  };

  // Landmarks with an Explore button after a normal landing. Practice games have no cash stakes.
  const EXPLORE = {
    3: { art: 'moody', game: 'robot', fact: 'Moody Towers are twin residence-hall towers that opened in 1970. They house about 1,100 students and one of the largest dining halls on campus.' },
    5: { art: 'scs', game: 'bowl', fact: 'The Games Room on the basement level of Student Center South has a 12-lane bowling center, pool tables, table tennis, and an arcade.' },
    9: { art: 'rec', game: 'climb', fact: 'The climbing wall at the Campus Recreation and Wellness Center rises about 53 feet.' },
    17: { art: 'cougarline', game: 'commute', fact: 'Cougar Line shuttles link campus garages and lots with academic buildings — handy when a garage is a long walk from class.' },
    29: { art: 'cbb', game: 'casa', fact: 'CASA Tutoring meets in CBB Room 234. CASA’s Testing Centers are separate, in Garrison Hall and elsewhere in CBB, so check which one your appointment names.' },
    31: { art: 'artsdistrict', game: 'art', fact: 'The Lyndall Finley Wortham Theatre seats 565 and is the largest performance venue of the School of Theatre & Dance.' },
    33: { art: 'blaffer', game: 'art', fact: 'Blaffer Art Museum is a free, non-collecting contemporary art museum in the UH Arts District. Nearby stands Carlos Cruz-Diez’s Double Physichromie.' },
    35: { art: 'moores', game: 'art', fact: 'Moores Opera House is an 800-seat hall inside the Moores School of Music building, inaugurated in 1997.' },
    37: { art: 'fertitta', game: 'ticket', fact: 'Fertitta Center, home of Cougar basketball, reopened in 2018 after a full renovation of Hofheinz Pavilion.' },
  };
  const STATUE = {
    title: 'Rub the Paw',
    text: 'A 1,400-pound bronze statue of Shasta I stands at Gate 2 of TDECU Stadium. Coogs rub its outstretched right paw for luck before games — and before finals. In this game, the Rub the Paw card in Campus Buzz is how you earn a reroll.',
  };

  const CARD_BY_ID = {};
  for (const k of Object.keys(DECKS)) for (const c of DECKS[k].cards) CARD_BY_ID[c.id] = Object.assign({ deck: k }, c);

  // Character appearance options (saved with each player).
  const LOOKS = {
    // 'student' is a person; every other body is an animal (they share fur colors and wear the same outfits)
    body: [{ k: 'student', name: 'Student' }, { k: 'cougar', name: 'Cougar', animal: true }, { k: 'bunny', name: 'Bunny', animal: true }, { k: 'puppy', name: 'Puppy', animal: true }, { k: 'bear', name: 'Bear', animal: true }, { k: 'fox', name: 'Fox', animal: true }],
    skin: ['#f6d2b4', '#e8b98f', '#c98e60', '#a8693f', '#7a4a2a', '#4e2f1c'],
    fur: [{ name: 'Golden', color: '#c08a4a' }, { name: 'Sandy', color: '#d9b27a' }, { name: 'Russet', color: '#9a5b2e' }, { name: 'Silver', color: '#9b958c' }, { name: 'Snow', color: '#f1ede6' }, { name: 'Cocoa', color: '#6b4630' }, { name: 'Charcoal', color: '#4d4b50' }, { name: 'Ginger', color: '#e07a2e' }],
    hair: [{ k: 'short', name: 'Short' }, { k: 'long', name: 'Long' }, { k: 'bun', name: 'Bun' }, { k: 'curly', name: 'Curly' }, { k: 'buzz', name: 'Buzz cut' }],
    hairColor: ['#2b1d14', '#5b3a22', '#a8672e', '#e0c27a', '#1c1917', '#b33a2a'],
    outfit: [
      { k: 'hoodie', name: 'UH-red hoodie', color: '#c8102e', trim: '#ffffff', hood: true },
      { k: 'varsity', name: 'Varsity jacket', color: '#c8102e', trim: '#f4ecdc', patch: true, sleeves: '#f4ecdc' },
      { k: 'tee', name: 'Team tee', color: null, trim: '#ffffff' },
      { k: 'jersey', name: 'White jersey', color: '#f4f4f4', trim: '#c8102e' },
      // unlocked by completing sticker sets (unlock = number of complete sets needed)
      { k: 'gold', name: 'Gold letterman', color: '#f6be00', trim: '#c8102e', patch: true, sleeves: '#c8102e', unlock: 3 },
      { k: 'champion', name: 'Champion hoodie', color: '#7a0019', trim: '#f6be00', hood: true, sleeves: '#f6be00', unlock: 12 },
    ],
    pants: ['#2f3a4f', '#1c1917', '#6b6259', '#3b5b8a'],
    shoes: [{ k: 'sneakers', name: 'White sneakers', color: '#f2f2f2', sole: '#c8102e' }, { k: 'hightops', name: 'Red high-tops', color: '#c8102e', sole: '#f2f2f2' }, { k: 'boots', name: 'Brown boots', color: '#6b4226', sole: '#2b1a0b' }, { k: 'slides', name: 'Black slides', color: '#1c1917', sole: '#444444' }, { k: 'goldkicks', name: 'Gold kicks', color: '#f6be00', sole: '#c8102e', unlock: 1 }],
    acc: [{ k: 'backpack', name: 'Backpack' }, { k: 'glasses', name: 'Glasses' }, { k: 'cap', name: 'Graduation cap' }],
    // a little companion that tags along beside the character (cosmetic)
    pet: [{ k: 'none', name: 'No pet' }, { k: 'kitten', name: 'Kitten' }, { k: 'pup', name: 'Pup' }, { k: 'duckling', name: 'Duckling' }, { k: 'hamster', name: 'Hamster' }, { k: 'frog', name: 'Frog' }],
  };
  function defaultLook(seat) {
    return {
      body: ['student', 'cougar', 'student', 'bunny', 'puppy', 'student'][seat % 6],
      skin: [1, 3, 0, 4, 2, 5][seat % 6], fur: seat % 4, hair: ['short', 'long', 'curly', 'bun', 'buzz', 'short'][seat % 6],
      hairColor: [0, 4, 1, 2, 3, 5][seat % 6], outfit: ['hoodie', 'varsity', 'tee', 'jersey', 'hoodie', 'tee'][seat % 6],
      pants: seat % 4, shoes: ['sneakers', 'hightops', 'boots', 'sneakers', 'slides', 'hightops'][seat % 6],
      acc: { backpack: seat % 2 === 0, glasses: seat === 2 || seat === 5, cap: seat === 3 },
      pet: ['none', 'none', 'kitten', 'none', 'duckling', 'hamster'][seat % 6],
    };
  }

  const PLAYER_STYLES = [
    { color: '#c8102e', shape: 'circle', label: 'Circle' },
    { color: '#1f5fbf', shape: 'square', label: 'Square' },
    { color: '#1d8a4e', shape: 'diamond', label: 'Diamond' },
    { color: '#b7791f', shape: 'hexagon', label: 'Hexagon' },
    { color: '#6d3fc0', shape: 'shield', label: 'Shield' },
    { color: '#0e7490', shape: 'triangle', label: 'Triangle' },
  ];

  const api = { RULES, GROUPS, SPACES, DECKS, CARD_BY_ID, PLAYER_STYLES, CHALLENGE, EXPLORE, STATUE, LOOKS, defaultLook };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CoogData = api;
})(typeof self !== 'undefined' ? self : this);
