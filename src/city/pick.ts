// Pure helpers for the city controller: fixed-step accumulator and hit-testing in board coordinates.
import { neighbours, Tile, type Cell } from '../game/td/grid';
import type { CityMap } from '../game/td/recipe';
import type { MatchState } from '../game/td/types';

/** How many fixed steps to run for a frame of `dt` seconds; long frames are cut to `maxSim`. */
export function clampSteps(accum: number, dt: number, step: number, maxSim = 0.25): { steps: number; accum: number } {
  let a = accum + Math.min(dt, maxSim);
  const steps = Math.floor(a / step + 1e-9);
  a -= steps * step;
  return { steps, accum: Math.max(0, a) };
}

/** Direction from a curb (road) cell to the sidewalk riders stand on. */
export function curbSide(map: CityMap, curb: Cell): [number, number] {
  const side = neighbours(map, curb).find((x) => map.tiles[x] !== Tile.Road && map.tiles[x] !== Tile.Water);
  if (side === undefined) return [0, 0];
  return [(side % map.w) - (curb % map.w), Math.floor(side / map.w) - Math.floor(curb / map.w)];
}

/** Where a waiting rider stands, in tile coordinates (cell centres at .5). */
export function riderSpot(map: CityMap, curb: Cell): { x: number; y: number } {
  const [sx, sy] = curbSide(map, curb);
  return { x: (curb % map.w) + 0.5 + sx * 0.4, y: Math.floor(curb / map.w) + 0.5 + sy * 0.4 };
}

export type Pick = { kind: 'rider'; id: number } | { kind: 'pad'; pad: number } | { kind: 'road'; cell: Cell } | { kind: 'none' };

/** What a tap at board point p hits. Riders win over pads, pads over road. */
export function pickAt(s: MatchState, map: CityMap, p: { x: number; y: number } | null, riderRadiusTiles = 0.8): Pick {
  if (!p) return { kind: 'none' };
  let best: { id: number; d: number } | null = null;
  for (const r of s.riders) {
    if (r.state !== 'waiting') continue;
    const q = riderSpot(map, r.curb);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= riderRadiusTiles && (!best || d < best.d)) best = { id: r.id, d };
  }
  if (best) return { kind: 'rider', id: best.id };
  const cell = Math.floor(p.y) * map.w + Math.floor(p.x);
  const pad = map.pads.indexOf(cell);
  if (pad >= 0) return { kind: 'pad', pad };
  if (map.tiles[cell] === Tile.Road) return { kind: 'road', cell };
  return { kind: 'none' };
}
