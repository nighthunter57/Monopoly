# Coog Estates — Unofficial UH Fan Edition

A campus property-trading board game for 2–6 players (any mix of humans sharing one device and computer players), set on a miniature University of Houston campus. Unofficial fan project; not affiliated with or endorsed by the University of Houston.

## Play

Open `index.html` in a browser (double-click works — no server or build step), or serve the folder with `python3 -m http.server`. Everything the game needs is in this folder; fonts fall back to system fonts offline.

### Play online with friends

On the hosted site, choose **Play Online**, enter your name, and click **Create Room** to open the **Game Lobby**. Share the room link or code. Friends can open the link or paste either one into **Play Online → Room code or invite link**, then choose **Join Room**. Everyone sees the roster and settings update live and can style their own character. The host chooses the rules, adds computer players if needed, and clicks **Start game**. The host keeps their tab open during play. The Vercel deployment relays new rooms over HTTPS using its regional Runtime Cache. Existing PeerJS invitations continue to use WebRTC.

When opening the game directly from a downloaded folder, use the code exchange below.

1. Send your friends a copy of the game folder. Everyone extracts their copy and opens `index.html` in a browser such as Chrome.
2. Open **Play Online**, enter your name, and choose **Create Room → Invite a Friend**. Copy the invite code and send it to one friend in your chat.
3. Your friend opens **Play Online → Join Room**, enters their name, pastes the invite code, and clicks **Create Reply**. They copy the reply code and send it back to you.
4. Paste their reply code into your room and click **Connect Friend**. Repeat for each friend, then click **Start Game**.

Online rooms support 2–6 people. The room creator must keep their tab open for the match. If a guest drops out, use **Online Room → Reconnect** beside their name to make a fresh invite. Online matches live in the room creator's tab. The connection is peer-to-peer, so some restricted networks may block it.

### Game features

- **Game lobby** — New Game opens a lobby where every player's character stands on a little stage: they drop in when added, pop out when removed, slide over when you shuffle the turn order, glance toward your pointer and do the odd emote. Tap a character (or its name tag) to restyle it. Below: the player list (Human/Computer, Style, remove) and game settings.
- **House rules** (saved with each game, shown in Menu): starting cash ($1,000–$2,500), GO salary ($200–$400), auctions on/off, roll multiplier on/off, Cougar Challenge Boxes on/off, a Lynn Eusan Park jackpot (taxes and fees pile up; land on the park to collect), and computer difficulty (Easy keeps more cash and bids low; Hard buys and bids boldly). Presets: Standard, Big Money, Speed Run, Chill, Chaos. Also: computer speed, throwing on/off, reduce motion. Headless sweeps of every preset finish without stuck games.
- **Animals and pets** — characters can be a Student, Cougar, Bunny, Puppy, Bear or Fox (eight fur colors), and any of them can bring a pet that tags along and hops when they walk: Kitten, Pup, Duckling, Hamster or Frog. All original designs.
- **Classic**: play until one player remains (Menu → *End game now* ranks a long game by net worth).
- **Quick Semester**: 8/12/16/20 rounds; everyone gets the same number of turns, then the highest net worth wins.
- **Cougar Challenge Boxes** (spaces 2 and 34): ten minigames — solo puzzles and 1v1 duels with private, hand-off choices.
- **3D campus** (Three.js) or **2D board** — same game, switch any time. Turn the camera around the board (⟲ ⟳ or `[` `]`), Overhead / Explore Campus / Reset Camera, Skip animation, Reduce motion, and Mute are in the board toolbar, top bar, and menu.
- **Big Roll button & auto-roll** — on the 3D board a large round **Roll** button sits at the bottom (thumb-friendly on phones). Hold it, or tap **Auto**, to roll automatically at the start of your turns; every buy/build/trade decision is still yours.
- **Roll multiplier** — pick ×1, ×2 ($30), or ×3 ($70) before rolling (chips by the Roll button, the turn panel, or keys `1` `2` `3`). That roll's GO salary, card cash, taxes, and Challenge payouts are multiplied; rents, prices, fines, and auctions never are. The fee roughly offsets the extra expected GO salary, so it adds risk and reward, not a free bonus. Computer players use ×2 only when they're comfortably rich.
- **Reward feedback** — coins fly into the receiving player's cash, big pop-ups mark big moments (multiplied GO, big rents, set complete, Landmarks, challenge wins, bankruptcies), and huge rents shake the board. Reduce motion keeps it still.
- **Campus sticker album (📒)** — collect a sticker for every building you land on, every card you draw, and every Cougar Challenge you play (70 stickers in 12 sets). Completing sets earns badges and unlocks cosmetic outfits (Gold kicks, Gold letterman jacket, Champion hoodie) in the character editor. Saved on this device across games; never affects play; not collected in demo games.
- **Watch a demo** — open `index.html?demo` (e.g. http://localhost:8765/?demo) to watch four computer players play a full game. Demo games are never saved, so your own saved game is untouched.
- **Zoom and pan** — the wide 3D views (Board View, Overhead, and the shot between turns) start closer to the board and zoom with the + / − buttons, mouse wheel, two-finger pinch, or the `+` `-` keys; drag to move around when zoomed in. Zoom is remembered; Reset Camera restores it.
- **Cinematic turn camera** — the 3D camera follows whoever is rolling: it pushes in on the character and dice tray, tracks them space by space (with a steps-left badge), and holds on the character, the building and a property panel while a thought bubble (…) shows the pending decision. The HUD line says what is being decided, whose input is needed, or just “Waiting for player” for private 1v1 choices. Upgrades elsewhere play in a small construction inset; card jumps and trips to Academic Hold get a brief transition; End Turn pulls back to the whole campus. **Board View / Resume Follow** (`V`) lets players look around mid-decision. Shots are derived from the saved game state, so Skip, switching views, and reloading all restore the same player, shot, bubble, and actions. With Reduce motion on, the camera holds a steady overhead view with the same cues.
- **Throw something (just for fun)** — tap another player's character (or piece in 2D), or press 🎯 / `G`, and a small menu pops up with a paper airplane, foam finger, water balloon, cream pie, foam darts, and a confetti popper. Every tap throws one more — up to 10 in a row (quick follow-ups play back fast), then a 30-second reload. The target staggers and glares, the thrower celebrates, and computer players sometimes throw a few back. Purely cosmetic: it never touches cash, deeds, turns, or the save; works in 2D and with Reduce motion.
- **Polish** — the title screen shows the 3D campus slowly turning (your saved game, or a sample campus); the wide board view is fitted to the screen; results open with a podium of the top three characters; dialogs and screens ease in, cash counts up or down, and keyboard hints hide on touch screens. Reduce motion keeps all of it still.
- **Balanced prices** — deed prices, base rents, taxes, fees, and card/challenge payouts follow a steady ladder around the board. Each set has its own Expansion rent curve (`GROUPS[g].mult` in `js/data.js`), tuned with about 3,200 simulated four-player computer games: about 98% of games finish, typically in ~38 rounds, and completing any set gives a 37–53% chance to win. Engineering Expansions cost $125 and Athletics $150; big rents round to $5 steps.
- **Property sets by college** — like countries and their cities, each academic set is a UH college and its buildings: Liberal Arts & Social Sciences (PGH, Agnes Arnold, McElhinney), Natural Sciences & Mathematics (Fleming, SR1, SEC), Cullen Engineering (Engineering Lecture Hall, Engineering Buildings 1 and 2), Bauer Business (Melcher, Cemo, CBB), and McGovern Arts (Wortham Theatre, Blaffer, Moores Opera House). Campus Living, Student Life, and Cougar Athletics are the cheapest and priciest sets. Prices and rents stay tied to board positions.
- **Toy-tray UI** — the panels beside the board match the island: a red top bar with a gold stripe, ink-outlined cards with solid offset shadows, a turn card headed in the current player's color, round pill tabs, and buttons that press down.
- **Campus island world** — the 3D board is a chunky toy game tray (rounded tiles on a red tray, gold rim, mown lawn) sitting on a little campus island: grass with trees, bushes and UH-colored flowers, a layered cliff, a sandy beach with rocks and a pier, and a bright sea that fades into the sky. Sailboats, a red-and-white hot-air balloon and soft clouds drift around it. Pure scenery — nothing there is clickable or affects play; Reduce motion holds it still. Original look (the style of casual mobile board games, not a copy of any).
- **One building per lot** — an unowned property shows only a FOR SALE sign; buying it raises the owner's flag, and the toy house that grows there has a roof in the owner's color (the set color stays on the tile).
- **Toy houses** — every campus building has a little house beside it that grows with each Expansion (cottage → second floor → side wing and balcony → wider with porch and trees) and becomes a mini mansion with a Landmark Upgrade, with squash-and-stretch pops (~0.7 s; mansion ~1.2 s with a cloud puff, gold stars, windows lighting up, and a flag wave). The new rent shows once the house settles; Skip and Reduce motion show the final model and rent at once.
- **Characters**: chunky chibi figures (big round heads, sparkly eyes, rosy cheeks, stubby limbs) with a squishy breathing idle, blinks, a bouncy waddle, and a spinning victory jump with happy squinting eyes; the cougar mascot has round ears, a pink nose, whisker dots and one goofy fang. Original designs, generated by `tools/build-models.mjs` (`cd tools && npm ci && node build-models.mjs`). Customize each player in setup (student or cougar mascot, skin/fur, hair, outfit, shoes, backpack, glasses, graduation cap). Looks are saved with the match.

The game saves to `localStorage` after every action, including challenge progress and private duel choices, so a reload never redraws a card, rerolls a shot, or pays twice. Animations are driven by game events but the saved state decides what the board shows.

## Files

| Path | Purpose |
| --- | --- |
| `js/data.js` | Board, groups, rents, card decks, challenge deck, character options, rule constants |
| `js/engine.js` | Pure rules engine: `dispatch(state, action)` → new state; seeded RNG stored in the state |
| `js/challenges.js` | The ten Cougar Challenge minigames + two quiz cards (pure, deterministic) |
| `js/bot.js` | Computer player decisions |
| `js/world3d.js` | 3D campus scene: board, buildings, flags, toy houses, characters, dice, cinematic camera director, turn cues, construction inset, animations |
| `js/scene.js` | 2D board pieces and dice |
| `js/ui.js`, `js/challenge-ui.js`, `js/art.js`, `js/sound.js` | Interface, challenge screens, illustrations, synthesized sound |
| `js/vendor/three.bundle.js` | Three.js 0.186.1 + addons, bundled as a classic script (generated) |
| `assets/models/*.glb`, `js/vendor/models.js` | Rigged characters with Idle, Walk, TossDice, PlantFlag, Build, Celebrate clips (generated; `models.js` embeds them for `file://`) |
| `tools/` | Build helpers: `npm install && npm run build` re-bundles Three.js and regenerates the models |
| `tests/engine.test.js` | Rules, challenge, and edge-case tests + hundreds of simulated games |

## Tests

```
node tests/engine.test.js
```
