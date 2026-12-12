// One city match: newMatch, the fixed-step rules and stars. Pure from the caller's view:
// step() clones the previous state and returns a new one.

import BALANCE from '../balance.json';
import { FieldCache, Tile, type Cell } from './grid';
import { buildCity, RECIPES } from './recipe';
import { assign, built, canTake, charge, dispatch, moveCabs, moveRivals, placeMover, rand, riderById, sendRivalsHome, spawnRival, steps } from './agents';
import type { Cab, Input, MatchCtx, MatchState, Rider, TdBalance } from './types';

export const TD: TdBalance = (BALANCE as unknown as { td: TdBalance }).td;

export function makeCtx(recipeId: string, bal: TdBalance = TD): MatchCtx {
  const recipe = RECIPES[recipeId];
  if (!recipe) throw new Error(`no recipe ${recipeId}`);
  const map = buildCity(recipe, 1);
  return { map, recipe, bal, fields: new FieldCache(map) };
}

function newCab(s: MatchState, ctx: MatchCtx, cell: Cell, gold = false): Cab {
  const cab: Cab = { id: s.nextId++, gold, battery: 100, mode: 'idle', riderId: null, chargerId: null, everFlat: false, x: 0, y: 0, cell, next: cell, prog: 0, target: cell };
  placeMover(ctx, cab);
  return cab;
}

/** Road cells within `radius` BFS steps of a cell, nearest first. */
function roadsNear(ctx: MatchCtx, c: Cell, radius: number): Cell[] {
  const f = ctx.fields.get(c);
  const out: Cell[] = [];
  for (let i = 0; i < f.length; i++) if (f[i] >= 0 && f[i] <= radius) out.push(i);
  return out.sort((a, b) => f[a] - f[b] || a - b);
}

export function newMatch(ctx: MatchCtx, seed: number): MatchState {
  const { bal, map } = ctx;
  const s: MatchState = {
    t: 0, phase: 'build', wave: 0, phaseT: bal.breakSeconds, cash: bal.startCash, fares: 0, trust: bal.trust,
    cabs: [], riders: [], rivals: [], chargers: [], events: [], nextId: 1, rngState: seed >>> 0,
    pending: [], pendingRivals: [], waveFares: {}, seen: [],
  };
  s.chargers.push({ id: s.nextId++, pad: map.startPad, buildLeft: 0, occupants: [], queue: [] });
  const spots = roadsNear(ctx, map.padCurb[map.startPad], 3);
  s.cabs.push(newCab(s, ctx, spots[0], true));
  for (let i = 0; i < bal.startCabs; i++) s.cabs.push(newCab(s, ctx, spots[(i + 1) % spots.length]));
  return s;
}

function startWave(s: MatchState, ctx: MatchCtx) {
  const w = ctx.recipe.waves[s.wave];
  s.phase = 'wave';
  s.phaseT = 0;
  s.waveFares = {};
  for (const sp of w.spawns) {
    const gap = w.duration / sp.count;
    for (let i = 0; i < sp.count; i++) {
      const at = Math.max(0, Math.min(w.duration, (i + 0.5) * gap + (rand(s) * 2 - 1) * 0.2 * gap));
      s.pending.push({ at, hotspot: sp.hotspot, kind: sp.kind });
    }
  }
  for (const rv of w.rivals) {
    for (let i = 0; i < rv.count; i++) s.pendingRivals.push({ at: (i + 0.5) * (w.duration * 0.6) / rv.count, company: rv.company });
  }
  s.pending.sort((a, b) => a.at - b.at);
  s.pendingRivals.sort((a, b) => a.at - b.at);
  s.events.push({ kind: 'waveStart', wave: s.wave });
}

function spawnRider(s: MatchState, ctx: MatchCtx, hotspot: string, kind: Rider['kind']) {
  const h = ctx.map.hotspots.find((x) => x.id === hotspot)!;
  const near = kind === 'commuter' ? [h.curb, ...roadsNear(ctx, h.curb, 2).filter((c) => c !== h.curb)] : roadsNear(ctx, h.curb, 2);
  const curb = kind === 'commuter' && rand(s) < 0.5 ? h.curb : near[Math.floor(rand(s) * near.length)];
  const far: Cell[] = [];
  const f = ctx.fields.get(curb);
  for (let i = 0; i < f.length; i++) if (f[i] >= 4 && ctx.map.tiles[i] === Tile.Road) far.push(i);
  const dest = far[Math.floor(rand(s) * far.length)];
  const size = kind === 'group' ? 3 + Math.floor(rand(s) * 4) : 1;
  const p = kind === 'group' ? ctx.bal.groupPatience : ctx.bal.patience;
  s.riders.push({ id: s.nextId++, kind, size, curb, dest, patience: p, maxPatience: p, state: 'waiting', claimedBy: null, rivalId: null, priority: false, hotspot });
}

function reject(s: MatchState, reason: string) { s.events.push({ kind: 'rejected', reason }); }

function applyInput(s: MatchState, ctx: MatchCtx, inp: Input) {
  const { bal, map } = ctx;
  if (s.phase === 'won' || s.phase === 'lost') return;
  switch (inp.type) {
    case 'tapRider': {
      const r = riderById(s, inp.id);
      if (!r || r.state !== 'waiting') return;
      r.priority = true;
      const current = s.cabs.find((c) => c.id === r.claimedBy);
      if (current) return; // already on its way
      const free = s.cabs.filter((c) => !c.gold && c.battery >= bal.cab.low
        && (c.mode === 'idle' || (c.mode === 'toRider' && !riderById(s, c.riderId)?.priority)) && canTake(s, ctx, c, r));
      if (!free.length) return;
      const cab = free.reduce((a, b) => (steps(ctx, b.cell, r.curb) < steps(ctx, a.cell, r.curb) ? b : a));
      assign(s, cab, r);
      return;
    }
    case 'build': {
      if (inp.pad < 0 || inp.pad >= map.pads.length || !Number.isInteger(inp.pad)) return reject(s, 'not a pad');
      if (s.chargers.some((c) => c.pad === inp.pad)) return reject(s, 'occupied');
      if (s.cash < bal.charger.cost) return reject(s, 'cash');
      s.cash -= bal.charger.cost;
      s.chargers.push({ id: s.nextId++, pad: inp.pad, buildLeft: bal.charger.buildSeconds, occupants: [], queue: [] });
      return;
    }
    case 'goldTo': {
      if (map.tiles[inp.cell] !== Tile.Road) return reject(s, 'not a road');
      const g = s.cabs.find((c) => c.gold)!;
      if (g.mode === 'toDest') return reject(s, 'busy');
      g.mode = 'manual';
      g.target = inp.cell;
      return;
    }
    case 'buyCab': {
      if (s.phase !== 'build') return reject(s, 'only between waves');
      if (s.cabs.length >= bal.fleetCap + 1) return reject(s, 'fleet full');
      if (s.cash < bal.cabCost) return reject(s, 'cash');
      s.cash -= bal.cabCost;
      s.cabs.push(newCab(s, ctx, map.padCurb[map.startPad]));
      return;
    }
    case 'startWave':
      if (s.phase === 'build') startWave(s, ctx);
      return;
  }
}

/** Advances the match by one fixed step (bal.step seconds). */
export function step(prev: MatchState, inputs: Input[], ctx: MatchCtx): MatchState {
  const s = structuredClone(prev);
  const dt = ctx.bal.step;
  s.events = [];
  if (s.phase === 'won' || s.phase === 'lost') return s;
  s.t += dt;
  for (const inp of inputs) applyInput(s, ctx, inp);

  for (const ch of s.chargers) if (ch.buildLeft > 0) {
    ch.buildLeft = Math.max(0, ch.buildLeft - dt);
    if (ch.buildLeft === 0) s.events.push({ kind: 'built', pad: ch.pad });
  }

  if (s.phase === 'build') {
    s.phaseT -= dt;
    if (s.phaseT <= 0) startWave(s, ctx);
  } else if (s.phase === 'wave') {
    s.phaseT += dt;
    while (s.pending.length && s.pending[0].at <= s.phaseT) { const p = s.pending.shift()!; spawnRider(s, ctx, p.hotspot, p.kind); }
    while (s.pendingRivals.length && s.pendingRivals[0].at <= s.phaseT) spawnRival(s, ctx, s.pendingRivals.shift()!.company);
  }

  dispatch(s, ctx);
  moveCabs(s, ctx);
  charge(s, ctx);

  for (const r of s.riders) {
    if (r.state !== 'waiting') continue;
    r.patience -= dt;
    if (r.patience <= 0) {
      r.patience = 0;
      r.state = 'lost';
      s.trust -= 1;
      s.events.push({ kind: 'lost', riderId: r.id, reason: 'timeout' });
      const cab = s.cabs.find((c) => c.id === r.claimedBy);
      if (cab && cab.mode === 'toRider') { cab.riderId = null; cab.mode = 'idle'; cab.target = cab.cell; }
    }
  }
  moveRivals(s, ctx);
  // finished riders are kept for one wave for the view; prune older ones
  if (s.riders.length > 200) s.riders = s.riders.filter((r) => r.state === 'waiting' || r.state === 'riding');

  if (s.trust <= 0) { s.trust = 0; s.phase = 'lost'; s.events.push({ kind: 'failed' }); return s; }

  if (s.phase === 'wave') {
    const w = ctx.recipe.waves[s.wave];
    const busy = s.riders.some((r) => r.state === 'waiting' || r.state === 'riding');
    if (s.phaseT >= w.duration && !s.pending.length && !busy) {
      s.events.push({ kind: 'waveEnd', wave: s.wave });
      s.pendingRivals = [];
      sendRivalsHome(s, ctx);
      s.wave += 1;
      if (s.wave >= ctx.recipe.waves.length) { s.phase = 'won'; s.events.push({ kind: 'won' }); }
      else { s.phase = 'build'; s.phaseT = ctx.bal.breakSeconds; }
    }
  }
  return s;
}

export function starsFor(s: MatchState, par: number, bal: TdBalance = TD): 0 | 1 | 2 | 3 {
  if (s.phase !== 'won') return 0;
  if (s.fares < par) return 1;
  if (s.trust >= bal.stars.trust3 && !s.cabs.some((c) => c.everFlat)) return 3;
  return 2;
}

export { built };
