// City recipes and the board builder. Hand-made cities give full tile rows (the override path).

import { parseRows, cellOf, neighbours, Tile, type Cell, type Grid } from './grid';
import osl from './recipes/osl.json';

export type RivalId = 'oldYellow' | 'kerbside';
export type RiderKind = 'commuter' | 'group';

export interface WaveSpec {
  duration: number;
  spawns: { hotspot: string; count: number; kind: RiderKind }[];
  rivals: { company: RivalId; count: number }[];
}

export interface CityRecipe {
  id: string;
  name: string;
  variant: 'base';
  rows: string[];
  pads: [number, number][];
  startCharger: [number, number];
  hotspots: { id: string; name: string; at: [number, number] }[];
  landmarks?: { id: string; at: [number, number] }[];
  waves: WaveSpec[];
}

export interface Hotspot { id: string; name: string; cell: Cell; curb: Cell }

export interface CityMap extends Grid {
  id: string;
  name: string;
  pads: Cell[];
  padCurb: Cell[];
  hotspots: Hotspot[];
  landmarks: { id: string; cell: Cell }[];
  edges: Cell[];
  startPad: number;
}

function curbOf(g: Grid, c: Cell, what: string): Cell {
  const r = neighbours(g, c).find((n) => g.tiles[n] === Tile.Road);
  if (r === undefined) throw new Error(`${what} has no road next to it`);
  return r;
}

/** `seed` is reserved for generated cities; hand-made recipes ignore it. */
export function buildCity(recipe: CityRecipe, _seed: number): CityMap {
  const g = parseRows(recipe.rows);
  const pads = recipe.pads.map(([x, y]) => cellOf(g, x, y));
  pads.forEach((p, i) => { if (g.tiles[p] === Tile.Road) throw new Error(`pad ${i} is on a road`); });
  const padCurb = pads.map((p, i) => curbOf(g, p, `pad ${i}`));
  const hotspots = recipe.hotspots.map((h) => {
    const cell = cellOf(g, h.at[0], h.at[1]);
    return { id: h.id, name: h.name, cell, curb: curbOf(g, cell, `hotspot ${h.id}`) };
  });
  const edges: Cell[] = [];
  for (let c = 0; c < g.w * g.h; c++) {
    const x = c % g.w, y = Math.floor(c / g.w);
    if (g.tiles[c] === Tile.Road && (x === 0 || y === 0 || x === g.w - 1 || y === g.h - 1)) edges.push(c);
  }
  const startPad = pads.indexOf(cellOf(g, recipe.startCharger[0], recipe.startCharger[1]));
  if (startPad < 0) throw new Error('start charger is not a pad');
  return {
    ...g, id: recipe.id, name: recipe.name, pads, padCurb, hotspots, edges, startPad,
    landmarks: (recipe.landmarks ?? []).map((l) => ({ id: l.id, cell: cellOf(g, l.at[0], l.at[1]) })),
  };
}

export const RECIPES: Record<string, CityRecipe> = { osl: osl as CityRecipe };
