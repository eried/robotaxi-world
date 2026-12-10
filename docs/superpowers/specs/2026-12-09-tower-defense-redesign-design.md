# Robotaxi World 2: tower-defense redesign

Status: approved (author: "you decide all"). Date: 2026-12-09.

## Why

The author likes the concept, the globe, the graphics and the music. The author does not like the gameplay: the current game is an idle/incremental where you mostly wait. The new game must be interactive: you are doing something in a city, then another city asks for you. The author does not like how cities look today (flat road decal plus boxes). Skills go.

Success: a player in Oslo is making a decision every few seconds, loses riders if they stop touching the screen, and after a city wants to go to the next one.

## Goals

- A tower-defense match inside a city: chargers are the towers, riders are the waves, rival robotaxi fleets compete for the same riders.
- A campaign on the globe: each city is a level with 1 to 3 stars; stars unlock vehicles and chargers; cleared cities call you back with a twist.
- Cities that look good up close: a readable miniature city per location, Oslo first and hand-made.
- Keep: globe with terrain, tilt-shift look, vehicle models, procedural music, house style, both target screens, all input types.

## Non-goals

- No idle income, no offline earnings, no prestige restart, no skills, no codex, no corridors-as-bonuses.
- No free-roam driving. No real street data (OSM).
- No 40 hand-made maps. Only Oslo plus 2 or 3 launch cities are hand-made; the rest come from recipes.

## Anti-goals (fails even if it works)

- Waiting is a winning strategy. If a do-nothing player can clear a city, it is the idle game again.
- Frantic micro-tapping on a 390 px phone. Target about one meaningful action every 2 to 4 seconds at peak.
- Losses you can't explain. Every lost rider shows why (which rival, or which cab was charging).
- Heavy juice that breaks the calm diorama look (stacked shake, bloom flashes, glow text).
- "Satirical" on every screen. It's "fan-made".

## Constraints (unchanged from the project)

- TypeScript, Vite, three.js. Static site, MIT, GitHub Pages workflow on manual dispatch.
- Only CC0 or public-domain assets, each row in CREDITS.md; licence check stays.
- 1920x1200 in-car Chromium (touch) and 390x844 phone. Touch, mouse, keyboard, gamepad.
- 60 fps target, 30 fps floor, first load under 15 MB.
- All balance numbers in `src/game/balance.json`; game rules are pure functions with no three.js.
- "Fan-made concept. Not affiliated with Tesla." No Tesla logos or official models. Vehicle names stay (author decision).
- House style: no em dashes, square flat UI, no frosted blur, no gradient or glowing text, copy in the author's voice (first person, short, a bit imperative, dry). The style test stays and must pass.
- Never weaken a test.

## Approaches considered

1. **Campaign (picked by the author).** Each city is a replayable level with stars. Stars unlock things. Cleared cities call you back with remixes. Easiest to balance, fits short phone and car sessions.
2. **Season runs.** A 30 minute run juggling up to 3 calling cities, held cities on autopilot, rivals take neglected ones. More tension, but hard to balance and drifts toward idle play. Rejected.
3. **Two live cities at once, swap between them.** Most frantic, bad on a phone. Dropped early.

## The city match

### Board

- A city is a tile grid, about 12x16 tiles (portrait-friendly; the car screen shows the same board with side rails). Tile types: road, sidewalk, block (buildings), lot, park, water, landmark.
- Cabs move on a lane graph derived from road tiles. Pathfinding uses precomputed BFS distance fields per destination tile, not per-agent A*. Agent cap about 60 dynamic units on screen.
- **Charger pads**: 8 to 14 fixed curbside slots per city. You can only build on pads. Pads are at least 56 CSS px on the phone at the default zoom.
- **Hotspots**: 3 or 4 landmark spawners per city (station, harbour/ferry, stadium, airport edge). Riders also trickle from building doors.

### Riders (the waves)

- A rider appears on a curb with a patience ring (default 20 s). Served riders pay a fare (base + distance), lost riders cost 1 trust.
- Types, introduced over the campaign:
  - Commuter: common, short patience, short fare.
  - Group (3 to 6): one pin with a number. Cybercab needs several trips; Robovan takes them in one.
  - Tourist with luggage: patient, pays well, needs Robovan or a cab with space.
  - VIP: gold ring, big fare, short timer.
  - Night rider (night levels only): wanders off the pin.
- Signals: pins pulse to the music beat; an impatient pin turns red and plays a soft sour note.

### Your fleet and chargers (the towers)

- You start a city with the gold cab plus a few Cybercabs (default 3), some cash, and one charger already built on the pad next to the main hotspot (Oslo: the station). That ring is the only coverage until you build more.
- Battery: cabs drain per tile driven (more with a rider). Below 20 % they stop taking pickups and drive to the nearest charger with a free stall. At 0 they stall in the lane.
- **Coverage**: a charger has a range ring (in tiles). Cabs only auto-accept riders that start inside some ring you own. The rings are your "range", like tower range. Riders outside all rings are left to rivals unless you act.
- Charger types (unlocked by stars):
  - Charger: cheap, 2 stalls, medium ring.
  - Supercharger: expensive, 4 stalls, fast, smaller ring.
  - Wireless pad: placed on a road segment, tops up any of your cabs driving over it, no ring.
  - Solar canopy: no running cost, slow, only works during day levels.
- Chargers can be upgraded during a match (3 tiers: faster, more stalls, bigger ring). Building takes 3 s, so mid-wave building is allowed but tense.
- Later (builder's call when to add): an "open" toggle that lets rivals use a charger and pay you a fee. A rival sitting in your stall is not hunting your riders, so it works like a slowing tower.

### Rivals (the opponent)

- Rival fleets use the same roads and the same battery rules as you, run as pure functions with seeded RNG. Every rival shows its target with a thin line before it commits. No hidden cheating.
- Default rival behaviour: grab riders whose patience is under 50 % and that no cab of yours is heading to.
- Roster (fictitious names, flat colour each, no logos). Each has one visible gimmick:
  - **Old Yellow**: slow human-driven taxis. Tutorial rival in Oslo wave 1 to 2.
  - **Kerbside**: cheap and everywhere, parks on pickup curbs and blocks them.
  - **Detour Labs**: fast but takes the long way; its riders arrive late.
  - **Nimbus Rides**: very careful, crawls in snow and stops for pigeons; strong on patience waves.
  - **Blitz**: poacher, targets riders already assigned to you if your cab is more than 3 s away.
  - **Fjordride**: Oslo boss, great in snow, smug about it.
- Districts show market share. This is display and scoring, not a second economy.

### What the player does during a wave

- **Tap a rider** (big hit area, clusters count as one): pins them as priority, nearest free cab goes now and the fare gets a bonus. This beats auto-dispatch.
- **Gold cab (hero)**: tap a destination and it drives there; it picks up anything within 1 tile on the way and never needs charging.
- **Build or upgrade** on pads, mid-wave allowed.
- **Abilities**, max 3 visible at once, on cooldowns:
  - Surge: tap an area; riders there stop losing patience for 6 to 8 s and rivals ignore them.
  - Boost: tap a cab; it runs 1.5x for 5 s.
  - Semi drop (unlocked): a Semi drives a lane and tops up every cab it passes.
- **Long-press a cab**: send it to charge now.
- **Hold fast-forward** between waves.

Auto-dispatch is deliberately greedy and a bit dumb. Tuning target: with no input, about 30 % of riders are lost by wave 4 and the city is failed.

### Waves, win and lose

- 5 waves of about 40 to 50 s, with 15 s build breaks. Shape per level. Summer Oslo (tutorial): morning commute from the station, lunch scattered, ferry arrival at the harbour, evening rush, midsummer concert finale. Rival: Old Yellow, then Kerbside from wave 3. Winter Oslo (remix, later): same board with snow, a snowstorm finale and Fjordride as the boss.
- Trust: start at 20. A rider lost to a rival costs 1, and so does a rider who gives up waiting. Rivals are the enemy, not a score drain. Trust 0 fails the city.
- Clear wave 5 to win. Stars:
  - 1 star: clear the city.
  - 2 stars: beat par. Score is total fares earned in the match (cash in, before spending). Par is the greedy bot's score on that level, computed by the sim.
  - 3 stars: clear with trust at 15 or more and no cab ever reaching 0 %.
- Results are stored per level. A level is a city plus a variant (base, winter, concert, port strike, cruise ship), each with its own 1 to 3 stars and its own bot band.
- Cash is per match only and does not carry over. Only stars and unlocks persist.

## The campaign on the globe

- The globe is the level map. Start in Oslo (summer, no snow), as the tutorial.
- Unlocking: cities open by total stars, grouped into 5 new regions of 8 cities. Regions are hand-picked in balance.json and ordered along the sunset sweep going west from Oslo (Europe, Americas, Pacific and Asia, South Asia and Middle East, Africa). They do not follow the old continent ids. Each region introduces one new thing (a rider type, a trait, a vehicle or a charger). A stuck player can replay old cities for stars.
- Star thresholds unlock (values in balance.json, builder tunes with bots): Robovan, Supercharger, Wireless pad, Semi drop, Optimus, Solar canopy.
- **City calls**: up to 3 calls are shown at once as pins on the globe. A call is either the next unlocked city or a remix of a cleared one (winter Oslo, concert night, port strike, cruise ship) worth a bonus star. Calls are telegraphed one level ahead as a faint pulse.
- **Chase the sunset**: calls come from cities near the evening side of the day/night line. The sun direction is a constant today; it becomes campaign state. The line advances one step (about 15 degrees west) each time you finish a level, win or lose. Calls are picked from unlocked levels nearest the evening side; if none is within range, the nearest unlocked one is called anyway (unlocks beat the sunset rule). As you play, calls sweep west. This explains why a city calls (its rush hour) and makes the next call predictable. Night-side cities get night riders.
- After a win: the camera pulls up from the city to the globe and the next call pings, so the player sees where to go next.

### Vehicles

- Cybercab: basic unit, fast, 2 seats, cheap.
- Robovan: crowd clearer, 8 seats, slow, charges at half speed on a normal Charger and full speed on a Supercharger. Strong at ports, stadiums, campuses; wasteful for single riders.
- Semi: support. Used as the Semi drop ability (a mobile charger on a lane).
- Optimus: a placed unit on a pad. Stands at a corner, slows patience loss of riders around it and wins ties against rivals.
- Buy vehicles between waves with match cash, up to a fleet cap (default 10).

### Traits

Traits are modifier rows in balance.json. Each must change what you build, not just scale a number.

- Snow: battery drain x1.5, roads slower. Winter remixes.
- Port: ferry or cruise ship group bursts at the harbour.
- Nightlife: night riders, double fares.
- Tourist and campus: groups and luggage.
- Hills: range penalty on some lanes.

## How cities look

- **Architect's-model diorama**: flat-shaded low poly, vertex colours only, square hard-edged shapes. A modular kit (roads, curbs, crosswalks, buildings in a few footprints and heights, roof variants, trees, charger, bench).
- Each city has a palette row. Oslo: ochre and red plaster, pitched roofs, snow caps in winter, cold fjord blue, the opera-like sloped block on the water, harbour with ferries. Tokyo: white and grey slabs with small lit signs at night. LA: low beige blocks and palms.
- Baked ambient occlusion: per-vertex in the kit, plus one blurred footprint AO layer under each city. Night turns window emissive on.
- Kit source: CC0 packs (Kenney City Kit, Quaternius) recoloured through the palette, or own simple meshes. All rows in CREDITS.md.
- Readability rules beat looks: dark roads, light sidewalks, crisp square pad outlines, riders always visible (drawn with an outline through walls), cap building height on the camera side, fade buildings between the camera and units.
- City generation is a pure function `buildCity(recipe, seed)` in src/game. Each city has a small JSON recipe: grid style (strict grid, dense alleys, irregular European), water edge, 1 to 3 landmark stamps, hotspots, trait list, and an optional full tile override. There is one code path: Oslo and the 2 or 3 launch cities use the override (hand-drawn tile rows in the recipe), the other cities are generated from the style fields. Step 1 needs only the override path.
- Each city is built as a flat local plate in metres, then placed in the globe's tangent frame. Only one city is alive at a time; dispose on leave.

### Transition

Keep the glide down from orbit. Near the ground, tiles rise from the centre outwards (one shader uniform). Camera ends at a fixed pitch (about 50 degrees) with a narrow FOV (about 20 degrees) so it reads as a diorama. Tilt-shift band widens during play so the whole board is sharp; blur turns off while placing. Leaving reverses it.

## Controls and screens

- City camera is fixed per city, framed so the board fits a portrait phone. Pinch, wheel or triggers toggle between overview and close. No free pan during a wave.
- Build: tap a pad, a small sheet offers 2 or 3 options with prices, tap again to confirm. Drag-to-place snaps to the nearest pad. Gamepad: d-pad hops pad to pad, A opens, A confirms, B cancels. Keyboard: arrows or Tab, Enter, Esc.
- HUD, phone: top bar with pause, cash, wave, trust; board in the middle; bottom thumb zone with ability buttons, build options and fast-forward.
- HUD, car: same board in the centre, left rail (fleet, abilities), right rail (rivals, selected pad info), top bar. Size the board in world units and the HUD in CSS px separately.
- Pause is always top-left. Auto-pause on visibility change and blur. Pause menu: Resume, Globe, Sound, Credits.
- Any panel is created when opened and removed when closed. No hidden empty shells.
- Globe screen: city pins with stars, active calls, region progress, a Play button for the selected city.

## Audio

- Keep the procedural WebAudio and the C major pentatonic.
- Wave intensity drives up to 4 layers that crossfade (pads, root pulse, ticks, arpeggio).
- Pickup chimes are quantised to the next 8th note and pitched by the hotspot they came from, so a good wave sounds like a tune. A lost rider is a single soft falling note.
- High rival share shifts the chord loop to A-rooted chords (same notes, darker).
- Each city call plays that city's 3-note motif. Oslo theme: slower tempo, longer reverb, an open-fifth drone, snow noise bed.
- Keep levels modest for a car speaker.

## Tone

- "Fan-made" on the title and footer. No "satirical".
- Copy in the author's voice, very rare, under about 8 words. Humour lives in rival behaviour more than in text. Examples: "Oslo. One cab. Go.", "Tap riders.", "Berlin is asking for you.", "Kerbside is here. Watch your curbs."
- End of wave names one good decision the player made ("Surge on the ferry: +340").

## Code shape

- Keep: globe, earth, camera, tiltshift, particles, geo, models, audio (add hooks), core/*, credits, style test, Playwright config at both sizes, licence check, CITIES lat/lon list.
- Delete: idle economy (rules.ts, sim.ts and their tests), skills, codex, corridors, prestige, charts, swarm, hinterland can stay as globe dressing if cheap.
- New pure modules in src/game: `city.ts` (grid, lane graph, distance fields, `buildCity`), `match.ts` (fixed-step `tick(state, dt, input)` for riders, cabs, rivals, chargers, abilities), `campaign.ts` (stars, unlocks, calls, sunset), `recipes/` (city JSON).
- Render reads state only: the renderer never invents motion that is not in the sim.
- app.ts becomes a thin shell with modes: title, globe, city, result.

## Tests

- Unit tests for every rule in match.ts and campaign.ts.
- Bot bands per city, as the balance contract (replaces the 3-bot economy sim):
  - do-nothing bot (no taps, no builds, no abilities) fails by the end of wave 4,
  - greedy bot (places chargers on the hottest pads, taps the oldest rider) clears the city, and its score is par,
  - random bot lands in between.
  CI fails if a city leaves its band, or is unbeatable with the kit available at its unlock point.
- buildCity tests: every hotspot reaches every pad; pad count and spacing within bounds.
- Playwright at 1920x1200 and 390x844: title, Credits opens a screen with a heading in view, globe, enter Oslo, place a charger, survive wave 1, fps and load size. A boot test asserts no visible empty panel.
- Style test and licence check unchanged.

## Build order

1. Pure match core for Oslo on a hand-written grid, plus bots and bands. No rendering.
2. Render Oslo board with simple boxes, cab models, tap-to-build, riders, HUD, result screen. E2E at both sizes.
3. Abilities, rivals roster (Old Yellow, then Kerbside), adaptive music hooks.
4. Oslo art pass with the city kit, transition from the globe.
5. Campaign: globe screen, stars, unlocks, calls with sunset, 2 or 3 more launch cities.
6. Recipes for the remaining cities, more rivals, remixes, Robovan/Semi/Optimus.

Each step ends playable with green tests, and goes through the existing round loop (self-test, fresh review, fix the biggest problem, commit).

## Calls made by Claude (not decided by the author)

- 5 waves, trust 20, stars rules, per-match cash.
- Fixed pads instead of free placement.
- Rival roster and names.
- Sunset-driven calls.
- Art direction (architect's model, vertex colours, palette per city).
- Grid size and agent caps.
- Which code is deleted.

- Score is fares; one charger pre-built at the start; do-nothing contract is wave 4; regions follow the sunset; the line moves per level; Robovan charges slower on normal chargers; levels are city plus variant; summer Oslo has no snow.

## Left to the builder

- All numbers (starting values in balance.json, tuned with bot bands).
- Exact kit pieces and which CC0 pack, as long as the licence check passes.
- Order of rival and trait introduction after Oslo.
- When to add the "open charger" idea.
