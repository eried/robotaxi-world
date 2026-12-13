// Turf rules: one round = you drive your drawn routes, then the rivals drive around your lines.
// Pure: playRound clones the previous state and never touches it.
import BALANCE from '../balance.json';
import { rngNext } from './rng';
import { Tile, type Cell } from './grid';
import { bfs, pathTo, clampRoute } from './paths';
import { buildCity, RECIPES, type CityMap, type CityRecipe } from './recipe';
import {
  COMPANIES, RIVALS, type Car, type CarKind, type Company, type Intent, type Rider, type RivalCar, type RivalId,
  type Routes, type Timeline, type TurfBalance, type TurfEvent, type TurfState,
} from './types';

export const TURF: TurfBalance = (BALANCE as unknown as { turf: TurfBalance }).turf;

export interface TurfCtx { map: CityMap; bal: TurfBalance; recipe: CityRecipe }

export function makeCtx(recipeId = 'osl', bal: TurfBalance = TURF): TurfCtx {
  const recipe = RECIPES[recipeId];
  if (!recipe) throw new Error(`no recipe ${recipeId}`);
  return { map: buildCity(recipe), bal, recipe };
}

const RIVAL_ORDER: Record<RivalId, number> = { checker: 0, lyfd: 1, yoober: 2 };

function rand(s: TurfState): number {
  const [v, n] = rngNext(s.rng);
  s.rng = n;
  return v;
}

export const fareOf = (bal: TurfBalance, r: Rider) => (r.group ? bal.fare.group : bal.fare.single);
export const seatsOf = (r: Rider) => (r.group ? 3 : 1);
export const zonesOwned = (s: TurfState, c: Company) => s.zones.filter((z) => z.owner === c).length;

/** Road cells where you can end a route to fill up: the depot, plus every zone you own. */
export function chargers(s: TurfState, ctx: TurfCtx): Cell[] {
  return ctx.map.zones.filter((_, i) => i === ctx.map.depot || s.zones[i].owner === 'you').map((z) => z.charger);
}

function occupied(s: TurfState): Set<Cell> {
  return new Set<Cell>([...s.cars.map((c) => c.at), ...s.rivals.map((r) => r.at)]);
}

function freeNear(s: TurfState, ctx: TurfCtx, cell: Cell): Cell {
  const occ = occupied(s);
  const b = bfs(ctx.map, cell);
  let best = cell, bd = Infinity;
  for (let c = 0; c < b.dist.length; c++) if (b.dist[c] >= 0 && !occ.has(c) && b.dist[c] < bd) { bd = b.dist[c]; best = c; }
  return best;
}

function addCar(s: TurfState, ctx: TurfCtx, kind: CarKind, at: Cell): Car {
  const spec = ctx.bal.cars[kind];
  const car: Car = { id: s.nextId++, kind, at: freeNear(s, ctx, at), battery: spec.battery, max: spec.battery, seats: spec.seats };
  s.cars.push(car);
  return car;
}

function spawnRider(s: TurfState, ctx: TurfCtx) {
  const { map, bal } = ctx;
  const total = map.zones.reduce((a, z) => a + z.weight, 0);
  let pick = rand(s) * total, zi = 0;
  for (; zi < map.zones.length - 1; zi++) { pick -= map.zones[zi].weight; if (pick < 0) break; }
  const taken = occupied(s);
  for (const r of s.riders) if (r.state === 'waiting') taken.add(r.at);
  const curbs = map.zones[zi].curbs.filter((c) => !taken.has(c));
  if (!curbs.length) return;
  const at = curbs[Math.floor(rand(s) * curbs.length)];
  const b = bfs(map, at);
  const allCurbs = new Set(map.zones.flatMap((z) => z.curbs));
  const dests: Cell[] = [];
  for (let c = 0; c < b.dist.length; c++) {
    if (b.dist[c] >= bal.spawn.minTrip && b.dist[c] <= bal.spawn.maxTrip && allCurbs.has(c)) dests.push(c);
  }
  if (!dests.length) return;
  const dest = dests[Math.floor(rand(s) * dests.length)];
  const group = s.round >= bal.spawn.groupFrom && rand(s) < bal.spawn.groupChance;
  s.riders.push({ id: s.nextId++, at, dest, zone: zi, group, patience: bal.patience, state: 'waiting', car: null });
}

const waiting = (s: TurfState) => s.riders.filter((r) => r.state === 'waiting');

/** Whether a rival sits this round out. Yoober cancels on a schedule. */
function cancels(ctx: TurfCtx, r: RivalCar): boolean {
  const every = ctx.bal.rivals[r.company].cancelEvery;
  return !!every && r.age % every === every - 1;
}

/** Picks a target among reachable riders. Each company has its own idea of a good fare. */
function chooseTarget(s: TurfState, ctx: TurfCtx, r: RivalCar, dist: Int16Array, claimed: Set<number>, vibes: boolean): Rider | null {
  // rivals work their own turf: a rider in a zone they lead counts as a few blocks closer
  const near = (x: Rider) => {
    const z = s.zones[x.zone];
    const leads = z.sat[r.company] > 0 && COMPANIES.every((c) => c === r.company || z.sat[c] < z.sat[r.company]);
    return dist[x.at] - (leads || z.owner === r.company ? ctx.bal.turfBias : 0);
  };
  const options = waiting(s).filter((x) => !claimed.has(x.id) && dist[x.at] >= 0).sort((a, b) => near(a) - near(b) || a.id - b.id);
  if (!options.length) return null;
  if (r.company === 'yoober') {
    // surge logic: the most money per minute of driving
    let best = options[0], bv = -1;
    for (const o of options) { const v = fareOf(ctx.bal, o) / (Math.max(0, near(o)) + 3); if (v > bv) { bv = v; best = o; } }
    return best;
  }
  if (r.company === 'lyfd' && vibes && options.length > 1) return options[rand(s) < 0.5 ? 0 : 1];
  return options[0];
}

/** Where each rival is heading this round, computed before you draw. Walls are not known yet. */
function computeIntents(s: TurfState, ctx: TurfCtx) {
  const claimed = new Set<number>();
  const order = [...s.rivals].sort((a, b) => RIVAL_ORDER[a.company] - RIVAL_ORDER[b.company] || a.id - b.id);
  for (const r of order) {
    const speed = ctx.bal.rivals[r.company].speed;
    if (cancels(ctx, r)) { r.intent = { target: null, path: [r.at], cancel: true }; r.route = [r.at]; continue; }
    // Checker & Sons drives from memory: no traffic, no lines, one route
    const others = r.company === 'checker' ? undefined : new Set([...occupied(s)].filter((c) => c !== r.at));
    const b = bfs(ctx.map, r.at, others);
    const t = chooseTarget(s, ctx, r, b.dist, claimed, true);
    if (!t) { r.intent = { target: null, path: [r.at], cancel: false }; r.route = [r.at]; continue; }
    claimed.add(t.id);
    const full = pathTo(b, t.at);
    r.route = full;
    r.intent = { target: t.id, path: full.slice(0, speed + 1), cancel: false };
  }
}

function startRound(s: TurfState, ctx: TurfCtx, events: TurfEvent[]) {
  const { bal, map } = ctx;
  s.round += 1;
  if (s.round > 1) {
    const extra = bal.regenPerZone * zonesOwned(s, 'you');
    for (const c of s.cars) c.battery = Math.min(c.max, c.battery + bal.regen + extra);
  }
  for (const id of RIVALS) {
    if (bal.rivals[id].from !== s.round) continue;
    const r: RivalCar = { id: s.nextId++, company: id, at: 0, intent: { target: null, path: [], cancel: false }, route: [], age: 0 };
    r.at = freeNear(s, ctx, map.rivalHomes[id]);
    s.rivals.push(r);
    events.push({ kind: 'arrive', rival: r.id, company: id });
  }
  const count = Math.min(bal.spawn.max, bal.spawn.base + Math.floor((s.round - 1) / bal.spawn.everyRounds));
  for (let i = 0; i < count; i++) spawnRider(s, ctx);
  computeIntents(s, ctx);
}

export function newMatch(ctx: TurfCtx, seed: number): TurfState {
  const s: TurfState = {
    round: 0, phase: 'plan', rng: (seed >>> 0) || 1, nextId: 1, cars: [], rivals: [], riders: [],
    zones: ctx.map.zones.map(() => ({ sat: { you: 0, checker: 0, lyfd: 0, yoober: 0 }, owner: null })),
    served: 0, stolen: 0, walked: 0, lostReason: null,
  };
  addCar(s, ctx, 'cab', ctx.map.zones[ctx.map.depot].charger);
  startRound(s, ctx, []);
  return s;
}

/** Cells your routes may not enter: rival cars are parked there. */
export const routeBlocked = (s: TurfState): Set<Cell> => new Set(s.rivals.map((r) => r.at));

export function playRound(prev: TurfState, routes: Routes, ctx: TurfCtx): { state: TurfState; timeline: Timeline } {
  const s = structuredClone(prev);
  const tl: Timeline = { drives: [], driveEvents: [], rivalMoves: [], endEvents: [], walls: [] };
  if (s.phase !== 'plan') return { state: s, timeline: tl };
  const { map, bal } = ctx;

  // ---- your turn: every car drives its route at the same time
  const blockedForYou = routeBlocked(s);
  for (const car of s.cars) tl.drives.push({ car: car.id, path: clampRoute(map, routes[car.id] ?? [car.at], car.at, car.battery, blockedForYou) });
  const walls = new Set<Cell>(tl.drives.flatMap((d) => d.path));
  tl.walls = [...walls];
  const steps = Math.max(...tl.drives.map((d) => d.path.length));
  for (let step = 1; step < steps; step++) {
    for (const d of tl.drives) {
      const car = s.cars.find((c) => c.id === d.car)!;
      if (step >= d.path.length) continue;
      car.at = d.path[step];
      car.battery -= 1;
      for (const r of s.riders.filter((x) => x.state === 'aboard' && x.car === car.id && x.dest === car.at)) {
        const value = fareOf(bal, r);
        s.zones[r.zone].sat.you += value;
        s.served++;
        s.riders = s.riders.filter((x) => x.id !== r.id);
        tl.driveEvents.push({ kind: 'deliver', car: car.id, rider: r.id, zone: r.zone, value, step });
      }
      const used = () => s.riders.filter((x) => x.car === car.id).reduce((a, x) => a + seatsOf(x), 0);
      for (const r of s.riders.filter((x) => x.state === 'waiting' && x.at === car.at).sort((a, b) => a.id - b.id)) {
        if (used() + seatsOf(r) > car.seats) continue;
        r.state = 'aboard';
        r.car = car.id;
        tl.driveEvents.push({ kind: 'pickup', car: car.id, rider: r.id, step });
      }
    }
  }
  const plugs = new Set(chargers(s, ctx));
  for (const d of tl.drives) {
    const car = s.cars.find((c) => c.id === d.car)!;
    if (plugs.has(car.at) && car.battery < car.max) {
      car.battery = car.max;
      tl.driveEvents.push({ kind: 'charge', car: car.id, step: d.path.length - 1 });
    }
  }

  // ---- their turn: your lines and your cars are walls
  const order = [...s.rivals].sort((a, b) => RIVAL_ORDER[a.company] - RIVAL_ORDER[b.company] || a.id - b.id);
  const claimed = new Set<number>();
  for (const r of order) {
    const speed = bal.rivals[r.company].speed;
    const events: TurfEvent[] = [];
    const path = [r.at];
    const blocked = new Set<Cell>([...walls, ...s.cars.map((c) => c.at), ...s.rivals.filter((o) => o.id !== r.id).map((o) => o.at)]);
    let target: Rider | null = null;
    if (r.intent.cancel) {
      events.push({ kind: 'cancel', rival: r.id, company: r.company });
    } else if (r.company === 'checker') {
      // follows the memorised route; anything in the way gets honked at
      target = s.riders.find((x) => x.id === r.intent.target && x.state === 'waiting') ?? null;
      if (target && !claimed.has(target.id)) {
        for (let k = 1; k <= speed && k < r.route.length; k++) {
          const next = r.route[k];
          if (blocked.has(next)) { events.push({ kind: 'honk', rival: r.id, company: r.company, at: next }); break; }
          path.push(next);
        }
      } else target = null;
    } else {
      const b = bfs(map, r.at, blocked);
      const kept = s.riders.find((x) => x.id === r.intent.target && x.state === 'waiting' && b.dist[x.at] >= 0 && !claimed.has(x.id));
      target = kept ?? chooseTarget(s, ctx, r, b.dist, claimed, false);
      if (!target) {
        if (waiting(s).length) events.push({ kind: 'stuck', rival: r.id, company: r.company });
      } else {
        path.push(...pathTo(b, target.at).slice(1, speed + 1));
      }
    }
    r.at = path[path.length - 1];
    if (target) {
      claimed.add(target.id);
      if (r.at === target.at) {
        const value = bal.rivals[r.company].steal * (target.group ? 2 : 1);
        s.zones[target.zone].sat[r.company] += value;
        s.stolen++;
        s.riders = s.riders.filter((x) => x.id !== target!.id);
        events.push({ kind: 'steal', rival: r.id, company: r.company, rider: target.id, zone: target.zone, value });
      }
    }
    tl.rivalMoves.push({ rival: r.id, path, events });
  }

  // ---- end of the round
  for (const r of waiting(s)) {
    r.patience -= 1;
    if (r.patience > 0) continue;
    s.riders = s.riders.filter((x) => x.id !== r.id);
    s.walked++;
    const z = s.zones[r.zone];
    z.sat.you = Math.max(0, z.sat.you - bal.walkPenalty);
    // nobody came, so they hailed whatever rival rules this street
    const hailed = [...RIVALS].sort((a, b) => z.sat[b] - z.sat[a] || RIVAL_ORDER[a] - RIVAL_ORDER[b])[0];
    z.sat[hailed] += bal.hailBonus;
    tl.endEvents.push({ kind: 'walked', rider: r.id, zone: r.zone, hailed });
  }
  s.zones.forEach((z, i) => {
    for (const c of COMPANIES) {
      const best = Math.max(...COMPANIES.filter((o) => o !== c).map((o) => z.sat[o]));
      if (z.owner !== c && z.sat[c] >= bal.conquerAt && z.sat[c] - best >= bal.conquerLead) {
        tl.endEvents.push({ kind: 'conquer', zone: i, company: c, from: z.owner });
        z.owner = c;
      }
    }
  });
  if (zonesOwned(s, 'you') >= 1 && !s.cars.some((c) => c.kind === 'van')) {
    const van = addCar(s, ctx, 'van', map.zones[map.depot].charger);
    tl.endEvents.push({ kind: 'unlock', car: van.id, carKind: 'van' });
  }
  const bully = RIVALS.find((id) => zonesOwned(s, id) >= bal.rivalZonesToLose);
  if (zonesOwned(s, 'you') >= bal.winZones) {
    s.phase = 'won';
    tl.endEvents.push({ kind: 'won' });
  } else if (bully) {
    s.phase = 'lost';
    s.lostReason = bully;
    tl.endEvents.push({ kind: 'lost', reason: bully });
  } else if (s.round >= bal.rounds) {
    s.phase = 'lost';
    s.lostReason = 'time';
    tl.endEvents.push({ kind: 'lost', reason: 'time' });
  } else {
    for (const r of s.rivals) r.age++;
    startRound(s, ctx, tl.endEvents);
  }
  return { state: s, timeline: tl };
}

export function starsFor(s: TurfState, bal: TurfBalance): number {
  if (s.phase !== 'won') return 0;
  return s.round <= bal.stars.three ? 3 : s.round <= bal.stars.two ? 2 : 1;
}

export const isRoad = (ctx: TurfCtx, c: Cell) => ctx.map.tiles[c] === Tile.Road;
export type { Intent };
