// City recipes and the map builder.
import { parseRows, cellOf, neighbours, Tile, type Cell, type Grid } from './grid';
import type { RivalId } from './types';
import osl from './recipes/osl.json';

export interface CityRecipe {
  id: string;
  name: string;
  rows: string[];
  zones: { id: string; name: string; rect: [number, number, number, number]; weight: number; pad: [number, number] }[];
  depot: string;
  rivalHomes: Record<RivalId, [number, number]>;
  landmarks?: { id: string; at: [number, number] }[];
}

export interface ZoneDef {
  id: string;
  name: string;
  rect: [number, number, number, number];
  weight: number;
  pad: Cell;      // the charger building
  charger: Cell;  // road cell next to it: end a route here to fill up
  curbs: Cell[];  // road cells next to a building, where riders wait
  roads: Cell[];
}

export interface CityMap extends Grid {
  id: string;
  name: string;
  zones: ZoneDef[];
  zoneOf: Int8Array; // per cell, -1 outside every zone
  depot: number;     // zone index
  rivalHomes: Record<RivalId, Cell>;
  landmarks: { id: string; cell: Cell }[];
}

function curbOf(g: Grid, c: Cell, what: string): Cell {
  const r = neighbours(g, c).find((n) => g.tiles[n] === Tile.Road);
  if (r === undefined) throw new Error(`${what} has no road next to it`);
  return r;
}

export function buildCity(recipe: CityRecipe): CityMap {
  const g = parseRows(recipe.rows);
  const zoneOf = new Int8Array(g.w * g.h).fill(-1);
  const zones: ZoneDef[] = recipe.zones.map((z, i) => {
    const [x0, y0, x1, y1] = z.rect;
    const roads: Cell[] = [], curbs: Cell[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = cellOf(g, x, y);
      if (zoneOf[c] >= 0) throw new Error(`zones ${zoneOf[c]} and ${i} overlap at ${x},${y}`);
      zoneOf[c] = i;
      if (g.tiles[c] !== Tile.Road) continue;
      roads.push(c);
      if (neighbours(g, c).some((n) => g.tiles[n] === Tile.Block || g.tiles[n] === Tile.Park || g.tiles[n] === Tile.Lot)) curbs.push(c);
    }
    const pad = cellOf(g, z.pad[0], z.pad[1]);
    if (g.tiles[pad] === Tile.Road) throw new Error(`zone ${z.id} pad is on a road`);
    return { id: z.id, name: z.name, rect: z.rect, weight: z.weight, pad, charger: curbOf(g, pad, `zone ${z.id} pad`), curbs, roads };
  });
  const depot = recipe.zones.findIndex((z) => z.id === recipe.depot);
  if (depot < 0) throw new Error('depot zone missing');
  const homes = {} as Record<RivalId, Cell>;
  for (const [k, [x, y]] of Object.entries(recipe.rivalHomes)) {
    const c = cellOf(g, x, y);
    if (g.tiles[c] !== Tile.Road) throw new Error(`${k} home is not a road`);
    homes[k as RivalId] = c;
  }
  return {
    ...g, id: recipe.id, name: recipe.name, zones, zoneOf, depot, rivalHomes: homes,
    landmarks: (recipe.landmarks ?? []).map((l) => ({ id: l.id, cell: cellOf(g, l.at[0], l.at[1]) })),
  };
}

export const RECIPES: Record<string, CityRecipe> = { osl: osl as CityRecipe };
