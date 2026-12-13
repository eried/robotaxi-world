// Route drawing by finger, mouse, keys or gamepad. Pure: returns new arrays, never mutates.
import { Tile, type Cell, type Grid } from '../game/turf/grid';
import { adjacent, bfs, pathTo } from '../game/turf/paths';

/** Longest gap a fast drag may skip; the missing cells are filled with the shortest road path. */
export const MAX_GAP = 4;

/**
 * Adds `cell` to a route being drawn. Stepping back onto the previous cell undoes one step,
 * except at a stop (a rider or a drop-off pin): there it is a U-turn and the route keeps going.
 * A skipped gap is filled in. Cells that are blocked, off-road or over budget are ignored.
 * `budget` is the battery: a route may have at most budget + 1 cells.
 */
export function extendRoute(g: Grid, route: Cell[], cell: Cell, budget: number, blocked: Set<Cell>, stops: Set<Cell> = new Set()): Cell[] {
  if (cell < 0 || !route.length) return route;
  const last = route[route.length - 1];
  if (cell === last) return route;
  if (route.length >= 2 && cell === route[route.length - 2] && !stops.has(last)) return route.slice(0, -1);
  if (g.tiles[cell] !== Tile.Road || blocked.has(cell)) return route;
  if (adjacent(g, last, cell)) return route.length - 1 < budget ? [...route, cell] : route;
  const gap = pathTo(bfs(g, last, blocked), cell);
  if (gap.length < 2 || gap.length - 1 > MAX_GAP) return route;
  let out = route;
  for (const c of gap.slice(1)) {
    const next = extendRoute(g, out, c, budget, blocked, stops);
    if (next === out) break;
    out = next;
  }
  return out;
}

/** Arrow keys and the d-pad: one step from the end of the route. */
export function stepRoute(g: Grid, route: Cell[], dx: number, dy: number, budget: number, blocked: Set<Cell>, stops: Set<Cell> = new Set()): Cell[] {
  const last = route[route.length - 1];
  const x = (last % g.w) + dx, y = Math.floor(last / g.w) + dy;
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return route;
  return extendRoute(g, route, y * g.w + x, budget, blocked, stops);
}
