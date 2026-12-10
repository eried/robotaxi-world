# Oslo Tower-Defense Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the idle game with a playable summer Oslo tower-defense match: 5 waves of riders, chargers on pads, Old Yellow and Kerbside rivals, tap-to-grab, gold cab, stars, on both target screens.

**Architecture:** A pure, deterministic match core in `src/game/td/` (grid, distance fields, fixed-step `step(prev, inputs, ctx) => next`), balanced by headless bots whose results are CI bands. A three.js `BoardView` renders a flat tile board on the globe at Oslo's tangent frame, seen by a fixed-pitch `CityCamera`; it reads match state only. A thin `CityMode` controller owns the loop, input and HUD. The idle economy is deleted at the end.

**Tech Stack:** TypeScript, Vite, three.js 0.187, Vitest 5, Playwright 1.65, WebAudio.

**Spec:** `docs/superpowers/specs/2026-12-09-tower-defense-redesign-design.md` (build-order steps 1 and 2, plus the Old Yellow/Kerbside part of step 3 needed for summer Oslo). Abilities (Surge, Boost, Semi drop), adaptive music layers, the city art kit, the globe campaign and other cities are later plans.

## Global Constraints

- All balance numbers in `src/game/balance.json` (new `td` section); rules are pure functions with no three.js imports.
- Only CC0 or public-domain assets, each row in CREDITS.md; `npm run licences` passes.
- Targets 1920x1200 (car, touch) and 390x844 (phone); touch, mouse, keyboard, gamepad.
- 60 fps target, 30 fps floor, first load under 15 MB.
- "Fan-made concept. Not affiliated with Tesla." stays on the title and in credits. No "satirical" anywhere.
- House style: no em dashes (U+2014) anywhere in src, docs, README; no `border-radius` or `backdrop-filter`; no gradient or glowing text; copy in the author's voice, short, first person, a bit imperative. `tests/unit/style.test.ts` must keep passing.
- Never weaken a test. Tests of deleted idle-economy code are removed together with that code and replaced by the bot bands below.
- Any panel or sheet is created when opened and removed when closed; no hidden empty shells.
- Commit messages end with the two attribution lines from the session (`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and the `Claude-Session:` link).
- Vitest has an intermittent "reading 'config'" / "no tests" glitch: rerun before treating it as a failure.

## Review Focus

1. A tap that lands on a rider at the moment it is picked up, lost or stolen: the stale input is ignored, no crash, no double fare. (Task 6 test `ignores stale tapRider`.)
2. Building on an occupied pad, a non-pad cell, or without enough cash: rejected, cash unchanged, event `rejected` emitted so the HUD can buzz. (Task 6 test `rejects bad builds`.)
3. A long frame (tab backgrounded, 5 s dt): the controller clamps to at most 0.25 s of sim per frame and auto-pauses on `visibilitychange`. (Task 9 test `clampSteps`.)
4. Every cab low at once with all stalls busy: cabs queue at the curb, nobody jitters between chargers, a cab that hits 0 stalls in place and is reported. (Task 4 test `queues when stalls are full`.)
5. Phone rotation or window resize mid-match: board refits, pads stay at least 56 CSS px apart on 390x844, taps still map to the right cell. (Task 8 test `fit keeps pads tappable`, Task 10 e2e resize step.)

---

## File Structure

| File | Responsibility |
|---|---|
| `src/game/td/rng.ts` | seeded RNG |
| `src/game/td/grid.ts` | tile types, map parsing, neighbours, BFS distance fields with cache |
| `src/game/td/recipe.ts` | recipe types, `buildCity(recipe, seed)` (override path) |
| `src/game/td/recipes/osl.json` | summer Oslo board, pads, hotspots, waves |
| `src/game/td/types.ts` | match state, input, event and balance types |
| `src/game/td/match.ts` | `newMatch`, `step`, stars |
| `src/game/td/agents.ts` | cab and rival movement, dispatch, charging (used by match.ts) |
| `src/game/td/bots.ts` | idle, greedy, random bots; `runBot`, `parFor` |
| `src/render/board.ts` | `BoardView`: tile meshes, pads, riders, cabs, rivals from state |
| `src/render/cityCamera.ts` | fixed-pitch diorama camera fitted to the board |
| `src/render/scene.ts` | add `enterCity` / `exitCity`, active-camera swap, tilt-shift band |
| `src/city/cityMode.ts` | loop, fixed-step accumulator, pause, result, input routing |
| `src/city/pick.ts` | pure hit-testing of riders, pads, road cells |
| `src/ui/hud.ts` | top bar, bottom bar, pad sheet, pause and result screens |
| `src/game/progress.ts` | best stars and fares per level, saved in localStorage |
| `src/audio/audio.ts` | add `pickup`, `lost`, `built`, `waveStart` sounds |
| `src/app.ts` | thin shell: title, credits, Oslo match; idle game removed |
| `tests/unit/td-*.test.ts` | unit and band tests |
| `tests/e2e/play.spec.ts` | rewritten e2e |

---

### Task 1: Grid and distance fields

**Files:**
- Create: `src/game/td/rng.ts`, `src/game/td/grid.ts`
- Test: `tests/unit/td-grid.test.ts`

**Interfaces:**
- Produces:
  - `makeRng(seed: number): () => number` (mulberry32, returns [0,1))
  - `const enum Tile { Road = 0, Block = 1, Water = 2, Park = 3, Lot = 4 }`
  - `type Cell = number` (index `y * w + x`)
  - `interface Grid { w: number; h: number; tiles: Uint8Array }`
  - `parseRows(rows: string[]): Grid` legend `.` road, `#` block, `~` water, `P` park, `L` lot; throws on ragged rows or unknown chars
  - `cellOf(g: Grid, x: number, y: number): Cell`, `xyOf(g: Grid, c: Cell): [number, number]`
  - `roadNeighbours(g: Grid, c: Cell): Cell[]` (4-connected, road only)
  - `distanceField(g: Grid, targets: Cell[]): Int16Array` BFS over road cells, `-1` unreachable
  - `class FieldCache { constructor(g: Grid); get(target: Cell): Int16Array }` memoised single-target fields
  - `nextStep(g: Grid, field: Int16Array, from: Cell): Cell` neighbour with the lowest distance, ties broken by lowest cell index; returns `from` when at target or unreachable

- [ ] **Step 1: Write failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { parseRows, distanceField, cellOf, nextStep, FieldCache } from '../../src/game/td/grid';
import { makeRng } from '../../src/game/td/rng';

const rows = ['....', '.##.', '....'];
describe('grid', () => {
  it('parses and rejects ragged rows', () => {
    const g = parseRows(rows);
    expect([g.w, g.h]).toEqual([4, 3]);
    expect(() => parseRows(['..', '...'])).toThrow();
    expect(() => parseRows(['.x'])).toThrow();
  });
  it('bfs distances go around blocks', () => {
    const g = parseRows(rows);
    const f = distanceField(g, [cellOf(g, 0, 0)]);
    expect(f[cellOf(g, 3, 2)]).toBe(5);
    expect(f[cellOf(g, 1, 1)]).toBe(-1);
  });
  it('nextStep walks downhill and stops at target', () => {
    const g = parseRows(rows);
    const t = cellOf(g, 0, 0);
    const f = new FieldCache(g).get(t);
    let c = cellOf(g, 3, 2), n = 0;
    while (c !== t && n++ < 20) c = nextStep(g, f, c);
    expect(c).toBe(t);
    expect(n).toBe(5);
  });
  it('rng is deterministic', () => {
    const a = makeRng(7), b = makeRng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/td-grid.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `rng.ts` and `grid.ts` with the signatures above. No three.js imports.
- [ ] **Step 4: Run** the same command. Expected: 4 passed.
- [ ] **Step 5: Commit** `git add src/game/td tests/unit/td-grid.test.ts && git commit` with message "TD core: grid, BFS fields, seeded rng" plus attribution.

---

### Task 2: Oslo recipe and buildCity

**Files:**
- Create: `src/game/td/recipe.ts`, `src/game/td/recipes/osl.json`
- Test: `tests/unit/td-recipe.test.ts`

**Interfaces:**
- Consumes: Task 1 `Grid`, `parseRows`, `distanceField`, `cellOf`.
- Produces:
  - `interface WaveSpec { duration: number; spawns: { hotspot: string; count: number; kind: 'commuter' | 'group' }[]; rivals: { company: RivalId; count: number }[] }`
  - `type RivalId = 'oldYellow' | 'kerbside'`
  - `interface CityRecipe { id: string; name: string; variant: 'base'; rows: string[]; pads: [number, number][]; startCharger: [number, number]; hotspots: { id: string; name: string; at: [number, number] }[]; waves: WaveSpec[] }`
  - `interface Hotspot { id: string; name: string; cell: Cell; curb: Cell }`
  - `interface CityMap extends Grid { id: string; name: string; pads: Cell[]; padCurb: Cell[]; hotspots: Hotspot[]; edges: Cell[]; startPad: number }` (`padCurb[i]` is the road cell where cabs stop for pad i; `edges` are road cells on the map border, where rivals enter; `startPad` is the index into `pads` of `startCharger`)
  - `buildCity(recipe: CityRecipe, seed: number): CityMap` (override path only; `seed` reserved for generated cities)
  - `export const RECIPES: Record<string, CityRecipe>` with `osl`

Oslo board: 12 columns by 16 rows. Fjord water across the bottom 2 to 3 rows with the harbour edge, an opera-like landmark block on the water, the station (`station`, "Oslo S") near the east, the harbour (`harbour`, "Aker Brygge") on the waterfront west, a park (`park`, "Frognerparken") north-west for the concert finale. 10 to 14 pads. Waves, summer Oslo, per the spec: 1 morning commute from the station, 2 lunch scattered (spread across all hotspots), 3 ferry arrival at the harbour with Kerbside joining, 4 evening rush, 5 midsummer concert at the park. Old Yellow appears from wave 1, Kerbside from wave 3. Counts are starting values; Task 7 tunes them.

- [ ] **Step 1: Write failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { buildCity, RECIPES } from '../../src/game/td/recipe';
import { distanceField, Tile } from '../../src/game/td/grid';

const m = buildCity(RECIPES.osl, 1);
describe('oslo board', () => {
  it('is 12x16 with 10 to 14 pads and 3 named hotspots', () => {
    expect([m.w, m.h]).toEqual([12, 16]);
    expect(m.pads.length).toBeGreaterThanOrEqual(10);
    expect(m.pads.length).toBeLessThanOrEqual(14);
    expect(m.hotspots.map((h) => h.id).sort()).toEqual(['harbour', 'park', 'station']);
  });
  it('pads are not road and each touches a road curb', () => {
    m.pads.forEach((p, i) => {
      expect(m.tiles[p]).not.toBe(Tile.Road);
      expect(m.tiles[m.padCurb[i]]).toBe(Tile.Road);
    });
  });
  it('every hotspot curb reaches every pad curb and an edge', () => {
    for (const h of m.hotspots) {
      const f = distanceField(m, [h.curb]);
      for (const c of m.padCurb) expect(f[c]).toBeGreaterThan(-1);
      expect(m.edges.some((e) => f[e] > -1)).toBe(true);
    }
  });
  it('has water on the bottom row and 5 waves', () => {
    expect([...m.tiles.slice((m.h - 1) * m.w)].every((t) => t === Tile.Water)).toBe(true);
    expect(RECIPES.osl.waves).toHaveLength(5);
  });
  it('start charger is one of the pads', () => {
    expect(m.startPad).toBeGreaterThanOrEqual(0);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/td-recipe.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `recipe.ts` and draw `osl.json`. `buildCity` throws if a pad or hotspot has no adjacent road.
- [ ] **Step 4: Run.** Expected: 5 passed.
- [ ] **Step 5: Commit** "TD core: Oslo recipe and buildCity".

---

### Task 3: Match state, waves, patience and trust

**Files:**
- Create: `src/game/td/types.ts`, `src/game/td/match.ts`
- Modify: `src/game/balance.json` (add `td` section, leave old keys until Task 11)
- Test: `tests/unit/td-match.test.ts`

**Interfaces:**
- Consumes: Task 2 `CityMap`, `CityRecipe`, `RECIPES`, `buildCity`; Task 1 `FieldCache`, `makeRng`.
- Produces (in `types.ts`):
  - `interface TdBalance { step: number; startCash: number; startCabs: number; trust: number; breakSeconds: number; patience: number; groupPatience: number; fareBase: number; farePerTile: number; priorityBonus: number; cab: { speed: number; drainEmpty: number; drainLoaded: number; low: number; chargeRate: number }; gold: { speed: number }; charger: { cost: number; stalls: number; ring: number; buildSeconds: number }; rivals: Record<RivalId, { speed: number; grabBelow: number; parks: boolean }>; fleetCap: number; cabCost: number; stars: { trust3: number } }`
  - `interface Rider { id: number; kind: 'commuter' | 'group'; size: number; curb: Cell; dest: Cell; patience: number; maxPatience: number; state: 'waiting' | 'riding' | 'done' | 'lost'; claimedBy: number | null; priority: boolean; hotspot: string }`
  - `interface Cab { id: number; gold: boolean; x: number; y: number; cell: Cell; battery: number; mode: 'idle' | 'toRider' | 'toDest' | 'toCharger' | 'charging' | 'queued' | 'stalled' | 'manual'; target: Cell; riderId: number | null; chargerId: number | null; everFlat: boolean }`
  - `interface RivalCar { id: number; company: RivalId; x: number; y: number; cell: Cell; mode: 'enter' | 'toRider' | 'toDest' | 'leave' | 'parked'; target: Cell; riderId: number | null }`
  - `interface Charger { id: number; pad: number; buildLeft: number; occupants: number[] }`
  - `type Input = { type: 'tapRider'; id: number } | { type: 'build'; pad: number } | { type: 'goldTo'; cell: Cell } | { type: 'buyCab' } | { type: 'startWave' }`
  - `type MatchEvent = { kind: 'pickup' | 'dropoff'; riderId: number; cabId: number; fare?: number; hotspot: string } | { kind: 'lost'; riderId: number; reason: 'timeout' } | { kind: 'stolen'; riderId: number; rival: RivalId; rivalId: number } | { kind: 'built'; pad: number } | { kind: 'rejected'; reason: string } | { kind: 'waveStart' | 'waveEnd'; wave: number } | { kind: 'flat'; cabId: number } | { kind: 'won' | 'failed' }`
  - `interface MatchState { t: number; phase: 'build' | 'wave' | 'won' | 'lost'; wave: number; phaseT: number; cash: number; fares: number; trust: number; cabs: Cab[]; riders: Rider[]; rivals: RivalCar[]; chargers: Charger[]; events: MatchEvent[]; nextId: number; rngState: number; pending: { at: number; hotspot: string; kind: 'commuter' | 'group' }[]; pendingRivals: { at: number; company: RivalId }[] }`
  - `interface MatchCtx { map: CityMap; recipe: CityRecipe; bal: TdBalance; fields: FieldCache }`
- Produces (in `match.ts`):
  - `makeCtx(recipeId: string): MatchCtx` (reads `balance.json` `td`)
  - `newMatch(ctx: MatchCtx, seed: number): MatchState` phase `build`, wave 0, cash `startCash`, trust `trust`, `startCabs` cabs plus the gold cab parked on curbs near the start pad, start charger already built
  - `step(prev: MatchState, inputs: Input[], ctx: MatchCtx): MatchState` advances `bal.step` seconds. Pure: `structuredClone(prev)` then mutate the copy. `events` holds only this step's events. RNG state lives in `rngState`.
  - `starsFor(s: MatchState, par: number, bal: TdBalance): 0 | 1 | 2 | 3` 0 lost; 1 won; 2 won and `fares >= par`; 3 that plus `trust >= bal.stars.trust3` (15) and no cab `everFlat`

Starting `td` values (Task 7 tunes): step 0.05, startCash 150, startCabs 3, trust 20, breakSeconds 15, patience 20, groupPatience 26, fareBase 10, farePerTile 2, priorityBonus 1.25, cab speed 2.5 tiles/s, drainEmpty 1.0, drainLoaded 1.5 (percent per tile), low 20, chargeRate 12 %/s, gold speed 3, charger cost 100 stalls 2 ring 3 (Manhattan tiles from the pad) buildSeconds 3, rivals oldYellow speed 1.6 grabBelow 0.5 parks false, kerbside speed 2.2 grabBelow 0.5 parks true, fleetCap 10, cabCost 120, stars.trust3 15.

Wave rules: on `startWave` or when the 15 s break runs out, the wave's spawns are scheduled evenly across `duration` with seeded jitter of up to 20 % of the gap; spawned riders appear at the hotspot's curb (commuters) or at a random curb within 2 tiles of it, with a random destination curb at least 4 tiles away. A rider's patience drains 1 per second while `waiting`; at 0 it is `lost`, trust minus 1, event `lost`. The wave ends when its time is up and no rider is `waiting` or `riding`; then phase `build`. After wave 5 ends: `won`. Trust 0 at any time: `lost`, event `failed`.

- [ ] **Step 1: Write failing tests** in `td-match.test.ts`:
  - `new match starts in build with one charger, gold cab and startCabs cabs` (expect `chargers.length` 1, `cabs.filter(c => c.gold).length` 1, `cabs.length` 1 + startCabs, cash 150, trust 20).
  - `step is pure` (deep-equal `prev` before and after `step`, `JSON.stringify` compare).
  - `same seed same run` (run 400 steps with `startWave` at step 0 for two matches with seed 3, `expect(a).toEqual(b)`).
  - `unattended rider times out and costs trust` (build a ctx, clear cabs from the state, force one rider via `startWave` and step `patience / step + 2` times; expect a `lost` event and trust 19).
  - `trust zero fails` (set trust to 1 on a state with one waiting rider at patience 0.01; step; expect phase `lost` and a `failed` event).
- [ ] **Step 2: Run** `npx vitest run tests/unit/td-match.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `types.ts`, the `td` balance section, and the wave, patience and trust parts of `match.ts` (cabs stay idle for now).
- [ ] **Step 4: Run.** Expected: 5 passed.
- [ ] **Step 5: Commit** "TD core: match state, waves, patience, trust".

---

### Task 4: Cabs, dispatch, battery and chargers

**Files:**
- Create: `src/game/td/agents.ts`
- Modify: `src/game/td/match.ts` (call `moveCabs`, `dispatch`, `charge` each step)
- Test: `tests/unit/td-cabs.test.ts`

**Interfaces:**
- Consumes: Task 3 types; Task 1 `FieldCache`, `nextStep`.
- Produces:
  - `inRing(map: CityMap, s: MatchState, bal: TdBalance, curb: Cell): boolean` true if Manhattan distance from any built charger's pad to `curb` is at most `bal.charger.ring`
  - `dispatch(s: MatchState, ctx: MatchCtx): void` every non-gold cab in `idle` with battery at least `low` takes the nearest (by BFS steps) unclaimed waiting rider that is `inRing`; priority riders first regardless of ring
  - `moveCabs(s: MatchState, ctx: MatchCtx): void` cabs move `speed * step` tiles along `nextStep`, x/y interpolated between cell centres; drain per tile entered (`drainEmpty` or `drainLoaded`); at the rider curb: pick up (event `pickup`), go to `dest`; at dest: event `dropoff`, `cash += fare`, `fares += fare`, fare = `(fareBase + farePerTile * BFS distance curb to dest) * (priority ? priorityBonus : 1) * size`. Below `low` and not carrying: go to the nearest charger with a free stall, else the nearest charger and `queued` at its curb. At 0: `stalled`, `everFlat = true`, event `flat`, stays put.
  - `charge(s: MatchState, ctx: MatchCtx): void` up to `stalls` occupants per built charger gain `chargeRate * step`; at 100 they leave and the next queued cab takes the stall
  - Gold cab: never drains; ignores rings; in `manual` it drives to its `goldTo` target and picks up any waiting rider whose curb it passes within 1 tile, then delivers and returns to `idle` (idle gold cab does nothing on its own)

- [ ] **Step 1: Write failing tests**:
  - `cab outside every ring ignores a rider` and `cab takes a rider inside the start ring`.
  - `pickup then dropoff pays fare base plus distance` (expect `fares` equals `10 + 2 * d` for a size-1 non-priority rider, `d` from `distanceField`).
  - `battery drains per tile and a low cab goes to charge then returns to idle at 100`.
  - `queues when stalls are full` (3 low cabs, 1 charger with 2 stalls: after enough steps exactly 2 `charging`, 1 `queued`, no cab changes target more than once while queued).
  - `flat cab stalls and is reported` (battery 0.1, far from chargers: event `flat`, mode `stalled`, `everFlat` true, position unchanged on the next step).
  - `gold cab never drains and picks up riders it passes`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/td-cabs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `agents.ts` and wire it into `step` in this order: apply inputs, spawn, dispatch, move, charge, patience, rivals (Task 5), phase checks.
- [ ] **Step 4: Run** cabs and match tests. Expected: all pass.
- [ ] **Step 5: Commit** "TD core: cabs, dispatch, battery, chargers".

---

### Task 5: Rivals

**Files:**
- Modify: `src/game/td/agents.ts` (add `moveRivals`), `src/game/td/match.ts`
- Test: `tests/unit/td-rivals.test.ts`

**Interfaces:**
- Produces: `moveRivals(s: MatchState, ctx: MatchCtx): void`. Rivals scheduled in `pendingRivals` across the wave enter at a seeded `edges` cell (`enter`). A rival without a rider targets the nearest waiting rider with `patience / maxPatience < grabBelow` that no cab of yours is heading to and that no other rival targets; its `target` is set the step it commits, so the view can draw the line. When it reaches the curb first: rider `lost` to the rival, trust minus 1, event `stolen`. Then it drives to the rider's dest and `leave`s via the nearest edge, despawning there. Kerbside with `parks: true`, when it has no target, parks on the curb of the nearest pad you own (mode `parked`), which blocks that curb for your cabs' pickups (riders on a parked curb cannot be picked up by you until it leaves); it leaves when it commits to a rider. Old Yellow never parks.

- [ ] **Step 1: Write failing tests**:
  - `rival grabs an impatient unclaimed rider and costs trust` (expect event `stolen`, rider `lost`, trust minus 1).
  - `rival ignores riders a cab of yours is heading to`.
  - `two rivals never target the same rider`.
  - `rival commits its target before moving` (the step a rival picks a rider, `target` equals the rider's curb).
  - `kerbside parks on your curb and blocks pickups there; old yellow never parks`.
  - `rivals leave the board after a drop` (rival count returns to 0 after enough steps with no riders).
- [ ] **Step 2: Run** `npx vitest run tests/unit/td-rivals.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** all `td-*` tests. Expected: pass.
- [ ] **Step 5: Commit** "TD core: Old Yellow and Kerbside rivals".

---

### Task 6: Player inputs and stars

**Files:**
- Modify: `src/game/td/match.ts`
- Test: `tests/unit/td-input.test.ts`

**Interfaces:** the `Input` union from Task 3.
- `tapRider`: if the rider is `waiting`, set `priority`, and the nearest cab that is `idle` or `toRider` on a non-priority rider and has battery at least `low` is reassigned to it (the old rider is unclaimed). Gold cab is not used by `tapRider`. Stale or unknown id: ignored, no event.
- `build`: pad index must be a pad with no charger and `cash >= charger.cost`; else event `rejected` with reason `'occupied' | 'cash' | 'not a pad'` and no change. On success cash minus cost, charger with `buildLeft = buildSeconds` (not usable and no ring until 0), event `built` when finished. Allowed in any phase except `won`/`lost`.
- `goldTo`: road cell only; gold cab mode `manual`, `target = cell`. Non-road: `rejected`.
- `buyCab`: only in `build` phase, `cash >= cabCost`, fleet below `fleetCap`; new cab at the start pad curb.
- `startWave`: only in `build` phase; starts the next wave now.

- [ ] **Step 1: Write failing tests**:
  - `tap makes a rider priority and steals the nearest free cab`.
  - `ignores stale tapRider` (tap a `done` rider and an unknown id: state equal apart from `t`, no events).
  - `rejects bad builds` (occupied pad, non-pad index, low cash: cash unchanged, one `rejected` event each).
  - `charger has no ring until built`.
  - `goldTo rejects water and accepts road`.
  - `buyCab only between waves and under the cap`.
  - `starsFor`: lost 0; won 1; won with fares at par 2; plus trust 15 and no flat cab 3; won, fares at par, trust 15 but one `everFlat` is 2.
- [ ] **Step 2: Run** `npx vitest run tests/unit/td-input.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** all `td-*`. Expected: pass.
- [ ] **Step 5: Commit** "TD core: inputs and stars".

---

### Task 7: Bots and balance bands

**Files:**
- Create: `src/game/td/bots.ts`, `scripts/bots.ts`
- Modify: `src/game/balance.json` (`td` tuning only), `package.json` (`"sim": "tsx scripts/bots.ts"`)
- Test: `tests/unit/td-bands.test.ts`

**Interfaces:**
- Produces:
  - `type BotName = 'idle' | 'greedy' | 'random'`
  - `interface BotResult { bot: BotName; seed: number; won: boolean; failedWave: number | null; fares: number; trust: number; anyFlat: boolean; actions: number }`
  - `runBot(bot: BotName, recipeId: string, seed: number): BotResult` runs `step` until `won`/`lost` or 20 game minutes
  - `parFor(recipeId: string): number` greedy fares on seed 1, memoised
- Bots:
  - idle: no inputs at all (lets break timers run out).
  - greedy: in each break, builds chargers on the pad whose ring covers the most spawn curbs of the next wave, while cash allows, then buys cabs with the rest; during waves, every 2 s taps the waiting rider with the lowest patience; sends the gold cab to the busiest hotspot curb at each wave start.
  - random: every 3 s one random legal input from the union, seeded.
- `scripts/bots.ts` prints one line per bot and seed: won, failedWave, fares, trust, actions.

- [ ] **Step 1: Write failing tests** (5 seeds: 1 to 5):

```ts
const seeds = [1, 2, 3, 4, 5];
it('idle bot fails summer Oslo by the end of wave 4 on every seed', () => {
  for (const s of seeds) { const r = runBot('idle', 'osl', s); expect(r.won).toBe(false); expect(r.failedWave!).toBeLessThanOrEqual(3); }
});
it('greedy bot clears summer Oslo on every seed', () => {
  for (const s of seeds) expect(runBot('greedy', 'osl', s).won).toBe(true);
});
it('random bot lands between idle and greedy on mean fares', () => {
  const mean = (b: BotName) => seeds.map((s) => runBot(b, 'osl', s).fares).reduce((a, x) => a + x) / seeds.length;
  const [i, r, g] = [mean('idle'), mean('random'), mean('greedy')];
  expect(r).toBeGreaterThan(i); expect(r).toBeLessThan(g);
});
it('greedy needs at least one meaningful action every 4 s of wave time', () => {
  const r = runBot('greedy', 'osl', 1);
  expect(r.actions).toBeGreaterThanOrEqual(Math.floor(waveSeconds('osl') / 4));
});
it('par is the greedy score and is stable', () => {
  expect(parFor('osl')).toBe(runBot('greedy', 'osl', 1).fares);
});
```

(`waveSeconds(recipeId)` is the sum of wave durations; export it from `bots.ts`. `failedWave` is 0-based, so `<= 3` means by the end of wave 4.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/td-bands.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the bots, then tune only `td` numbers in `balance.json` and wave counts in `osl.json` until the bands pass. Target, from the spec: with no input about 30 % of riders are lost by wave 4. Record the final `npm run sim` output in the commit message body.
- [ ] **Step 4: Run** all `td-*` tests. Expected: pass. Runtime of the band file under 60 s.
- [ ] **Step 5: Commit** "TD balance: bot bands for summer Oslo".

---

### Task 8: Board renderer and city camera

**Files:**
- Create: `src/render/board.ts`, `src/render/cityCamera.ts`
- Modify: `src/render/scene.ts`, `src/render/tiltshift.ts`
- Test: `tests/unit/td-camera.test.ts` (pure fit math only)

**Interfaces:**
- Consumes: `CityMap`, `MatchState`, `FlatModel` (`src/render/models.ts`), `latLonToVec3` (`src/render/geo.ts`).
- Produces:
  - `fitDistance(boardW: number, boardH: number, aspect: number, fovDeg: number, pitchDeg: number, margin: number): number` pure, in `cityCamera.ts`
  - `class CityCamera { camera: THREE.PerspectiveCamera; constructor(); frame(center: THREE.Vector3, up: THREE.Vector3, east: THREE.Vector3, boardW: number, boardH: number, aspect: number): void }` pitch 50 degrees, FOV 20 degrees, margin 0.08, near 0.0002
  - `const TILE = 0.002` world units per tile
  - `class BoardView { group: THREE.Group; constructor(map: CityMap, models: Record<VehicleType, FlatModel>); sync(prev: MatchState, next: MatchState, alpha: number, time: number): void; cellAt(ndcX: number, ndcY: number, camera: THREE.Camera): Cell; worldOf(c: Cell): THREE.Vector3; dispose(): void }`
  - `SceneApi` additions: `enterCity(view: BoardView, lat: number, lon: number): CityCamera`, `exitCity(): void`, `inCity: boolean`

Board look for this slice (the full art kit is a later plan): one merged mesh of flat-shaded boxes with vertex colours: roads `#2a2e36`, sidewalks as a light rim on blocks `#c9c2b4`, blocks as 1 to 3 storey boxes in ochre `#c8923a`, red plaster `#a8432f` and off-white `#e8e1d3` picked by a hash, pitched roof wedge on half of them, water `#2d5d7c`, park `#5f8f4e`. Pads: a crisp square outline (white, 2 px look, a thin ring mesh), filled teal `#3fb6a8` when a charger is built, with a small charger post box. Riders: instanced short boxes on the curb with a flat patience ring under them (instanced, colour from teal to red by patience fraction), groups show a number via a small canvas sprite. Cabs: instanced cab model (`models.cab`); gold cab tinted `#f2bd56`; rivals the cab model tinted Old Yellow `#d9b23a`, Kerbside `#7d6aa8`. A thin line from each rival to its `target` curb. Battery bar: a small instanced quad over each cab, red pixel blink below 20 %. The board group sits in Oslo's tangent frame on the globe at radius 1.0005, east and north aligned, so the globe shows around it. Everything is drawn from `sync` interpolating `prev` and `next` by `alpha`; the view keeps no motion of its own.

Scene changes: `enterCity` adds the group, hides markers, fleet, swarm and skyline for that city, switches the `RenderPass` camera to the city camera, and sets tilt-shift `band` to 0.32 and `ramp` 0.3 so the whole board is sharp and only the far edge blurs (add `setBand(band: number, ramp: number)` to the tilt-shift class). `exitCity` restores all of that and disposes the board. Resize calls `CityCamera.frame` again.

- [ ] **Step 1: Write failing tests**: `fitDistance` grows when aspect shrinks (portrait), grows with margin, and for a 12x16 board at TILE on 390x844 the projected tile size is at least 28 CSS px and the pad spacing at least 56 CSS px (`fit keeps pads tappable`: compute projected size from distance and FOV with `TILE * 2` for the closest pad pair in Oslo).
- [ ] **Step 2: Run** `npx vitest run tests/unit/td-camera.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `cityCamera.ts`, `board.ts`, scene and tilt-shift changes.
- [ ] **Step 4: Run** unit tests and `npx tsc --noEmit -p .`. Expected: pass, no type errors.
- [ ] **Step 5: Commit** "Render: Oslo board and diorama city camera".

---

### Task 9: City mode, HUD, input, audio, progress

**Files:**
- Create: `src/city/cityMode.ts`, `src/city/pick.ts`, `src/ui/hud.ts`, `src/game/progress.ts`
- Modify: `src/app.ts` (Play goes to Oslo), `src/audio/audio.ts`, `src/style.css`
- Test: `tests/unit/td-ui.test.ts` (pure parts)

**Interfaces:**
- Produces:
  - `clampSteps(accum: number, dt: number, step: number, maxSim = 0.25): { steps: number; accum: number }` pure
  - `pickAt(s: MatchState, map: CityMap, cell: Cell, cellFrac: [number, number], riderRadiusTiles = 0.8): { kind: 'rider'; id: number } | { kind: 'pad'; pad: number } | { kind: 'road'; cell: Cell } | { kind: 'none' }` pure; riders win over pads, pads over road
  - `interface Progress { levels: Record<string, { stars: number; bestFares: number }> }`, `loadProgress(): Progress`, `recordResult(p: Progress, levelKey: string, stars: number, fares: number): Progress` keeps the best of each, storage key `rw2.progress`
  - `class CityMode { constructor(app: { scene: SceneApi; audio: Audio; ui: HTMLElement }, recipeId: string); start(): void; frame(dt: number, time: number): void; pause(): void; resume(): void; destroy(): void; readonly state: MatchState; padScreen(pad: number): { x: number; y: number }; riderScreen(id: number): { x: number; y: number } | null }` (CSS px, for e2e)
  - `Audio` additions: `pickup(hotspotIndex: number)` (pentatonic note by hotspot), `lost()` (one soft falling note), `built()`, `waveStart()`
- HUD (`hud.ts`), all square and flat:
  - Top bar: pause button top-left, cash, `Wave 2/5`, trust as a number with a small bar.
  - Bottom bar during `build`: "Start wave" button with the break countdown, "Buy cab" with price, and a hold-to-fast-forward button bottom-right (3x while held, `build` phase only).
  - Pad sheet: created on tapping an empty pad, shows "Charger" with price and a confirm button; removed on confirm, cancel, or tapping elsewhere.
  - Pause screen: Resume, Restart, Quit to title, Sound, Credits (the credits list inline).
  - Result screen: "Oslo cleared." or "Oslo lost.", stars, fares, par, "Retry" and "Title".
  - Car layout at width 1200 px and up: the same pieces in left and right rails (fleet list with battery on the left; rivals and selected pad on the right). Phone: top bar and bottom bar only.
  - Copy, author voice: first wave hint "Tap riders. Your cabs go faster for them."; first break hint "Tap a pad to build a charger."; Kerbside arrival toast "Kerbside is here. Watch your curbs."; wave end names one thing: the hotspot with the most fares ("Ferry rush: +340").
- Input routing in `CityMode`: pointer and touch tap → `BoardView.cellAt` → `pickAt` → `tapRider` / pad sheet / `goldTo`. Keyboard: arrows move a highlighted cursor cell, Enter taps it, Space starts the wave, B buys a cab, Esc pauses. Gamepad: d-pad or left stick moves the cursor, A taps, X starts the wave, Start pauses. `visibilitychange` to hidden and window `blur` pause.
- Loop: `clampSteps` accumulator at `bal.step`; render with `alpha = accum / step`; events from each step drive audio and toasts.
- App: title Play → camera `flyTo` Oslo (existing, 1.4 s) → `scene.enterCity` → `CityMode.start()`. Quit → `exitCity`, title. `window.__rw` gains `city` (the active `CityMode` or null) for e2e.

- [ ] **Step 1: Write failing tests**: `clampSteps(0, 5, 0.05)` returns 5 steps max (0.25 s) and drops the rest; `clampSteps(0.04, 0.02, 0.05)` returns 1 step with accum about 0.01; `pickAt` prefers a rider within 0.8 tiles over a pad on the same cell; `recordResult` keeps the higher stars and higher fares independently.
- [ ] **Step 2: Run** `npx vitest run tests/unit/td-ui.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** everything above.
- [ ] **Step 4: Run** unit tests, `npx tsc --noEmit -p .`, then `npm run dev` and play summer Oslo once by hand in the browser at 390x844 and 1920x1200: build a charger, tap riders, move the gold cab, finish or lose, retry.
- [ ] **Step 5: Commit** "City mode: HUD, input, audio, progress, Play goes to Oslo".

---

### Task 10: E2E rewrite

**Files:**
- Modify: `tests/e2e/play.spec.ts`

Keep the existing harness parts: console error capture, load bytes at ready, fps sampling, screenshots every 20 s into `test-results/e2e/<project>`, 3 minutes of play.

- [ ] **Step 1: Rewrite the test** with these checks, at both projects:
  - Boot: after the title shows, no visible element with class `panel`, `sheet` or `screen` other than the title has empty text (`boot has no empty panel`).
  - Credits: tap `#credits`, expect a heading with text "Credits" in the viewport, tap `#credits-back`, title is back.
  - Play: tap `#play`, wait for `window.__rw.city` to be non-null and `state.phase === 'build'`.
  - Build: read a free pad from `__rw.city`, tap its screen position (exposed by `__rw.city.padScreen(i)`), confirm in the sheet, expect `state.chargers.length === 2` within 5 s.
  - Start wave, then for the rest of the 3 minutes every 1.5 s tap the screen position of the waiting rider with the lowest patience (`__rw.city.riderScreen(id)`).
  - Survive wave 1: `state.wave >= 1` and phase not `lost` when wave 1 ends.
  - Resize step (phone project only): set viewport to 844x390 and back mid-wave, then a pad tap still opens the sheet.
  - Report fps avg, 1 % low and min; assert avg at least 30 and load at ready under 15 MB; zero console errors.
- [ ] **Step 2: Run** `npm run build && npx playwright test`. Expected: 2 passed, numbers printed.
- [ ] **Step 3: Commit** "E2E: play summer Oslo at both sizes".

---

### Task 11: Remove the idle game

**Files:**
- Delete: `src/game/rules.ts`, `src/game/sim.ts`, `src/ui/charts.ts`, `src/render/swarm.ts`, `src/render/fleet.ts`, `scripts/fit.ts`, `scripts/timeline.ts`, `scripts/sim.ts`, `tests/unit/economy.test.ts`, `tests/unit/rules.test.ts`
- Modify: `src/game/world.ts` (keep `City`, `CITIES`, `CITY_BY_ID`, `CITY_INDEX`, `Trait`, `TRAIT_INFO`, `VehicleType`, `VEHICLES`, `VEHICLE_INFO` with blurbs rewritten to the new roles; remove skills, codex, corridors, continents logic not used by the globe), `src/render/markers.ts` (no corridor arcs), `src/render/scene.ts` (no `syncWorld`, no fleet or swarm), `src/app.ts` (no picker, tabs, panels, idle loop, restart, welcome back), `src/game/balance.json` (only `td`), `package.json` (description "A fan-made robotaxi tower-defense game on a 3D globe.", keywords), `README.md` (author voice, how to play the new game), `REVIEW.md` (new round entry), `CREDITS.md` if anything changed.

- [ ] **Step 1: Delete and trim** the files above until `npx tsc --noEmit -p .` is clean.
- [ ] **Step 2: Run** `npm run check` (licences, vitest, build). Expected: all pass, only `td-*` and `style` test files remain.
- [ ] **Step 3: Run** `npx playwright test`. Expected: 2 passed, 0 console errors, fps and load reported.
- [ ] **Step 4: Fresh review round** per the project loop: a fresh subagent plays both sizes from screenshots and scores clarity, feel, depth, visual, performance, tone; record scores and the top problem in `REVIEW.md`.
- [ ] **Step 5: Commit** "Round 12: summer Oslo tower defense replaces the idle game".
