// The whole match as a deterministic simulation: fixed 1/60 s ticks, a seeded RNG, no globals.
// The caller owns the State; step() advances it one tick and lists what happened in s.events.
import B from '../balance.json';
import { isBuilding, isInter } from './map';
import { findPath, nearest, smooth, type Pt } from './path';

export const DT = 1 / B.tick;
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // E S W N: +1 is a right turn

export interface Level {
  id: string; name: string; gag: string; rule: string;
  seed: number; target: number; timeLimit: number; stars: number[];
  home: number[]; cabs: number[][]; rivals: number[][];
}
export interface Cab {
  id: number; x: number; y: number; heading: number; path: Pt[];
  battery: number; trail: number[]; limp: boolean; immune: number; cell: number;
}
export interface Rival { id: number; kind: 'yellow'; x: number; y: number; nx: number; ny: number; t: number; dir: number; count: number }
export interface Rider { id: number; cell: number }
export type Ev =
  | { type: 'capture'; cab: number; cells: number; riders: number; x: number; y: number }
  | { type: 'cut'; cab: number; rival: number; x: number; y: number }
  | { type: 'towed'; cab: number; x: number; y: number }
  | { type: 'pop'; cab: number; x: number; y: number }
  | { type: 'won' }
  | { type: 'lost'; why: 'towed' | 'time' };

export interface State {
  level: Level; w: number; h: number; tick: number; rng: number;
  building: Uint8Array; owned: Uint8Array; trail: Int16Array;
  cabs: Cab[]; rivals: Rival[]; riders: Rider[];
  served: number; sincePop: number; nextId: number;
  phase: 'play' | 'won' | 'lost'; events: Ev[];
}

export function rand(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function newGame(level: Level): State {
  const { w, h } = B.map, n = w * h;
  const building = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) building[y * w + x] = isBuilding(x, y) ? 1 : 0;
  const owned = new Uint8Array(n);
  const [x0, y0, x1, y1] = level.home;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) owned[y * w + x] = 1;
  const s: State = {
    level, w, h, tick: 0, rng: level.seed, building, owned, trail: new Int16Array(n).fill(-1),
    cabs: [], rivals: [], riders: [], served: 0, sincePop: 0, nextId: 1, phase: 'play', events: [],
  };
  for (const [x, y] of level.cabs) addCab(s, x + 0.5, y + 0.5);
  for (const [x, y, dir, count] of level.rivals) s.rivals.push({ id: s.nextId++, kind: 'yellow', x, y, nx: x, ny: y, t: 1, dir, count });
  fillRiders(s);
  return s;
}

function addCab(s: State, x: number, y: number): Cab {
  const c: Cab = {
    id: s.nextId++, x, y, heading: -Math.PI / 2, path: [], battery: B.cab.battery,
    trail: [], limp: false, immune: 0, cell: Math.floor(y) * s.w + Math.floor(x),
  };
  s.cabs.push(c);
  return c;
}

const center = (s: State, i: number): Pt => ({ x: (i % s.w) + 0.5, y: Math.floor(i / s.w) + 0.5 });

function route(s: State, c: Cab, goal: number) {
  const cells = findPath(s.w, s.h, s.building, c.cell, goal);
  if (!cells) return;
  c.path = smooth(s.w, s.h, s.building, { x: c.x, y: c.y }, cells.map((i) => center(s, i)));
}

/** Send a cab towards a board point. Taps on buildings go to the nearest street. */
export function command(s: State, cabId: number, x: number, y: number) {
  const c = s.cabs.find((k) => k.id === cabId);
  if (!c || s.phase !== 'play') return;
  const cx = Math.min(s.w - 1, Math.max(0, Math.floor(x))), cy = Math.min(s.h - 1, Math.max(0, Math.floor(y)));
  route(s, c, nearest(s.w, s.h, cy * s.w + cx, (i) => !s.building[i]));
}

export function fillRiders(s: State) {
  const n = s.w * s.h;
  while (s.riders.length < B.riders.onMap) {
    let placed = false;
    for (let k = 0; k < 300 && !placed; k++) {
      const i = Math.floor(rand(s) * n);
      if (s.building[i] || s.owned[i] || s.trail[i] >= 0 || s.riders.some((r) => r.cell === i)) continue;
      s.riders.push({ id: s.nextId++, cell: i });
      placed = true;
    }
    if (!placed) break;
  }
}

export function step(s: State) {
  s.events = [];
  if (s.phase !== 'play') return;
  s.tick++;
  for (const c of [...s.cabs]) stepCab(s, c);
  for (const r of s.rivals) stepRival(s, r);
  hits(s);
  if (s.phase === 'play' && s.tick * DT >= s.level.timeLimit) end(s, 'lost', 'time');
}

function end(s: State, phase: 'won' | 'lost', why: 'towed' | 'time' = 'towed') {
  if (s.phase !== 'play') return;
  s.phase = phase;
  s.events.push(phase === 'won' ? { type: 'won' } : { type: 'lost', why });
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function stepCab(s: State, c: Cab) {
  c.immune = Math.max(0, c.immune - DT);
  if (c.path.length) {
    const t = c.path[0], dx = t.x - c.x, dy = t.y - c.y, d = Math.hypot(dx, dy);
    const sp = B.cab.speed * DT * (c.limp ? B.cab.limpSpeed : 1);
    if (d <= sp) {
      c.x = t.x; c.y = t.y; c.path.shift();
    } else {
      const want = Math.atan2(dy, dx), diff = wrap(want - c.heading), mt = B.cab.turnRate * DT;
      c.heading = d < 1 ? want : c.heading + Math.max(-mt, Math.min(mt, diff));
      const k = Math.abs(diff) > 1.2 ? 0.45 : 1; // brake into sharp corners
      c.x = Math.min(s.w - 0.05, Math.max(0.05, c.x + Math.cos(c.heading) * sp * k));
      c.y = Math.min(s.h - 0.05, Math.max(0.05, c.y + Math.sin(c.heading) * sp * k));
    }
  }
  const cx = Math.floor(c.x), cy = Math.floor(c.y), cell = cy * s.w + cx;
  if (cell !== c.cell) {
    const lx = c.cell % s.w, ly = Math.floor(c.cell / s.w);
    // a diagonal step would leave a gap the fill leaks through, so add the corner cell
    if (lx !== cx && ly !== cy) enter(s, c, s.building[ly * s.w + cx] ? cy * s.w + lx : ly * s.w + cx);
    if (!s.cabs.includes(c)) return;
    enter(s, c, cell);
    c.cell = cell;
  }
  if (!s.cabs.includes(c)) return;
  if (s.owned[c.cell]) c.battery = Math.min(B.cab.battery, c.battery + B.cab.recharge * DT);
  else c.battery -= B.cab.drain * DT;
  if (c.battery <= 0) tow(s, c);
}

function enter(s: State, c: Cab, cell: number) {
  if (s.owned[cell]) {
    c.limp = false;
    if (c.trail.length) capture(s, c);
  } else if (s.trail[cell] < 0) {
    s.trail[cell] = c.id;
    c.trail.push(cell);
  }
}

function clearTrail(s: State, c: Cab) {
  for (const i of c.trail) if (s.trail[i] === c.id) s.trail[i] = -1;
  c.trail = [];
}

function tow(s: State, c: Cab) {
  clearTrail(s, c);
  s.cabs = s.cabs.filter((k) => k !== c);
  s.events.push({ type: 'towed', cab: c.id, x: c.x, y: c.y });
  if (!s.cabs.length) end(s, 'lost', 'towed');
}

function capture(s: State, c: Cab) {
  const { w, h, owned, trail } = s, n = w * h;
  let cells = 0;
  for (const i of c.trail) { if (!owned[i]) { owned[i] = 1; cells++; } trail[i] = -1; }
  c.trail = [];
  // everything not reachable from the map edge or from a rival is enclosed
  const seen = new Uint8Array(n), q: number[] = [];
  const seed = (i: number) => { if (!owned[i] && !seen[i]) { seen[i] = 1; q.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  for (const r of s.rivals) { seed(r.y * w + r.x); seed(r.ny * w + r.nx); }
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % w, y = (i / w) | 0;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  for (let i = 0; i < n; i++) if (!owned[i] && !seen[i]) { owned[i] = 1; trail[i] = -1; cells++; }
  for (const o of s.cabs) o.trail = o.trail.filter((i) => !owned[i]);
  const got = s.riders.filter((r) => owned[r.cell]);
  s.riders = s.riders.filter((r) => !owned[r.cell]);
  s.served += got.length;
  s.events.push({ type: 'capture', cab: c.id, cells, riders: got.length, x: c.x, y: c.y });
  s.sincePop += cells;
  while (s.sincePop >= B.cab.popEvery) {
    s.sincePop -= B.cab.popEvery;
    if (s.cabs.length < B.cab.max) {
      const k = addCab(s, c.x, c.y);
      s.events.push({ type: 'pop', cab: k.id, x: k.x, y: k.y });
    }
  }
  fillRiders(s);
  if (s.served >= s.level.target) end(s, 'won');
}

function free(s: State, x: number, y: number) {
  return x >= 0 && y >= 0 && x < s.w && y < s.h && !s.building[y * s.w + x] && !s.owned[y * s.w + x];
}

function stepRival(s: State, r: Rival) {
  r.t += B.rival.speed * DT;
  while (r.t >= 1) {
    r.t -= 1;
    const px = r.x, py = r.y;
    r.x = r.nx; r.y = r.ny;
    // the yellow cab rule: count crossings, turn right on every third, never left unless boxed in
    let turn = false;
    if (isInter(r.x, r.y) && !isInter(px, py)) {
      r.count++;
      turn = r.count % B.rival.turnEvery === 0;
    }
    const order = turn ? [1, 0, 2, 3] : [0, 1, 2, 3];
    let moved = false;
    for (const k of order) {
      const d = (r.dir + k) % 4;
      if (free(s, r.x + DX[d], r.y + DY[d])) { r.dir = d; r.nx = r.x + DX[d]; r.ny = r.y + DY[d]; moved = true; break; }
    }
    if (!moved) { r.nx = r.x; r.ny = r.y; }
  }
}

export const rivalPos = (r: Rival): Pt => ({ x: r.x + (r.nx - r.x) * r.t + 0.5, y: r.y + (r.ny - r.y) * r.t + 0.5 });

function cut(s: State, c: Cab, r: Rival) {
  clearTrail(s, c);
  c.battery -= B.cab.cutDamage;
  c.immune = B.cab.immune;
  const p = rivalPos(r);
  s.events.push({ type: 'cut', cab: c.id, rival: r.id, x: p.x, y: p.y });
  if (c.battery <= 0) return tow(s, c);
  c.limp = true;
  route(s, c, nearest(s.w, s.h, c.cell, (i) => !!s.owned[i] && !s.building[i]));
}

function hits(s: State) {
  for (const r of s.rivals) {
    const occ = r.t < 0.5 ? r.y * s.w + r.x : r.ny * s.w + r.nx;
    const p = rivalPos(r);
    for (const c of [...s.cabs]) {
      if (c.immune > 0 || s.phase !== 'play') continue;
      const onTrail = s.trail[occ] === c.id;
      const onCab = !s.owned[c.cell] && Math.hypot(c.x - p.x, c.y - p.y) < B.rival.hitRadius;
      if (onTrail || onCab) cut(s, c, r);
    }
  }
}

export function starsFor(s: State): number {
  const t = s.tick * DT;
  return t <= s.level.stars[0] ? 3 : t <= s.level.stars[1] ? 2 : 1;
}
