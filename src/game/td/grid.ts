// Tile grid for a city board. Pure, no three.js.

export const Tile = { Road: 0, Block: 1, Water: 2, Park: 3, Lot: 4 } as const;
export type TileId = (typeof Tile)[keyof typeof Tile];
export type Cell = number;

export interface Grid { w: number; h: number; tiles: Uint8Array }

const LEGEND: Record<string, TileId> = { '.': Tile.Road, '#': Tile.Block, '~': Tile.Water, P: Tile.Park, L: Tile.Lot };

export function parseRows(rows: string[]): Grid {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  if (!h || !w) throw new Error('empty map');
  const tiles = new Uint8Array(w * h);
  rows.forEach((row, y) => {
    if (row.length !== w) throw new Error(`row ${y} has ${row.length} cells, expected ${w}`);
    for (let x = 0; x < w; x++) {
      const t = LEGEND[row[x]];
      if (t === undefined) throw new Error(`unknown tile '${row[x]}' at ${x},${y}`);
      tiles[y * w + x] = t;
    }
  });
  return { w, h, tiles };
}

export const cellOf = (g: Grid, x: number, y: number): Cell => y * g.w + x;
export const xyOf = (g: Grid, c: Cell): [number, number] => [c % g.w, Math.floor(c / g.w)];

/** 4-connected neighbours, any tile type. */
export function neighbours(g: Grid, c: Cell): Cell[] {
  const [x, y] = xyOf(g, c);
  const out: Cell[] = [];
  if (y > 0) out.push(c - g.w);
  if (x > 0) out.push(c - 1);
  if (x < g.w - 1) out.push(c + 1);
  if (y < g.h - 1) out.push(c + g.w);
  return out;
}

export const roadNeighbours = (g: Grid, c: Cell): Cell[] => neighbours(g, c).filter((n) => g.tiles[n] === Tile.Road);

/** BFS steps over road cells to the nearest target; -1 where unreachable or not road. */
export function distanceField(g: Grid, targets: Cell[]): Int16Array {
  const f = new Int16Array(g.w * g.h).fill(-1);
  const q: Cell[] = [];
  for (const t of targets) if (g.tiles[t] === Tile.Road && f[t] < 0) { f[t] = 0; q.push(t); }
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    for (const n of roadNeighbours(g, c)) if (f[n] < 0) { f[n] = f[c] + 1; q.push(n); }
  }
  return f;
}

/** Memoised single-target fields. */
export class FieldCache {
  private cache = new Map<Cell, Int16Array>();
  constructor(private g: Grid) {}
  get(target: Cell): Int16Array {
    let f = this.cache.get(target);
    if (!f) { f = distanceField(this.g, [target]); this.cache.set(target, f); }
    return f;
  }
}

/** Neighbour with the lowest distance (ties: lowest cell index); `from` when at target or stuck. */
export function nextStep(g: Grid, field: Int16Array, from: Cell): Cell {
  const d = field[from];
  if (d <= 0) return from;
  let best = from, bd = d;
  for (const n of roadNeighbours(g, from)) {
    const nd = field[n];
    if (nd >= 0 && (nd < bd || (nd === bd && n < best && best !== from))) { best = n; bd = nd; }
  }
  return best;
}
