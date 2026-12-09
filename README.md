# Robotaxi World

A one-finger incremental strategy game on a 3D globe. Start with one two-seat gold cab in a city you pick. Rides finish on their own and pay miles. Spend miles on vehicles, new cities and fleet skills until the whole world is autonomous.

Fan-made concept. Not affiliated with Tesla.

![Title screen](docs/screenshots/title.png)
![Playing on a 1920x1200 car screen](docs/screenshots/play-car.png)
![Street view](docs/screenshots/street-view.png)
![Cybercab- and Robovan-style models](docs/screenshots/vehicles.png)
<img src="docs/screenshots/play-phone.png" alt="Playing on a phone" width="260">

## Play

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run preview    # serve dist/
```

The build uses relative paths, so `dist/` runs from any folder: GitHub Pages, a subpath of a personal site, or a local file server.
`.github/workflows/deploy.yml` deploys `dist/` to GitHub Pages. It only runs when started by hand (`workflow_dispatch`).

## Controls

| Input | Action |
| --- | --- |
| Touch / mouse | Drag to spin the globe, pinch or scroll to zoom, tap a city to open it, tap a gold button to buy |
| Keyboard | Arrows jump between cities · Enter selects · Esc goes back · 1–4 buy Cybercab / Robovan / Semi / Optimus · U launches the selected city · Q / E switch tabs · M mutes |
| Gamepad | Left stick snaps between cities · A selects · B goes back · LB / RB switch tabs · D-pad moves through buttons · right stick spins the globe · triggers zoom · Start opens the menu |

## How it plays

- **Vehicles:** Cybercab (2 seats), Robovan (group rides, loves tourist and campus cities), Semi (freight, strong in ports) and Optimus (depot automation that boosts a whole city).
- **Cities:** 40 cities with traits: snow, hills, tourist, nightlife, port, campus. Every city you add boosts the whole network.
- **Skills:** miles driven in a condition teach that skill to every city. 8 skills: one per trait, plus Highway Merge (corridors) and Fleet Learning (everything). You can also pay to train them.
- **Corridors and continents:** owning every city on a corridor or a continent gives a bonus.
- **Codex:** cities with two traits hide a pair. Owning one reveals it and adds a permanent bonus.
- **Version 2.0:** after covering the world you can ship one new version: the fleet restarts and every mile counts triple. Skills and codex stay.
- No fail state, no timers, nothing decays.

## Project layout

| Path | What |
| --- | --- |
| `src/game/balance.json` | Every balance number |
| `src/game/rules.ts` | Game rules as pure functions (no DOM, no rendering) |
| `src/game/world.ts` | Cities, traits, corridors, skills, codex |
| `src/game/sim.ts` | Headless bots used by the economy tests |
| `src/render/` | three.js scene: globe, atmosphere, clouds, markers, fleet, particles, camera |
| `src/ui/`, `src/app.ts` | Panels, charts, HUD, input, saving |
| `src/audio/audio.ts` | Synthesised music and sound |
| `assets/` | Models (`assets/models/<name>.glb`, loaded by name, replaceable), HDRI, land data |
| `scripts/` | Model generator, balance fitting, licence check, sim report |

## Tests

```bash
npm test                 # Vitest: rule unit tests + 4-hour economy simulation (3 bots, 2 start cities)
npm run test:e2e         # Playwright: 3 minutes of scripted play at 1920x1200 and 390x844 (needs npm run build)
npm run licences         # every file in assets/ must have a row in CREDITS.md
npx tsx scripts/fit.ts 10 --write   # refit the city cost table to the target pacing
```

The economy test passes when every bot gets its second city within 60 s and its fifth within 5 minutes, covers the world in 3 to 4 hours, is never more than 30% faster than another bot, and never waits more than 60 s with nothing affordable.

## Quality tiers

Chosen automatically: **desktop** (2x pixel ratio, 4x MSAA, 2k shadows, full bloom), **car** (Tesla browser UA: 1x, 4x MSAA, half-resolution bloom), **phone** (FXAA, half-resolution bloom). The game drops a tier on its own if it stays under 38 fps. Force one with `?quality=desktop|car|phone`.

## Replacing models

Drop a GLB with the same name into `assets/models/` (`cab.glb`, `van.glb`, `semi.glb`, `optimus.glb`). Models face +X, sit on y = 0, and are about 1 unit per metre. Add a row to `CREDITS.md`.

## Credits and licence

Code: MIT (`LICENSE`). Assets: see `CREDITS.md`. Built with Claude Opus 5.5, three.js, Vite and TypeScript.
Set your handle in `src/config.ts` (`AUTHOR_HANDLE`) before publishing.
