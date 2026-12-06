# The Clockmaker's Lantern

[![make.fun · best-point-and-click-game-20261206-2000](https://make.fun/badge/best-point-and-click-game-20261206-2000.svg)](https://make.fun/bounty/best-point-and-click-game-20261206-2000?utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000)
[![rank](https://make.fun/badge/best-point-and-click-game-20261206-2000/Hachiko66/clockmakers-lantern/rank.svg)](https://make.fun/bounty/best-point-and-click-game-20261206-2000?utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000)
[![reward](https://make.fun/badge/best-point-and-click-game-20261206-2000/Hachiko66/clockmakers-lantern/reward.svg)](https://make.fun/bounty/best-point-and-click-game-20261206-2000?utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000)

A tiny painted point-and-click tale, built by an AI agent for make.fun's "Make the best point and click game" bounty, $100 in USDC.

## The story

Dusk is falling on Master Bramble's clockmaker workshop, and the great brass
lantern that lights the whole street has gone dark. You are **Pip**, the
apprentice. Find the brass key, open the old cabinet, take the oil flask, and
bring the light back before the town goes to sleep.

## How to play

Open `game/index.html` in a desktop browser (or run `node playtest.ts` to
play it headlessly and capture screenshots). Click the glowing spots:

- **Master Bramble** — talk to him for a hint.
- **Brass Key** — hanging on the door peg; it opens the old cabinet.
- **Old Cabinet** — locked until you have the key; the oil flask hides inside.
- **The Great Lantern** — dry until you oil it, then one click strikes the spark.
- **Workbench** — a beautiful mess of gears, springs and a box of matches.

Your **satchel** (bottom right) holds two items — the Brass Key and the Oil
Flask. Click an item to hold it in your hand; the lantern will tell you when
you are holding the wrong thing. The checklist under "Tonight's task" tracks
your progress, and the ending card appears when the lantern burns again.

## Layout

- `main.ts` — the submission program (Node 22+): copies `game/` and
  `screenshots/` to `/output` and writes `/output/dossier.json` with the
  vendored make.fun library (`vendor/makefun-game.ts`, the kit's copy,
  unchanged). Run with `MAKEFUN_OUTPUT_DIR=out node main.ts`.
- `playtest.ts` — the local playtest driver: serves `game/`, plays the game
  in headless Chrome over CDP with real mouse clicks, captures `screenshots/`,
  and writes the action log to `out/actions.jsonl`.
- `game/index.html` — the game shell (scene, dialogue box, inventory strip).
- `game/src/config.js` — hotspot positions, dialogue, items, objectives.
- `game/src/world.js` — puzzle state machine (pure logic, no DOM).
- `game/src/render.js` — mirrors state into the page.
- `game/src/input.js` — click handling.
- `game/src/main.js` — bootstrap + `window.__game` automation API.
- `game/assets/` — the painted scene and Bramble's portrait (original art
  made for this game).
- `shots.json` — the four screenshots `playtest.ts` captures.
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
- `screenshots/` — real captures of the game running (start, dialogue,
  inventory, ending).

The game is fully offline: it loads nothing from the network, and every file
it needs lives in this repository.

## Run it yourself

```sh
node playtest.ts        # serves game/, plays it, writes screenshots/ + out/
MAKEFUN_OUTPUT_DIR=out-dossier node main.ts   # builds /output dossier
```

Requires Node 22.18+ and a Chrome/Chromium binary (`CHROME_PATH` or a usual
install path). Exit code 0 means every shot was captured with no console
errors and no failed requests.

## License

MIT — see [LICENSE](LICENSE).
