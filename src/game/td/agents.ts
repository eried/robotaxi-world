// Cab and rival movement, dispatch and charging. Mutates the state copy made by step().

import { nextStep, xyOf, Tile, type Cell } from './grid';
import { rngNext } from './rng';
import type { Cab, Charger, MatchCtx, MatchState, Mover, RivalCar, Rider } from './types';

export function rand(s: MatchState): number {
  const [v, n] = rngNext(s.rngState);
  s.rngState = n;
  return v;
}

export function manhattan(ctx: MatchCtx, a: Cell, b: Cell): number {
  const [ax, ay] = xyOf(ctx.map, a), [bx, by] = xyOf(ctx.map, b);
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/** BFS steps between two road cells, or a large number when unreachable. */
export function steps(ctx: MatchCtx, from: Cell, to: Cell): number {
  const d = ctx.fields.get(to)[from];
  return d < 0 ? 1e6 : d;
}

export const built = (c: Charger) => c.buildLeft <= 0;

export function inRing(s: MatchState, ctx: MatchCtx, curb: Cell): boolean {
  return s.chargers.some((c) => built(c) && manhattan(ctx, ctx.map.pads[c.pad], curb) <= ctx.bal.charger.ring);
}

/** Curbs where a parked rival blocks your pickups. */
export function blockedCurbs(s: MatchState): Set<Cell> {
  return new Set(s.rivals.filter((r) => r.mode === 'parked').map((r) => r.cell));
}

export function placeMover(ctx: MatchCtx, m: Mover) {
  const [ax, ay] = xyOf(ctx.map, m.cell), [bx, by] = xyOf(ctx.map, m.next);
  m.x = ax + (bx - ax) * m.prog;
  m.y = ay + (by - ay) * m.prog;
}

/** Moves along the distance field to m.target. Calls onEnter for each tile entered. Returns true when at target. */
export function move(ctx: MatchCtx, m: Mover, speed: number, onEnter: (c: Cell) => boolean): boolean {
  let budget = speed * ctx.bal.step;
  const field = ctx.fields.get(m.target);
  while (budget > 0) {
    if (m.cell === m.target && m.prog === 0) break;
    if (m.next === m.cell) {
      m.next = nextStep(ctx.map, field, m.cell);
      if (m.next === m.cell) break;
    }
    m.prog += budget;
    if (m.prog >= 1) {
      budget = m.prog - 1;
      m.prog = 0;
      m.cell = m.next;
      if (!onEnter(m.cell)) { m.next = m.cell; break; }
      m.next = m.cell;
      // re-plan from the new tile next loop
    } else budget = 0;
  }
  placeMover(ctx, m);
  return m.cell === m.target && m.prog === 0;
}

export function riderById(s: MatchState, id: number | null): Rider | undefined {
  return id === null ? undefined : s.riders.find((r) => r.id === id);
}

function releaseRider(s: MatchState, cab: Cab) {
  const r = riderById(s, cab.riderId);
  if (r && r.claimedBy === cab.id && r.state === 'waiting') r.claimedBy = null;
  cab.riderId = null;
}

export function assign(s: MatchState, cab: Cab, r: Rider) {
  releaseRider(s, cab);
  r.claimedBy = cab.id;
  cab.riderId = r.id;
  cab.mode = 'toRider';
  cab.target = r.curb;
}

function cabsHeadingTo(s: MatchState, ch: Charger) {
  return s.cabs.filter((c) => c.chargerId === ch.id).length;
}

function sendToCharge(s: MatchState, ctx: MatchCtx, cab: Cab) {
  const ready = s.chargers.filter(built);
  if (!ready.length) { cab.mode = 'idle'; return; }
  const dist = (ch: Charger) => steps(ctx, cab.cell, ctx.map.padCurb[ch.pad]);
  const free = ready.filter((ch) => cabsHeadingTo(s, ch) < ctx.bal.charger.stalls);
  const pool = free.length ? free : ready;
  const ch = pool.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  cab.mode = 'toCharger';
  cab.chargerId = ch.id;
  cab.target = ctx.map.padCurb[ch.pad];
}

/** Battery a trip needs: to the rider, the ride, then to the nearest built charger, plus a small reserve. */
export function tripCost(s: MatchState, ctx: MatchCtx, cab: Cab, r: Rider): number {
  const { drainEmpty, drainLoaded } = ctx.bal.cab;
  const back = Math.min(...s.chargers.filter(built).map((c) => steps(ctx, r.dest, ctx.map.padCurb[c.pad])), 1e6);
  return drainEmpty * steps(ctx, cab.cell, r.curb) + drainLoaded * steps(ctx, r.curb, r.dest) + drainEmpty * (back >= 1e6 ? 0 : back) + 3;
}

export const canTake = (s: MatchState, ctx: MatchCtx, cab: Cab, r: Rider) => cab.battery >= tripCost(s, ctx, cab, r);

/** Idle cabs take the nearest unclaimed rider: priority riders anywhere first, then riders inside a ring. */
export function dispatch(s: MatchState, ctx: MatchCtx) {
  const blocked = blockedCurbs(s);
  for (const cab of s.cabs) {
    if (cab.gold || cab.mode !== 'idle') continue;
    if (cab.battery < ctx.bal.cab.low) { sendToCharge(s, ctx, cab); continue; }
    const open = s.riders.filter((r) => r.state === 'waiting' && r.claimedBy === null && !blocked.has(r.curb));
    const pri = open.filter((r) => r.priority);
    const pool = pri.length ? pri : open.filter((r) => inRing(s, ctx, r.curb));
    const ok = pool.filter((r) => steps(ctx, cab.cell, r.curb) < 1e6 && canTake(s, ctx, cab, r));
    if (!ok.length) {
      if (pool.length && cab.battery < 100) sendToCharge(s, ctx, cab);
      continue;
    }
    const r = ok.reduce((a, b) => (steps(ctx, cab.cell, b.curb) < steps(ctx, cab.cell, a.curb) ? b : a));
    assign(s, cab, r);
  }
}

export function fareFor(ctx: MatchCtx, r: Rider): number {
  const d = steps(ctx, r.curb, r.dest);
  const base = ctx.bal.fareBase + ctx.bal.farePerTile * (d >= 1e6 ? 0 : d);
  return Math.round(base * (r.priority ? ctx.bal.priorityBonus : 1) * r.size);
}

function pickup(s: MatchState, cab: Cab, r: Rider) {
  r.state = 'riding';
  r.claimedBy = cab.id;
  cab.riderId = r.id;
  cab.mode = 'toDest';
  cab.target = r.dest;
  s.events.push({ kind: 'pickup', riderId: r.id, cabId: cab.id, hotspot: r.hotspot });
}

function dropoff(s: MatchState, ctx: MatchCtx, cab: Cab, r: Rider) {
  const fare = fareFor(ctx, r);
  r.state = 'done';
  s.cash += fare;
  s.fares += fare;
  s.waveFares[r.hotspot] = (s.waveFares[r.hotspot] ?? 0) + fare;
  s.events.push({ kind: 'dropoff', riderId: r.id, cabId: cab.id, fare, hotspot: r.hotspot });
  cab.riderId = null;
  cab.mode = 'idle';
  cab.target = cab.cell;
}

function goFlat(s: MatchState, cab: Cab) {
  cab.battery = 0;
  cab.mode = 'stalled';
  cab.everFlat = true;
  cab.chargerId = null;
  s.events.push({ kind: 'flat', cabId: cab.id });
  const r = riderById(s, cab.riderId);
  if (r && r.state === 'riding') {
    r.state = 'lost';
    s.trust -= 1;
    s.events.push({ kind: 'lost', riderId: r.id, reason: 'flat' });
  } else if (r && r.claimedBy === cab.id) r.claimedBy = null;
  cab.riderId = null;
}

/** Gold cab grabs a waiting rider whose curb is within 1 tile. */
function goldGrab(s: MatchState, ctx: MatchCtx, cab: Cab): boolean {
  const blocked = blockedCurbs(s);
  const r = s.riders.find((x) => x.state === 'waiting' && !blocked.has(x.curb) && manhattan(ctx, x.curb, cab.cell) <= 1);
  if (!r) return false;
  const other = s.cabs.find((c) => c.id === r.claimedBy);
  if (other && other !== cab) { other.riderId = null; other.mode = 'idle'; other.target = other.cell; }
  pickup(s, cab, r);
  return true;
}

export function moveCabs(s: MatchState, ctx: MatchCtx) {
  const { cab: cb, gold } = ctx.bal;
  const blocked = blockedCurbs(s);
  for (const cab of s.cabs) {
    if (cab.mode === 'stalled' || cab.mode === 'charging' || cab.mode === 'queued') continue;
    if (cab.gold) {
      if (cab.mode === 'manual') {
        if (goldGrab(s, ctx, cab)) continue;
        const done = move(ctx, cab, gold.speed, () => true);
        if (!goldGrab(s, ctx, cab) && done) cab.mode = 'idle';
      } else if (cab.mode === 'toDest') {
        if (move(ctx, cab, gold.speed, () => true)) dropoff(s, ctx, cab, riderById(s, cab.riderId)!);
      }
      continue;
    }
    if (cab.mode === 'idle') continue;
    const loaded = cab.mode === 'toDest';
    const arrived = move(ctx, cab, cb.speed, () => {
      cab.battery = Math.max(0, cab.battery - (loaded ? cb.drainLoaded : cb.drainEmpty));
      if (cab.battery <= 0) { goFlat(s, cab); return false; }
      return true;
    });
    if ((cab.mode as Cab['mode']) === 'stalled' || !arrived) continue;
    if (cab.mode === 'toRider') {
      const r = riderById(s, cab.riderId);
      if (!r || r.state !== 'waiting' || r.claimedBy !== cab.id) { cab.riderId = null; cab.mode = 'idle'; continue; }
      if (blocked.has(r.curb)) continue; // wait for the parked rival to leave
      pickup(s, cab, r);
    } else if (cab.mode === 'toDest') {
      dropoff(s, ctx, cab, riderById(s, cab.riderId)!);
    } else if (cab.mode === 'toCharger') {
      const ch = s.chargers.find((c) => c.id === cab.chargerId);
      if (!ch) { cab.mode = 'idle'; cab.chargerId = null; continue; }
      if (ch.occupants.length < ctx.bal.charger.stalls) { ch.occupants.push(cab.id); cab.mode = 'charging'; }
      else { ch.queue.push(cab.id); cab.mode = 'queued'; }
    }
  }
}

export function charge(s: MatchState, ctx: MatchCtx) {
  const { cab: cb, charger, step } = ctx.bal;
  for (const ch of s.chargers) {
    if (!built(ch)) continue;
    for (const id of [...ch.occupants]) {
      const cab = s.cabs.find((c) => c.id === id)!;
      cab.battery = Math.min(100, cab.battery + cb.chargeRate * step);
      if (cab.battery >= 100) {
        ch.occupants = ch.occupants.filter((x) => x !== id);
        cab.mode = 'idle';
        cab.chargerId = null;
      }
    }
    while (ch.occupants.length < charger.stalls && ch.queue.length) {
      const id = ch.queue.shift()!;
      ch.occupants.push(id);
      s.cabs.find((c) => c.id === id)!.mode = 'charging';
    }
  }
}

// ---------------------------------------------------------------- rivals

function nearestEdge(ctx: MatchCtx, from: Cell): Cell {
  return ctx.map.edges.reduce((a, b) => (steps(ctx, from, b) < steps(ctx, from, a) ? b : a));
}

function rivalCandidate(s: MatchState, ctx: MatchCtx, rv: RivalCar): Rider | undefined {
  const grab = ctx.bal.rivals[rv.company].grabBelow;
  const pool = s.riders.filter((r) => r.state === 'waiting' && r.claimedBy === null && r.rivalId === null
    && r.patience / r.maxPatience < grab && steps(ctx, rv.cell, r.curb) < 1e6);
  if (!pool.length) return undefined;
  return pool.reduce((a, b) => (steps(ctx, rv.cell, b.curb) < steps(ctx, rv.cell, a.curb) ? b : a));
}

export function spawnRival(s: MatchState, ctx: MatchCtx, company: RivalCar['company']) {
  const edges = ctx.map.edges;
  const cell = edges[Math.floor(rand(s) * edges.length)];
  const rv: RivalCar = { id: s.nextId++, company, mode: 'enter', riderId: null, x: 0, y: 0, cell, next: cell, prog: 0, target: cell };
  placeMover(ctx, rv);
  s.rivals.push(rv);
  if (!s.seen.includes(company)) { s.seen.push(company); s.events.push({ kind: 'rivalArrives', rival: company }); }
}

export function sendRivalsHome(s: MatchState, ctx: MatchCtx) {
  for (const rv of s.rivals) if (rv.mode === 'enter' || rv.mode === 'parked') { rv.mode = 'leave'; rv.target = nearestEdge(ctx, rv.cell); }
}

export function moveRivals(s: MatchState, ctx: MatchCtx) {
  const ownedCurbs = s.chargers.filter(built).map((c) => ctx.map.padCurb[c.pad]);
  for (const rv of [...s.rivals]) {
    const cfg = ctx.bal.rivals[rv.company];
    if (rv.mode === 'enter' || rv.mode === 'parked') {
      const r = rivalCandidate(s, ctx, rv);
      if (r) { r.rivalId = rv.id; rv.riderId = r.id; rv.mode = 'toRider'; rv.target = r.curb; }
      else if (rv.mode === 'enter') {
        if (cfg.parks && ownedCurbs.length) {
          const taken = new Set(s.rivals.filter((o) => o !== rv && (o.mode === 'parked' || o.target !== o.cell)).map((o) => o.target));
          const spots = ownedCurbs.filter((c) => !taken.has(c));
          if (spots.length) rv.target = spots.reduce((a, b) => (steps(ctx, rv.cell, b) < steps(ctx, rv.cell, a) ? b : a));
        } else if (rv.cell === rv.target) {
          const h = ctx.map.hotspots[Math.floor(rand(s) * ctx.map.hotspots.length)];
          rv.target = h.curb;
        }
      }
    }
    if (rv.mode === 'parked') continue;
    const arrived = move(ctx, rv, cfg.speed, (c) => ctx.map.tiles[c] === Tile.Road);
    if (!arrived) continue;
    if (rv.mode === 'enter' && cfg.parks && ownedCurbs.includes(rv.cell)) rv.mode = 'parked';
    else if (rv.mode === 'toRider') {
      const r = riderById(s, rv.riderId);
      if (r && r.state === 'waiting') {
        r.state = 'lost';
        if (r.claimedBy !== null) {
          const cab = s.cabs.find((c) => c.id === r.claimedBy);
          if (cab) { cab.riderId = null; cab.mode = 'idle'; cab.target = cab.cell; }
        }
        s.trust -= 1;
        s.events.push({ kind: 'stolen', riderId: r.id, rival: rv.company, rivalId: rv.id });
        rv.mode = 'toDest';
        rv.target = r.dest;
      } else { rv.riderId = null; rv.mode = 'enter'; rv.target = rv.cell; }
    } else if (rv.mode === 'toDest') {
      rv.riderId = null;
      rv.mode = 'leave';
      rv.target = nearestEdge(ctx, rv.cell);
    } else if (rv.mode === 'leave') {
      s.rivals = s.rivals.filter((o) => o !== rv);
    }
  }
}
