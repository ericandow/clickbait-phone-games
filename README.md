# Clickbait Phone Games

Original, ad-free takes on the casual puzzle games you see in mobile ads. Every game is a plain static HTML + JavaScript page: no build step, no network calls, no CDN assets. Open it once on your phone and it keeps working offline (a small service worker caches the files when the site is served over https, for example from GitHub Pages).

## Games

| Game | Folder | What it is |
| --- | --- | --- |
| Pickup Jam | `games/pickup-jam/` | Tap cars to drive them out of a jammed parking lot to a few loading bays, where colour-matched passengers board. Full cars leave; fill every bay with the wrong colours and the curb jams. |
| Sand Jars | `games/sand-jars/` | Pour layers of coloured sand between jars. A jar seals itself when its 4 layers match; seal them all to win. |

## Playing

- On a computer: open `index.html` in a browser (double-clicking works), or serve the folder with any static server.
- On a phone: host the repo with GitHub Pages (Settings → Pages → deploy from `main`), open the page once, then use "Add to Home Screen". After that it runs with no connection.

## Pickup Jam details

- Levels are generated from the level number with a seeded random generator, so level 7 is always the same puzzle. They start at 5x5 with 5 colours and grow to 8x9 with 7. Cars are laid out in parallel rows that mostly face the same way, with some cross-wise blockers; from level 8 the lot is split into two zones with different row directions.
- Every level is built backwards from a known solution: a valid exit order for the cars, and a passenger line that works with one bay to spare. `node tests/pickup-jam.test.js 300` checks the first 300 levels.
- `tests/pickup-jam.browser.js` plays a few levels by tapping in a headless phone-sized browser (needs Playwright).
- Each colour also has a symbol (circle, square, triangle…) for colour-blind play. 3 undos per level; progress is saved in the browser.

## Sand Jars details

- Each jar holds 4 layers. Tapping a jar picks it up; tapping another pours the whole top layer of one colour into it, as much as fits. Sand can go on any colour. A jar of 4 matching layers seals and is out of play.
- Levels are generated from the level number: 12 jars at level 1, two more per level up to 36 from level 13, with 5 to 10 colours (each colour fills one or more jars) and 2 or 3 empty jars.
- Every level is run through a built-in solver before it is shown, so it is always solvable; the solver's move count is the level's par (3 stars at or under par). The same solver powers the Hint button.
- `node tests/sand-jars.test.js 200` checks the first 200 levels; `tests/sand-jars.browser.js` plays levels 1 and 13 by tapping in a headless phone-sized browser.
- Each colour has a symbol for colour-blind play. Undo is unlimited but counts as a move.

## Adding a game

1. Create `games/<name>/index.html` (plus any JS files). Keep everything local to the folder.
2. Add a card for it in the root `index.html`.
3. List its files in `sw.js` and bump `CACHE` so it is available offline.
