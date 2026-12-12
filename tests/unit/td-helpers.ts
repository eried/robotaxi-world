import { makeCtx, newMatch, step } from '../../src/game/td/match';
import { distanceField, Tile, type Cell } from '../../src/game/td/grid';
import type { Input, MatchCtx, MatchState, Rider } from '../../src/game/td/types';

export const ctx = (): MatchCtx => makeCtx('osl');
export const fresh = (c: MatchCtx, seed = 1) => newMatch(c, seed);

export function run(s: MatchState, c: MatchCtx, n: number, inputs: (i: number, s: MatchState) => Input[] = () => []) {
  const events: MatchState['events'] = [];
  for (let i = 0; i < n; i++) { s = step(s, inputs(i, s), c); events.push(...s.events); }
  return { s, events };
}

/** A quiet wave state: phase 'wave' with nothing scheduled, so tests place riders by hand. */
export function quiet(s: MatchState): MatchState {
  return { ...s, phase: 'wave', phaseT: 0, pending: [], pendingRivals: [] };
}

export function addRider(s: MatchState, curb: Cell, dest: Cell, over: Partial<Rider> = {}): Rider {
  const r: Rider = { id: s.nextId++, kind: 'commuter', size: 1, curb, dest, patience: 20, maxPatience: 20, state: 'waiting', claimedBy: null, rivalId: null, priority: false, hotspot: 'station', ...over };
  s.riders.push(r);
  return r;
}

export function roadAt(c: MatchCtx, x: number, y: number): Cell {
  const cell = y * c.map.w + x;
  if (c.map.tiles[cell] !== Tile.Road) throw new Error(`${x},${y} is not road`);
  return cell;
}

export const dist = (c: MatchCtx, a: Cell, b: Cell) => distanceField(c.map, [b])[a];

/** Keep the match from ending a quiet wave while a test runs. */
export function hold(s: MatchState, c: MatchCtx): MatchState { s.phaseT = -1e6; void c; return s; }
