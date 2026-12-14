// City maps are hand-drawn ASCII in src/cities.json.
// '.' street  '=' bridge  '#' building  'P' park  'T' landmark  '~' water
import CITIES from '../cities.json';

export const STREET = 0, BUILDING = 1, PARK = 2, LANDMARK = 3, WATER = 4, BRIDGE = 5;
const CODES: Record<string, number> = { '.': STREET, '=': BRIDGE, '#': BUILDING, P: PARK, T: LANDMARK, '~': WATER };

export type CityId = keyof typeof CITIES;
export const CITY_IDS = Object.keys(CITIES) as CityId[];

export interface CityMap {
  id: CityId; name: string; w: number; h: number;
  tiles: Uint8Array;
  /** Cars can't drive here: buildings, parks, landmarks, water. */
  blocked: Uint8Array;
  /** Cells where a street running one way meets a street running the other. */
  cross: Uint8Array;
}

const cache = new Map<CityId, CityMap>();

export function cityMap(id: CityId): CityMap {
  const hit = cache.get(id);
  if (hit) return hit;
  const rows = CITIES[id].rows;
  const h = rows.length, w = rows[0].length, n = w * h;
  const tiles = new Uint8Array(n), blocked = new Uint8Array(n), cross = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = CODES[rows[y][x]];
    if (t === undefined) throw new Error(`${id}: unknown tile '${rows[y][x]}' at ${x},${y}`);
    tiles[y * w + x] = t;
    blocked[y * w + x] = t === STREET || t === BRIDGE ? 0 : 1;
  }
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !blocked[y * w + x];
  const run = (x: number, y: number, dx: number, dy: number) => {
    let k = 1;
    for (let i = 1; open(x + dx * i, y + dy * i); i++) k++;
    for (let i = 1; open(x - dx * i, y - dy * i); i++) k++;
    return k;
  };
  // a two-lane street is 2 cells across, so a crossing needs an open run of 3 or more both ways
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (open(x, y) && run(x, y, 1, 0) >= 3 && run(x, y, 0, 1) >= 3) cross[y * w + x] = 1;
  }
  const m = { id, name: CITIES[id].name, w, h, tiles, blocked, cross };
  cache.set(id, m);
  return m;
}
