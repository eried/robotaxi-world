# Review log

Each round: build the top item, run every test, then a fresh reviewer (a subagent with no prior context) plays or inspects the build as a sceptical first-time player and as an art director. Scores are 1–5. Stop when every score is 4+ for two rounds in a row, or after 12 rounds.

## Backlog (highest first)

1. ~~You never see what you buy~~ (round 2: fleet swarm). Round 3: the night-side metro glow at every city drowns the fleet → dim unowned cities.
2. **Purchases are not decisions.** Skills all cost a flat 300, buttons show bare numbers, and the jump to city 5 is a wall. → Show "+X mi/s" on buy buttons, mark the best value, make skill costs grow, and smooth the city cost curve.
3. **Phone layout buries the game.** The panel covers about 60% of the screen and toasts stack over the HUD. → Compact one-line rows in a 40% sheet, one toast at a time, a HUD scrim.
4. **Street view looks like a debug grid.** → Extruded buildings, per-trait terrain and props, ride pins.
5. Smaller issues: the title tagline sits on the cloud highlight; HUD text washes out over clouds; the desktop panel covers the mute button; the first codex entry has no reveal moment; buy buttons have no clear affordable state or "mi" unit; the e2e title screenshot captures the loader.
6. Balance: starts from Tokyo cover the world in about 4.1–4.5 h, against about 3.0–3.5 h from other starts, because the bots finish fewer continent and corridor bonuses. The economy test (Austin and Oslo) passes.

---

## Round 1: smallest playable loop

**Built:** globe with day/night line, clouds, atmosphere and city lights; 40 cities, 4 vehicles (Cybercab- and Robovan-style models of our own), 6 traits, 8 skills, corridors, continents, codex and a version restart; panels and charts; synthesised audio; three quality tiers; street view; balance fitted to target pacing.

**Tests**

| Check | Result |
|---|---|
| Unit tests (rules) | 39/39 pass |
| Economy sim, 3 bots × 2 starts, 4 h | pass. Austin: city 2 at 20–29 s, city 5 at 121–139 s, world in 3.0–3.4 h, longest idle 27 s |
| Playwright, 1920x1200 | pass. Average 60 fps, 5th percentile 60, minimum 31; first load 2.9 MB; ready in 2.5 s; 0 console errors; 4 cities in 3 min |
| Playwright, 390x844 | pass. Average 60 fps, minimum 53; first load 3.2 MB; ready in 2.1 s; 0 console errors; 4 cities in 3 min |
| Licence check | 6/6 assets credited |

**Scores** (fresh reviewer)

| Area | Score | Evidence |
|---|---|---|
| First-minute clarity | 3 | The picker question, onboarding toasts and the "Next city in 10s · 34 mi" chip are clear. The first cab is a glowing dot, and price buttons are bare numbers. |
| Feel | 2 | 62 purchases in 3 minutes, all by tapping numbers in a list. Feedback is a faint "+26" float, and no vehicle appears in orbit view. |
| Depth | 3 | The systems exist, but every skill costs 300, and the jump from city 4 to city 5 (26.7K miles, about 3 minutes) feels like a wall. |
| Visual quality | 2 | The globe is good. Street view is a flat grid. The Robovan thumbnail reads as a gold bar and Optimus as a white cut-out. |
| Performance | 4 | About 60 fps, a 3 MB first load, no errors. One dip to 31 fps on the car profile. |
| Tone | 3 | Codex copy has character, and the palette is consistent. System messages are flat, and "Undiscovered" repeats 12 times. |

**Weakest screen:** street view. A commercial game would extrude a varied skyline per trait, put the real fleet on lanes with headlights, show ride pins and miles pop-ups, and frame it with a tilted camera.

**Three biggest problems**
1. You never see what you buy.
2. Purchases are not decisions.
3. The phone layout buries the game.

**Fix this round:** see Round 2.

---

## Round 2: make buying visible

**Built:**
- Orbit-level fleet swarm: one gold comet per vehicle circling its city, in lanes by type, with a flash when bought.
- A "+X mi/s" float on every purchase.
- Readable title tagline and HUD over bright clouds.
- The e2e test now captures the real title screen, not the loader.

**Tests**

| Check | Result |
|---|---|
| Unit and economy | 65/65 pass |
| Playwright, 1920x1200 | pass. Average 60 fps, minimum 57; 0 console errors; 4 cities in 3 min |
| Playwright, 390x844 | pass. Average 60 fps, minimum 54; 0 console errors; 4 cities in 3 min |
| Licence check | 6/6 |

One Vitest run straight after Playwright failed to start ("Cannot read properties of undefined (reading 'config')"). Run on its own, all 65 tests passed. This is a tooling flake, not a test change.

**Scores** (fresh reviewer, screenshots only)

| Area | Score | Evidence |
|---|---|---|
| First-minute clarity | 3 | The picker and the goal pill make the loop clear. Nothing explains traits, the progress bar under prices, or the codex. |
| Feel | 2 | On the night side the fleet is lost: unowned cities glow as brightly as owned ones (07-t120s, 08-t140s). The gain float sat behind the city label. |
| Depth | 2 | The codex unlocks just by owning a two-trait city, all 8 skills cost 300, and you never choose a route. |
| Visual quality | 2 | The globe and panels are competent. Clouds are a low-resolution smear. Street view is flat placeholder art. |
| Performance | 5 | 60 fps, a 2.9 MB load, ready in about 2.5 s, no errors. |
| Tone | 4 | Good copy, a consistent palette, a confident title. |

**Weakest screen:** street view (again).

**Three biggest problems**
1. Buying still has no clear result in the main view. The night-side metro glow drowns the fleet, so owned and unowned cities look alike.
2. Owned and unowned cities are hard to tell apart, and the phone layout breaks down: a 55% sheet, missing chips, toasts over the HUD.
3. Depth is labelled, not played: skills all cost the same, the codex is automatic, and there is no route choice.

**Fix this round:** see Round 3.

---

## Round 3: tell owned cities apart, rebuild the robotaxi models

**Built:**
- **Dimmer unowned cities:** the night-lights texture no longer paints a bright metro cluster at every game city, so only owned cities (gold markers and traffic) glow at night.
- **Larger fleet traffic:** bigger swarm dots, and the "+X mi/s" float now sits above the city label.
- **Duplicate toasts fixed:** the periodic skill check re-announced events a purchase had already reported.
- **Mute button:** no longer shows through the side panel on desktop.
- **New Cybercab and Robovan models:** after the user asked for closer likenesses, I searched for CC0 Cybercab and Robovan models and found none. Every result was paid, royalty-free with no-AI terms, or editorial-only. Both models are now generated as lofted hulls: smooth bodies swept through rounded cross-sections, still our own meshes with no logos.
  - Cybercab: teardrop plan, one dark canopy from a steep screen into a long fastback, full-width front and rear light bars, aero-covered wheels.
  - Robovan: a long capsule with a wraparound glass band, wraparound light lines and hidden wheels.
- **Street view:** vehicles are drawn 1.8× life size so they read. They are built only for cities near the camera (so the per-city cap rose from 10 to 30 on desktop) and hidden in orbit, where the swarm takes over.

**Tests**

| Check | Result |
|---|---|
| Unit and economy | 65/65 pass |
| Playwright, 1920x1200 | pass. Average 59 fps, 5th percentile 60, one 25 fps sample; 0 console errors |
| Playwright, 390x844 | pass. Average 60 fps, minimum 54; 0 console errors |
| Licence check | 6/6 |

The single low fps sample on the car profile did not repeat in the 5th percentile across two runs. Watch it.

![Vehicles](docs/screenshots/vehicles.png)

**Scores** (fresh reviewer, screenshots only)

| Area | Score | Evidence |
|---|---|---|
| First-minute clarity | 3 | The picker and goal pill are clear. Buy buttons are bare numbers, and the progress sliver is unexplained. |
| Feel | 2 | Frames 03–09 look almost identical at default zoom, and 24 cabs change nothing you can read. |
| Depth | 2 | Flat 300 skill prices at +3%, a passive codex with 12 identical "Undiscovered" cards, and "buy the cheapest" is optimal. |
| Visual quality | 3 | The title and globe look good. Street view is still flat tiles; vans cross roads and the Semi is half a block long. |
| Performance | 4 | 59 fps average, about 3 MB, no errors. One 25 fps minimum on the car profile. |
| Tone | 3 | Crisp codex copy, but flat dashboard labels elsewhere. |

**Note on the models:** the reviewer wanted "the Cybercab's sharp wedge". The sharp wedge is the Cybertruck; the Cybercab is a smooth teardrop coupe, so the shape stays.

**Three biggest problems**
1. You never see what you buy at the default zoom.
2. Choices don't matter: flat skill prices, a passive codex, no gain shown on buttons, skills offered for traits you don't own.
3. The phone layout smothers the game.

**Smaller issues:** the Stats legend overlaps the chart label; the goal ETA jumps backwards after a purchase; the "launch a new city" hint names no city; the e2e `loadBytes` metric was wrong (it raced its own response bodies).

**Fix this round:** see Round 4.

## Round 4

**Built**
- **Choices that matter:** every buy and train button shows its cost in miles and its exact +mi/s gain. Trait skills you can't use yet say "no effect yet", are disabled, and tell you which city type to buy. Each undiscovered codex pair shows one of its two traits as a hint.
- **See what you buy:** selecting a city flies to mid zoom (1.75) instead of staying in orbit.
- **Model gallery** (user request): six looks per vehicle, chosen in `tools/models.html` (Menu → Vehicle looks). Variant 1 is the original. Picks are stored in localStorage (`?cab=3`-style URL overrides also work), and only the chosen files load.
- **Test fix:** the e2e `loadBytes` now comes from resource timing, so it no longer races response bodies.

**Tests:** 65/65 unit + economy; licences 27/27; e2e pass on both profiles, 0 errors, load 2.9 MB.

| Profile | fps avg | 5th percentile | Min | Note |
|---|---|---|---|---|
| Car | 53 | 37 | 25 | Ran alongside the dev server and MCP browser |
| Phone | 60 | 60 | 54 | |

## Round 5

**Built** (problem 3 from round 3: the phone layout smothers the game)
- **One toast at a time:** messages queue and show one after another (at most four waiting) instead of stacking over the HUD. On phones they are one line, below the miles counter.
- **Phone sheet:** rests at 46% height with a grip to pull it taller.
- **Phone city panel:** a tighter header and a 2×2 vehicle grid, so all four vehicles and their buy buttons fit without scrolling.
- **Desktop:** unchanged.
- **Models:** the Robovan, Semi and Optimus were remade (streamliner van, glass-face semi, robot with a flush black face and no nose). The old models are kept as the "Previous" look.

**Tests:** 65/65 unit + economy; licences 27/27; e2e pass on both profiles, 0 errors, load 3.4 MB.

| Profile | fps avg | 5th percentile | Min |
|---|---|---|---|
| Car | 59 | 53 | 35 |
| Phone | 60 | 59 | 52 |

**Known flake:** Vitest sometimes fails to start ("reading 'config'") while a Vite dev server is rebuilding its dependency cache. No test fails; a rerun passes.

**Round 5 review** (fresh reviewer, screenshots only)

| Area | Score | Evidence |
|---|---|---|
| Clarity | 3 | Clean picker and goal pill. The first cab is never seen, and the "+mi/s" float is pinned in screen space. |
| Feel | 2 | Mid-zoom frames look alike; buying 22 cabs looks like buying 3. |
| Depth | 2 | Codex hints repeat; a 26.7K city wall; reads "Train" as flat 300 (it isn't: it grows with bought levels). |
| Visual | 3 | Good models and title. The globe is soft at play zoom; street view was flat tiles. |
| Performance | 4 | 59 fps, 3.4 MB, no errors. |
| Tone | 3 | Witty codex, boilerplate elsewhere, no satire in play. |

Weakest screen: the main play view at mid zoom. Three biggest problems:
1. You never see your fleet.
2. No decisions after two minutes (codex as planning tool, city wall).
3. The globe looks cheap at play zoom.

Smaller: phone grid clipped by the nav (confirmed, it measured 81 px against 76 budgeted); float text overlaps the goal pill; oversized phone mute button; donut wasted with one vehicle type.

## Round 6

**Built** (problem 1: see your fleet)
- **3D skylines in street view:** each owned city gets an instanced skyline on its blocks. A downtown core of towers, mid-rise around it, low blocks at the edge so traffic stays visible, tinted facades with lit windows. Buildings rise out of the ground as the camera comes down, and parks stay open. One draw call per city; phone and car tiers place fewer buildings.
- **Phone fix:** the sheet reserves the nav's real height (88 px) and rests at 48%, so the 2×2 grid's buy buttons are no longer clipped.

**Tests:** 65/65 unit + economy; licences 27/27; e2e pass, 0 errors.

| Profile | fps avg | 5th percentile | Min | Note |
|---|---|---|---|---|
| Car | 60 | 60 | 53 | Clean rerun. A first run sharing the GPU with a preview browser showed a 28 fps 5th percentile. |
| Phone | 60 | 59 | 53 | |

**Next:** fly closer on purchase so new vehicles are seen arriving; anchor gain floats to the city; codex as a planning tool.

## Round 7

**Built** (problem 1, continued, and the weakest screen: the mid-zoom play view)
- **Owned cities open as a close diorama** (camera distance 1.12): the city's skyline, its neighbours and the corridor beams fill the view instead of fog and dots. Unowned cities keep the wider browsing view.
- **Buying from orbit glides down** to that city, at most once every 25 s, so the new vehicle is seen arriving.
- **Skylines rise earlier** in the zoom, between distances 1.4 and 1.1.

**Tests:** 65/65 unit + economy; e2e pass, 0 errors.

| Profile | fps avg | 5th percentile | Min |
|---|---|---|---|
| Car | 60 | 60 | 43 |
| Phone | 60 | 55 | 44 |

**Known:** at diorama distance the panel button reads "Back to orbit" instead of "Street view". Pinch or scroll still reaches street level.

## Round 8

**Built** (user request: unclaimed land should not be empty, and cities should not look like circles)
- **Grey placeholder settlement on all land, generated, not stored** (`src/render/hinterland.ts`). Each grid cell on the globe hashes its own coordinates to decide whether it holds a plain grey box. The odds come from:
  - land (the Natural Earth mask) and a habitable-latitude factor,
  - a Gaussian falloff around all 40 game cities, bent by noise so suburbs spread in lobes,
  - a two-scale noise field for scattered towns, with whole empty regions.

  Only the area around the camera is generated, and it is redone when the camera moves or zooms. Capacity is 7000 on desktop, 4500 in the car and 2500 on phones. Unowned cities read as grey towns; owned ones are lit skylines fading into grey suburbs.
- **Coastlines respected everywhere:** skyline blocks, the road-grid decal (a per-city alpha mask) and vehicle loops all skip water. Tokyo no longer has towers in the bay.

**Tests:** 65/65 unit + economy; e2e pass, 0 errors.

| Profile | fps avg | 5th percentile | Min |
|---|---|---|---|
| Car | 59 | 55 | 32 |
| Phone | 60 | 57 | 47 |

## Round 9: house style

**Built** (user request: make it look less AI-made)
- **UI:** square corners everywhere, solid panels instead of frosted glass, a flat gold title with no glow, flat buttons and bars, monospace labels instead of wide-tracked caps, and no staggered fade-ins.
- **Copy** rewritten to read like the author's own READMEs: shorter, more direct, dry humour. The sparkles and three-part slogans are gone, and there are no em dashes anywhere.
- **Guard:** `tests/unit/style.test.ts` fails on em dashes, `border-radius`, `backdrop-filter` or sparkle glyphs.
- **Tooling:** the "config" Vitest error is still an intermittent startup flake (clearing the cache did not stop it). Rerun.

**Tests:** 69/69 unit; e2e pass, 0 errors. Car 60 avg / 60 p5, phone 60 / 57.

## Round 10: diorama lens

**Built** (user request: faint grey settlement, a diorama look with deep lens blur)
- **Tilt-shift lens** (`src/render/tiltshift.ts`): two separable gaussian passes after bloom. A thin sharp band runs through the focused city, the blur ramps up above and below it, and the far side blurs sooner, like a tilted lens. It is off from orbit and at full strength at diorama distance.
- **Grey settlement is faint now:** half see-through, lower, low contrast, and it sinks into the ground at the edge of the generated patch so there is no rim.

**Tests:** 69/69 unit; e2e pass, 0 errors. Car 60 avg / 60 p5 / 50 min, phone 60 / 60 / 48.

## Round 11: real terrain

**Built** (user request: the world looks too plain)
- **Real mountains** from Natural Earth's public-domain 1:50m shaded relief, baked by `scripts/bake-relief.py`:
  - `relief-4096.jpg` (desktop) and `relief-2048.jpg` (car and phone)
  - a 1024 px ruggedness map
- **Globe shader:** multiplies the relief into the land colour, tints rugged ground towards rock, and puts snow on the highest ridges. The Andes, Himalayas, Rockies, Alps and Zagros now read at every zoom.
- **Size:** about 570 KB extra; load is 3.8 MB in the car and 3.5 MB on the phone.

**Tests:** 69/69 unit; 30/30 licences; e2e pass, 0 errors.

| Profile | fps avg | 1% low | Min |
|---|---|---|---|
| Car | 59 | 44 | 31 |
| Phone | 60 | 59 | 48 |

## Round 12: Oslo tower defense

**Built** (user request: replace the idle game with something you actually play)
- **The match** (`src/game/td/`) is pure and seeded:
  - you build chargers on pads, and a cab only sees riders within 3 blocks of one
  - riders arrive in 5 waves
  - Old Yellow and Kerbside steal whoever waits too long
  - trust is your life bar
- **Oslo board:** 12x16 tiles with Oslo S, Aker Brygge and Frognerparken. It is drawn on the globe with a fixed diorama camera that fits around the HUD.
- **HUD:** top bar, bottom dock, fleet and rival rails on wide screens, pad sheet, pause, and a result screen with stars.
- **Removed:** the idle economy, skills, codex, corridors, charts, fleet swarm and the old balance keys.

**Bot bands** (`npm run sim`, 5 seeds):

| Bot | Result | Fares |
|---|---|---|
| Idle | loses in wave 3 | |
| Random | loses in wave 3 or 4 | 1.8k to 3.8k |
| Greedy | wins every seed, trust 14 to 19 | 5.4k to 6.1k |

**Fresh reviewer** (code review of 5d3a410..HEAD). Fixed:
- Held keys repeated in the city, so holding B bought cabs until the cash ran out and holding Esc flickered the pause. Now only the arrow keys repeat.
- Space and B acted while a button had focus or the pad sheet was open, which started the wave by accident. Now they are ignored then.
- A corrupt save (`levels: null`, stars above 3) left the board frozen with no result screen and broke the title. The save is now validated and clamped, and a save failure can no longer block the result.
- A lost run saved best fares and showed "Play Oslo again" with empty stars. Only cleared runs are saved now.
- Also fixed: hint timers are cleared on quit, fast-forward resets on pause, and a road tap that only closes the sheet no longer moves the gold cab.

**Tests:** 52/52 unit. The e2e builds a charger, plays wave 1 and turns the phone sideways; both screens pass with 0 errors.

| Profile | fps avg | Load |
|---|---|---|
| Car | 46 | 3.8 MB |
| Phone | 60 | 3.5 MB |

**Next:** abilities (Surge, Boost, Semi drop), the city art kit, the globe campaign, then Santiago, Tokyo, San Francisco and Berlin.

## Round 13: turf (full overhaul)

**Why:** the user found the tower defense boring because it played itself.

**Built:**
- Turn-based route drawing. Every cell costs battery, and your lines are walls on the rivals' turn.
- **Rivals:** Checker & Sons never reroutes and honks at you. Lyfd picks on vibes. Yoober chases surge fares and cancels every third round.
- **Zones:** six of them, won with rider satisfaction. Riders left waiting walk off to the leading rival.
- **Robovan:** unlocked by your first zone, carries groups.
- **Rival cars:** procedural box models (old checker sedan with a roof sign, low black car with an app strip, pink hatchback with a moustache).
- **HUD:** zone chips over the board, rival speech bubbles, car chips with battery, Undo and Drive.
- The old tower defense core and tests are gone.

**Bot bands** (`npm run sim`, 30 seeds):

| Bot | Result |
|---|---|
| Idle | 0 wins, mostly a rival takes 3 zones |
| Random | 0 wins |
| Greedy | 26/30 wins, average round 10.4 |
| Blocker | 24/30 wins, average round 9.8 (blocking is the route to three stars) |

**Found while playing:**
- Turning around on a rider undid the route. A U-turn now counts at riders and pins.
- A target marker and pins drew off the board because a vector was shared between position and rotation.
- Rider colours matched Lyfd pink and Checker yellow. Removed those.
- Toasts and bubbles survived a restart. They are cleared now.

**Tests:** 36 unit. The e2e plays a whole match by dragging routes. Both screens won (car in round 10 with 3 stars, phone in round 16) with 0 errors, and every dragged route matched.

| Profile | fps avg | Load |
|---|---|---|
| Car | 50 | 3.8 MB |
| Phone | 59 | 3.5 MB |
