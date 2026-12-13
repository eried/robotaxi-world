// Headless players for balance: idle draws nothing, random scribbles, greedy plans fares.
import { makeRng } from './rng';
import { roadNeighbours, type Cell } from './grid';
import { bfs, pathTo, type Bfs } from './paths';
import { chargers, fareOf, newMatch, playRound, routeBlocked, seatsOf, type TurfCtx } from './rules';
import type { Car, Rider, Routes, TurfState } from './types';

export type BotName = 'idle' | 'random' | 'greedy' | 'blocker';

export interface BotResult { won: boolean; rounds: number; zones: number; served: number; stolen: number; walked: number; lostReason: string | null }

function randomRoutes(s: TurfState, ctx: TurfCtx, rnd: () => number): Routes {
  const out: Routes = {};
  const blocked = routeBlocked(s);
  for (const car of s.cars) {
    const len = Math.floor(rnd() * (car.battery + 1));
    const path = [car.at];
    for (let i = 0; i < len; i++) {
      const cur = path[path.length - 1], back = path[path.length - 2];
      const opts = roadNeighbours(ctx.map, cur).filter((n) => n !== back && !blocked.has(n));
      if (!opts.length) break;
      path.push(opts[Math.floor(rnd() * opts.length)]);
    }
    out[car.id] = path;
  }
  return out;
}

/** How much a fare in a zone is worth to a player who wants to conquer it. */
function zoneWeight(s: TurfState, ctx: TurfCtx, zone: number): number {
  const z = s.zones[zone];
  if (z.owner === 'you') return 0.4;
  const best = Math.max(z.sat.checker, z.sat.lyfd, z.sat.yoober);
  const lead = z.sat.you - best;
  // zones that are close to flipping are worth the most
  return 1 + Math.max(0, Math.min(1, (z.sat.you + 3) / ctx.bal.conquerAt)) + (lead > 0 ? 0.3 : 0);
}

interface Plan { path: Cell[]; value: number; riders: number[] }

/** Best route for one car: deliver what it carries, pick up and drop one or two more, end on a charger when cheap. */
function planCar(s: TurfState, ctx: TurfCtx, car: Car, taken: Set<number>, blocked: Set<Cell>): Plan {
  const { map } = ctx;
  const cache = new Map<Cell, Bfs>();
  const from = (c: Cell) => { let b = cache.get(c); if (!b) { b = bfs(map, c, blocked); cache.set(c, b); } return b; };
  const aboard = s.riders.filter((r) => r.car === car.id);
  const pool = s.riders.filter((r) => r.state === 'waiting' && !taken.has(r.id)).filter((r) => seatsOf(r) <= car.seats);
  const plugs = chargers(s, ctx);
  type Stop = { cell: Cell; rider: Rider; drop: boolean };
  const candidates: Stop[][] = [[]];
  for (const a of aboard) candidates.push([{ cell: a.dest, rider: a, drop: true }]);
  for (const r of pool) {
    candidates.push([{ cell: r.at, rider: r, drop: false }, { cell: r.dest, rider: r, drop: true }]);
    for (const a of aboard) {
      candidates.push([{ cell: a.dest, rider: a, drop: true }, { cell: r.at, rider: r, drop: false }, { cell: r.dest, rider: r, drop: true }]);
      candidates.push([{ cell: r.at, rider: r, drop: false }, { cell: a.dest, rider: a, drop: true }, { cell: r.dest, rider: r, drop: true }]);
    }
    for (const q of pool) {
      if (q.id === r.id || seatsOf(r) + seatsOf(q) + aboard.reduce((n, x) => n + seatsOf(x), 0) > car.seats) continue;
      candidates.push([{ cell: r.at, rider: r, drop: false }, { cell: q.at, rider: q, drop: false }, { cell: r.dest, rider: r, drop: true }, { cell: q.dest, rider: q, drop: true }]);
    }
    candidates.push([{ cell: r.at, rider: r, drop: false }]);
  }
  let best: Plan = { path: [car.at], value: 0, riders: [] };
  for (const stops of candidates) {
    let path = [car.at], ok = true, value = 0;
    for (const st of stops) {
      const seg = pathTo(from(path[path.length - 1]), st.cell);
      if (!seg.length) { ok = false; break; }
      path = path.concat(seg.slice(1));
      if (path.length - 1 > car.battery) { ok = false; break; }
      const w = zoneWeight(s, ctx, st.rider.zone) * fareOf(ctx.bal, st.rider);
      value += st.drop ? w : 0.25 * w;
    }
    if (!ok) continue;
    // top up when it fits in the budget
    let left = car.battery - (path.length - 1);
    let tail: Cell[] = [];
    for (const p of plugs) {
      const seg = pathTo(from(path[path.length - 1]), p);
      if (seg.length && seg.length - 1 <= left && (!tail.length || seg.length < tail.length)) tail = seg;
    }
    if (tail.length && (left - (tail.length - 1) < 6 || car.battery < car.max / 2)) { path = path.concat(tail.slice(1)); value += 0.6; left -= tail.length - 1; }
    const score = value - path.length * 0.02;
    const bestScore = best.value - best.path.length * 0.02;
    if (score > bestScore) best = { path, value, riders: stops.map((x) => x.rider.id) };
  }
  // nothing worth doing: go and charge
  if (best.value <= 0 && car.battery < car.max) {
    for (const p of plugs) {
      const seg = pathTo(from(car.at), p);
      if (seg.length > 1 && seg.length - 1 <= car.battery) { best = { path: seg, value: 0.1, riders: [] }; break; }
    }
  }
  return best;
}

export function greedyRoutes(s: TurfState, ctx: TurfCtx): Routes {
  const out: Routes = {};
  const taken = new Set<number>();
  const blocked = routeBlocked(s);
  for (const car of [...s.cars].sort((a, b) => b.seats - a.seats)) {
    const plan = planCar(s, ctx, car, taken, blocked);
    plan.riders.forEach((id) => taken.add(id));
    out[car.id] = plan.path;
  }
  return out;
}

/** Greedy, then spends leftover battery cutting across the rival heading for the most valuable rider. */
export function blockerRoutes(s: TurfState, ctx: TurfCtx): Routes {
  const out = greedyRoutes(s, ctx);
  const blocked = routeBlocked(s);
  const used = new Set<Cell>();
  for (const car of s.cars) {
    const path = out[car.id] ?? [car.at];
    let left = car.battery - (path.length - 1);
    if (left < 2) continue;
    const end = path[path.length - 1];
    const b = bfs(ctx.map, end, blocked);
    // the cell just in front of each rival that is about to reach its target
    let best: Cell[] = [];
    for (const r of s.rivals) {
      if (r.intent.target === null || r.intent.path.length < 2) continue;
      const rider = s.riders.find((x) => x.id === r.intent.target);
      if (!rider || rider.state !== 'waiting') continue;
      const reaches = r.intent.path[r.intent.path.length - 1] === rider.at;
      if (!reaches) continue;
      for (const c of r.intent.path.slice(1)) {
        if (used.has(c)) continue;
        const seg = pathTo(b, c);
        if (seg.length > 1 && seg.length - 1 <= left && (!best.length || seg.length < best.length)) best = seg;
      }
    }
    if (best.length) { out[car.id] = path.concat(best.slice(1)); best.forEach((c) => used.add(c)); left -= best.length - 1; }
  }
  return out;
}

export function runBot(ctx: TurfCtx, bot: BotName, seed: number): BotResult {
  let s = newMatch(ctx, seed);
  const rnd = makeRng(seed * 7919 + 1);
  while (s.phase === 'plan') {
    const routes = bot === 'idle' ? {} : bot === 'random' ? randomRoutes(s, ctx, rnd) : bot === 'blocker' ? blockerRoutes(s, ctx) : greedyRoutes(s, ctx);
    s = playRound(s, routes, ctx).state;
  }
  return {
    won: s.phase === 'won', rounds: s.round, zones: s.zones.filter((z) => z.owner === 'you').length,
    served: s.served, stolen: s.stolen, walked: s.walked, lostReason: s.lostReason,
  };
}
