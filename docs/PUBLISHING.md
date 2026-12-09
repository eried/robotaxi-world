# Publishing to itch.io

Releases are manual and gated. Nothing goes to itch.io on a push or merge.

1. You start the **Publish to itch.io** workflow by hand in GitHub Actions.
2. It runs every check: licences, unit tests, economy simulation, build, release gate, and the 3-minute Playwright play at both resolutions.
3. The publish job then **waits for your approval** in the `itch` environment.
4. Once approved, [butler](https://itch.io/docs/butler/) uploads `dist/` to the `html5` channel. Butler only sends what changed.

## One-time setup

### On itch.io
1. Go to *Dashboard → Create new project*.
2. Set **Kind of project** to **HTML**, and set the title and URL (for example `robotaxi-world`).
3. Save it as a **Draft** for now.
4. Go to *Account settings → API keys* and generate a key. This is `BUTLER_API_KEY`. Keep it secret and never commit it.

### On GitHub (repository → Settings)
1. Under *Secrets and variables → Actions → Secrets*, add `BUTLER_API_KEY`.
2. Under *Secrets and variables → Actions → Variables*, add:
   - `ITCH_USER`: your itch.io username
   - `ITCH_GAME`: the project URL name, for example `robotaxi-world`
3. Under *Environments → New environment*, name it `itch`, then:
   - Tick **Required reviewers** and add yourself. This is the approval step.
   - Optionally limit deployment branches to `main`.

### First push only
After the first successful run, open the project on itch.io and edit it:
- On the new `html5` upload, tick **This file will be played in the browser**.
- **Embed options:** 1280 × 800 viewport, tick **Mobile friendly** (landscape) and **Fullscreen button**, and leave **Automatically start on page load** unticked.
- Fill in the page using the copy below, upload screenshots from `docs/screenshots/`, and set the visibility to **Public** when ready.

Later pushes keep these settings.

## Release checklist

The workflow checks the first group itself. You check the second.

Automatic (`npm run release:check` and the test job):
- [ ] `dist/index.html` at the root, relative paths only, under 1000 files and 500 MB
- [ ] `AUTHOR_HANDLE` in `src/config.ts` is set (the release fails while it is `YOUR_HANDLE`)
- [ ] All assets credited in CREDITS.md
- [ ] Unit and economy tests pass
- [ ] 3-minute play at 1920×1200 and 390×844 with no console errors and under 15 MB first load

By you:
- [ ] REVIEW.md scores are 4+ (or you accept the current state)
- [ ] You played a build yourself (`npm run build && npm run preview`)
- [ ] Bump `version` in package.json
- [ ] Re-read the page text and the disclaimer

## Page copy (draft)

**Title:** Robotaxi World

**Short description:** Grow a gold robotaxi fleet from one two-seat cab to every city on Earth.

**Description:**
> Start with one gold two-seat robotaxi in a city of your choice. Every ride pays miles. Spend them on cabs, people movers, freight semis and helper robots, launch new cities, and train your fleet's skills in snow, hills, nightlife and more.
>
> Forty cities, six city traits, eight skills, trade corridors, continents to complete and a codex of hidden pairings. One finger is enough: no timers, no fail state, and nothing decays.
>
> Plays in the browser on desktop, phone and in-car screens. Touch, mouse, keyboard and gamepad.
>
> *Fan-made concept. Not affiliated with Tesla.* No Tesla logos or official models are used; every model is an original design made for this game.

**Genre:** Simulation / Strategy. **Tags:** incremental, idle, strategy, 3d, globe, cars, one-button.

## Before going public: names

The in-game names *Cybercab*, *Robovan*, *Optimus* and *Semi* are Tesla product names, used here in a fan-made concept. On a public store page, they and any use of "Tesla" in the title, tags or cover art can draw a trademark complaint. The safest public release renames the vehicles (for example "two-seat cab", "people mover", "freight semi", "helper bot"). That change is in `src/game/world.ts` (`VEHICLE_INFO`) and the vehicle-picker labels.
