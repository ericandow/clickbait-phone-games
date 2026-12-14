# Clickbait Phone Games

Original, ad-free takes on the casual puzzle games you see in mobile ads. Every game is a plain static HTML + JavaScript page: no build step, no network calls, no CDN assets. Open it once on your phone and it keeps working offline (a small service worker caches the files when the site is served over https, for example from GitHub Pages).

## Games

| Game | Folder | What it is |
| --- | --- | --- |
| Pickup Jam | `games/pickup-jam/` | Tap cars to drive them out of a jammed parking lot to a few loading bays, where anyone in the 5-person pickup zone can board a car of their colour. Full cars leave; fill every bay with the wrong colours and the curb jams. |
| Sand Jars | `games/sand-jars/` | Pour layers of coloured sand between jars. A jar seals itself when its 4 layers match; seal them all to win. |
| Bubble Reef | `games/bubble-reef/` | Tap fish out of floating bubbles. Each fish swims to a bowl that wants its kind (3 per bowl) or waits in a 5-slot tray; fill the tray and you lose. |
| Arrow Exit | `games/arrow-exit/` | Tap winding arrows to send them off the board head first. An arrow only gets out if its line to the edge is clear, so the order matters; bumping costs a heart. |
| Pixel Sift | `games/pixel-sift/` | A pixel picture made of falling sand sits above a sliding-block board. Drag a block into the board's top row and it drinks sand of its colour from the picture above; full blocks disappear. Clear the picture to win. |
| Harvest Hustle (prototype) | `games/harvest-hustle/` | Walk through crops to harvest them, sell them at your farm stand, spend the cash on upgrades and farmhands until the farm runs itself. |

## Playing

- On a computer: open `index.html` in a browser (double-clicking works), or serve the folder with any static server.
- On a phone: host the repo with GitHub Pages (Settings → Pages → deploy from `main`), open the page once, then use "Add to Home Screen". After that it runs with no connection.

## Pickup Jam details

- Levels are generated from the level number with a seeded random generator, so level 7 is always the same puzzle. They start at 5x5 with 5 colours and grow to 8x9 with 7. Cars are laid out in parallel rows that mostly face the same way, with some cross-wise blockers; from level 8 the lot is split into two zones with different row directions.
- Every level is built from a known solution: a valid exit order for the cars, and a passenger line that mixes several cars' passengers and is then stirred a few places (the 5-person pickup zone absorbs that). The generator replays the solution to confirm it wins, and rejects layouts that random tapping beats too often, so it keeps the hardest of several candidates. Lots start with 3 loading bays, then 4, then 5. `node tests/pickup-jam.test.js 300` checks the first 300 levels.
- `tests/pickup-jam.browser.js` plays a few levels by tapping in a headless phone-sized browser (needs Playwright).
- Each colour also has a symbol (circle, square, triangle…) for colour-blind play. 3 undos per level; progress is saved in the browser.

## Sand Jars details

- Each jar holds 4 layers. Tapping a jar picks it up; tapping another pours the whole top layer of one colour into it, as much as fits. Sand can go on any colour. A jar of 4 matching layers seals and is out of play.
- Levels are generated from the level number: 12 jars at level 1, two more per level up to 36 from level 13, with 5 to 10 colours (each colour fills one or more jars) and 2 or 3 empty jars.
- Every level is run through a built-in solver before it is shown, so it is always solvable; the solver's move count is the level's par (3 stars at or under par). The same solver powers the Hint button.
- `node tests/sand-jars.test.js 200` checks the first 200 levels; `tests/sand-jars.browser.js` plays levels 1 and 13 by tapping in a headless phone-sized browser.
- Each colour has a symbol for colour-blind play. Undo is unlimited but counts as a move.

## Bubble Reef details

- Bubbles hold stacks of fish layers; only the top layer can be tapped (tap anywhere in a bubble to take the nearest fish). A `+N` badge counts the hidden layers behind it.
- 2 to 4 bowls are open at once, each wanting 3 fish of one kind. A full bowl leaves and the next one in line arrives (the next four are shown), pulling matching fish out of the tray.
- Levels are generated from the level number: 18 fish and 3 kinds at level 1, growing to 108 fish and all 10 kinds by level 27. Every level is checked by a built-in solver before it is shown, and the same solver drives Hint.
- Bubbles float: a gentle upward lift, soft springy collisions and light damping let them drift up and settle, and they shift to fill the gap when one pops. The simulation stops itself once everything is nearly still (and always within 25 s), so nothing runs while the board is idle.
- All drawing is DOM + SVG, animated with CSS transitions and the Web Animations API.
- `node tests/bubble-reef.test.js 300` checks the first 300 levels plus the rules; `tests/bubble-reef.browser.js` plays levels 1 and 12 by tapping in a headless phone-sized browser and checks undo, hint and losing.

## Arrow Exit details

- Each arrow is a chain of grid cells that bends only at right angles. Tapping it sends it the way its head points, with the body following its own path, but only if every cell between the head and the edge is empty. Tapping a blocked arrow bumps it into the blocker and costs one of 3 hearts; hearts left at the end are the level's stars.
- Levels are generated from the level number: 5x7 at level 1, growing to 12x17. Arrows are placed one at a time and each new arrow's line to the edge must be clear of the arrows already placed, so releasing them in reverse order always works. The generator keeps the fullest board with the longest chain of dependencies out of 30 candidates.
- `node tests/arrow-exit.test.js 300` checks the first 300 levels plus the rules; `tests/arrow-exit.browser.js` clears levels 1 and 12 by tapping in a headless phone-sized browser and checks bumps and losing.

## Harvest Hustle details

- Drag anywhere on the screen for a floating joystick (arrow keys or WASD on a computer). Walking through ripe crops harvests them into your basket.
- Drop crops in the zone in front of the farm stand (one every 0.12 s). The stand sells one crop at a time onto the cash pile next to it; walk over the pile to pick the money up.
- Upgrade pads cost money: stand still on one for 0.6 s and the money then flows in over about 2 seconds. Stepping off stops it and keeps what you paid, so walking across a pad never buys anything by accident.
- Overgrown plots open after standing inside them (12 to 60 seconds). From the third plot on, the plot before it needs a farmhand first.
- Farmhands harvest their own plot into the barn; a hauler carries barn crops to the stand. You can also pick up barn crops yourself at the barn door.
- The farm keeps running for up to 30 minutes while the page is closed. Progress is saved in the browser.
- The goal is the $15,000 Blue Ribbon. `node tests/harvest-hustle.test.js` runs an autoplay bot through the whole game as a balance check (it wins in about 55 minutes of game time); `tests/harvest-hustle.browser.js` drives the joystick in a headless phone-sized browser.

## Adding a game

1. Create `games/<name>/index.html` (plus any JS files). Keep everything local to the folder.
2. Add a card for it in the root `index.html`.
3. List its files in `sw.js` and bump `CACHE` so it is available offline.

## Pixel Sift details

- The picture is a grid of sand grains, 8 grains wide per board column. Grains fall straight down, or slide diagonally like real sand, whenever there is room below.
- A block with any cell in the board's top row takes grains of its own colour from the bottom of the 8 picture columns above each of those cells (reaching up to 6 grains past stray specks of other colours). Each block holds exactly its share of its colour, and shows how full it is; at 100% it disappears.
- Blocks slide one cell at a time under your finger and stop at other blocks. Each drag is one move.
- Levels are generated from the level number: one of 8 original scenes (hills, sailboat, mushroom, flower, house, apple tree, desert, snowy night) with seeded variations, on a 5x4 board at level 1 growing to 7x7. A built-in greedy solver plays every level before it is shown, so each is solvable; its move count is par (3 stars at or under par). The same solver drives Hint.
- `node tests/pixel-sift.test.js 100` checks the first 100 levels plus a few rule checks; `tests/pixel-sift.browser.js` drags blocks through levels 1 and 12 in a headless phone-sized browser.
- The sand only animates while something is falling or being drunk; an idle board draws nothing.
