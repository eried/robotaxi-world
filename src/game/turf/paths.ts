// Path helpers over road cells. Pure.
import { roadNeighbours, Tile, type Cell, type Grid } from './grid';

export interface Bfs { dist: Int16Array; prev: Int32Array }

/** Breadth-first search from `src` over road cells, never entering `blocked` (the source itself is allowed). */
export function bfs(g: Grid, src: Cell, blocked?: Set<Cell>): Bfs {
  const dist = new Int16Array(g.w * g.h).fill(-1);
  const prev = new Int32Array(g.w * g.h).fill(-1);
  if (g.tiles[src] !== Tile.Road) return { dist, prev };
  dist[src] = 0;
  const q: Cell[] = [src];
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    for (const n of roadNeighbours(g, c)) {
      if (dist[n] >= 0 || blocked?.has(n)) continue;
      dist[n] = dist[c] + 1;
      prev[n] = c;
      q.push(n);
    }
  }
  return { dist, prev };
}

/** Cells from the BFS source to `dst`, both included; empty when unreachable. */
export function pathTo(b: Bfs, dst: Cell): Cell[] {
  if (b.dist[dst] < 0) return [];
  const out: Cell[] = [];
  for (let c = dst; c !== -1; c = b.prev[c]) out.push(c);
  return out.reverse();
}

export const adjacent = (g: Grid, a: Cell, b: Cell): boolean => {
  const ax = a % g.w, ay = Math.floor(a / g.w), bx = b % g.w, by = Math.floor(b / g.w);
  return Math.abs(ax - bx) + Math.abs(ay - by) === 1;
};

export const manhattan = (g: Grid, a: Cell, b: Cell): number =>
  Math.abs((a % g.w) - (b % g.w)) + Math.abs(Math.floor(a / g.w) - Math.floor(b / g.w));

/**
 * Keeps the longest valid prefix of a drawn route: starts on the car, steps one road cell at a time,
 * avoids blocked cells, and costs at most `battery` steps.
 */
export function clampRoute(g: Grid, route: Cell[], start: Cell, battery: number, blocked: Set<Cell>): Cell[] {
  if (!route.length || route[0] !== start) return [start];
  const out = [start];
  for (let i = 1; i < route.length && out.length - 1 < battery; i++) {
    const c = route[i];
    if (g.tiles[c] !== Tile.Road || blocked.has(c) || !adjacent(g, out[out.length - 1], c)) break;
    out.push(c);
  }
  return out;
}
