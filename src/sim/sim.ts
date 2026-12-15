// The whole match as a deterministic simulation: fixed 1/60 s ticks, a seeded RNG, no globals.
// The caller owns the State; step() advances it one tick and lists what happened in s.events.
import B from '../balance.json';
import { cityMap, type CityId, type CityMap } from './map';
import { findPath, nearest, smooth, type Pt } from './path';

export const DT = 1 / B.tick;
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // E S W N: +1 is a right turn, +3 a left
export const KINDS = ['yellow', 'black', 'tuktuk', 'beetle', 'sedan', 'tram'] as const;
export type Kind = (typeof KINDS)[number];

export interface RivalDef { kind: Kind; at?: number[]; dir?: number; count?: number; corner?: number[]; route?: number[][] }
/** Old taxis that ring land: they head for their own blue depot, then loop out from it and take what they enclose. */
const CLAIMS = new Set<Kind>(['yellow', 'black', 'tuktuk', 'beetle']);
/** Kinds for which my land is a wall. The rest drive straight through it, and can take it. */
const WALLED = new Set<Kind>(['beetle', 'sedan']);
export interface Level {
  id: string; city: CityId; name: string; gag: string;
  seed: number; target: number; timeLimit: number; stars: number[];
  home: number[]; cabs: number[][]; rivals: RivalDef[];
  /** the old taxis' depot; defaults to my home mirrored into the far corner, at most 6 by 6 */
  depot?: number[];
  /** rush hour: no winning, one more old taxi every few seconds, in turn from this list, until they get their riders */
  rush?: { every: number; spawns: RivalDef[] };
}
export interface Waypoint extends Pt { flag?: boolean; fly?: boolean }
export interface Cab {
  id: number; x: number; y: number; heading: number; path: Waypoint[];
  battery: number; trail: number[]; limp: boolean; immune: number; cell: number;
  /** the silver bonus car: hops left to fly straight over buildings, and whether it is in the air */
  roadster: boolean; hops: number; air: boolean;
  /** while I am still planning, a Roadster waits on the ground instead of taking off */
  hold: boolean;
}
export interface Rival {
  id: number; kind: Kind; x: number; y: number; nx: number; ny: number; t: number;
  dir: number; count: number; wait: number;
  corner: number[]; route: number[][]; leg: number; clean: boolean; stuck: boolean;
  /** land-ringing: the open trail, whether it has reached its depot yet, and whether it is heading back */
  trail: number[]; based: boolean; homing: boolean;
}
export interface Rider { id: number; cell: number; born: number }
export type Ev =
  | { type: 'capture'; cab: number; cells: number[]; riders: number[]; x: number; y: number }
  | { type: 'cut'; cab: number; rival: number; kind: Kind; x: number; y: number }
  | { type: 'towed'; cab: number; x: number; y: number }
  | { type: 'pop'; cab: number; x: number; y: number }
  | { type: 'roadster'; cab: number; x: number; y: number }
  | { type: 'fly'; cab: number; x: number; y: number; hops: number }
  | { type: 'flag'; cab: number; x: number; y: number }
  | { type: 'polite'; rival: number; x: number; y: number }
  | { type: 'bonk'; rival: number; x: number; y: number }
  | { type: 'rivalLand'; rival: number; cells: number; riders: number; x: number; y: number; mine?: number }
  | { type: 'snip'; rival: number; cab: number; x: number; y: number }
  | { type: 'stolen'; rival: number; kind: Kind | null; rider: number; x: number; y: number }
  | { type: 'arrive'; rival: number; kind: Kind; x: number; y: number }
  | { type: 'won' }
  | { type: 'lost'; why: LoseWhy };
export type LoseWhy = 'towed' | 'time' | 'land' | 'race';

export interface State {
  level: Level; map: CityMap; w: number; h: number; tick: number; rng: number;
  owned: Uint8Array; rivalLand: Uint8Array; trail: Int16Array;
  /** the old taxis' open trails: rival id per cell, or -1 */
  rtrail: Int16Array;
  cabs: Cab[]; rivals: Rival[]; riders: Rider[];
  served: number; stolen: number; sincePop: number; nextId: number;
  /** how the old cabs got their riders (taken off the street, walked off waiting), and how many of my cabs they wrecked */
  taken: number; walked: number; wrecked: number; roadsters: number;
  phase: 'play' | 'won' | 'lost'; why?: LoseWhy; events: Ev[];
}

export function rand(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const rivalSpeed = (k: Kind) => B.rivals[k].speed;

export function newGame(level: Level, seed = level.seed): State {
  const map = cityMap(level.city), { w, h } = map, n = w * h;
  const owned = new Uint8Array(n);
  const [x0, y0, x1, y1] = level.home;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) owned[y * w + x] = 1;
  const s: State = {
    level, map, w, h, tick: 0, rng: seed >>> 0 || 1, owned, rivalLand: new Uint8Array(n), trail: new Int16Array(n).fill(-1), rtrail: new Int16Array(n).fill(-1),
    cabs: [], rivals: [], riders: [], served: 0, stolen: 0, taken: 0, walked: 0, wrecked: 0, roadsters: 0, sincePop: 0, nextId: 1, phase: 'play', events: [],
  };
  for (const [x, y] of level.cabs) addCab(s, x + 0.5, y + 0.5);
  if (level.rivals.some((d) => CLAIMS.has(d.kind))) {
    const [a, b, c, e] = level.depot ?? mirrorDepot(level, w, h);
    for (let y = b; y <= e; y++) for (let x = a; x <= c; x++) if (!owned[y * w + x]) s.rivalLand[y * w + x] = 1;
  }
  for (const d of level.rivals) addRival(s, d);
  fillRiders(s);
  return s;
}

function addRival(s: State, d: RivalDef): Rival {
  const route = d.route ?? [];
  const [x, y] = d.at ?? route[0];
  let dir = d.dir ?? 0;
  if (d.kind === 'sedan' || d.kind === 'tram') dir = towards(route[0], route[1 % route.length]);
  const r: Rival = {
    id: s.nextId++, kind: d.kind, x, y, nx: x, ny: y, t: 1, dir, count: d.count ?? 0, wait: 0,
    corner: d.corner ?? [x, y], route, leg: 1 % Math.max(1, route.length), clean: true, stuck: false,
    trail: [], based: false, homing: CLAIMS.has(d.kind),
  };
  s.rivals.push(r);
  return r;
}

/** My home turned round into the opposite corner, trimmed to 6 by 6 at that corner. */
export function mirrorDepot(level: Level, w: number, h: number): number[] {
  const [x0, y0, x1, y1] = level.home;
  let a = w - 1 - x1, b = h - 1 - y1, c = w - 1 - x0, e = h - 1 - y0;
  const right = (a + c) / 2 > w / 2, down = (b + e) / 2 > h / 2;
  if (c - a > 5) { if (right) a = c - 5; else c = a + 5; }
  if (e - b > 5) { if (down) b = e - 5; else e = b + 5; }
  return [a, b, c, e];
}

const towards = (a: number[], b: number[]) => (b[0] > a[0] ? 0 : b[0] < a[0] ? 2 : b[1] > a[1] ? 1 : 3);

function addCab(s: State, x: number, y: number): Cab {
  const c: Cab = {
    id: s.nextId++, x, y, heading: -Math.PI / 2, path: [], battery: B.cab.battery,
    trail: [], limp: false, immune: 0, cell: Math.floor(y) * s.w + Math.floor(x), roadster: false, hops: 0, air: false, hold: false,
  };
  s.cabs.push(c);
  return c;
}

const center = (s: State, i: number): Pt => ({ x: (i % s.w) + 0.5, y: Math.floor(i / s.w) + 0.5 });
const streetNear = (s: State, x: number, y: number) => {
  const cx = Math.min(s.w - 1, Math.max(0, Math.floor(x))), cy = Math.min(s.h - 1, Math.max(0, Math.floor(y)));
  return nearest(s.w, s.h, cy * s.w + cx, (i) => !s.map.blocked[i]);
};

/** Plans a route from a cell through each goal cell in turn. Each goal is a flag. */
function plan(s: State, from: Pt, fromCell: number, goals: number[], hops = 0, roofs: boolean[] = []): Waypoint[] {
  const out: Waypoint[] = [];
  let pos = from, cell = fromCell;
  for (const [n, goal] of goals.entries()) {
    const cells = findPath(s.w, s.h, s.map.blocked, cell, goal);
    // a Roadster flies to a flag I put on a roof, landing on the street nearest to it
    const g = center(s, goal);
    if (hops > 0 && roofs[n]) {
      out.push({ ...g, flag: true, fly: true });
      hops--;
      pos = g; cell = goal;
      continue;
    }
    if (!cells) break;
    const seg: Waypoint[] = smooth(s.w, s.h, s.map.blocked, pos, cells.map((i) => center(s, i)));
    if (!seg.length) continue;
    seg[seg.length - 1] = { ...seg[seg.length - 1], flag: true };
    out.push(...seg);
    pos = center(s, goal);
    cell = goal;
  }
  return out;
}

/** Send a cab through one or more board points, in order. Taps on buildings snap to the nearest street. */
export function command(s: State, cabId: number, pts: Pt[]) {
  const c = s.cabs.find((k) => k.id === cabId);
  if (!c || s.phase !== 'play') return;
  if (c.air) return; // no new orders mid-air; it lands first
  const roofs = pts.map((p) => !!s.map.blocked[Math.floor(p.y) * s.w + Math.floor(p.x)]);
  const flying = c.roadster && !c.limp ? c.hops : 0;
  // a hop goes over the roof: carry on along the line I tapped until it leaves the block, and land there
  let prev: Pt = { x: c.x, y: c.y };
  const goals = pts.map((p, n) => {
    let q = p;
    if (roofs[n] && flying) {
      const dx = p.x - prev.x, dy = p.y - prev.y, d = Math.hypot(dx, dy) || 1;
      for (let k = 0; k < 40; k++) {
        const x = p.x + (dx / d) * k * 0.25, y = p.y + (dy / d) * k * 0.25;
        if (x < 0 || y < 0 || x >= s.w || y >= s.h) break;
        if (!s.map.blocked[Math.floor(y) * s.w + Math.floor(x)]) { q = { x, y }; break; }
      }
    }
    const g = streetNear(s, q.x, q.y);
    prev = center(s, g);
    return g;
  });
  c.path = plan(s, { x: c.x, y: c.y }, c.cell, goals, flying, roofs);
}

/** The route a command would give, without giving it (for drawing hints). */
export function preview(s: State, cabId: number, pts: Pt[]): Waypoint[] {
  const c = s.cabs.find((k) => k.id === cabId);
  if (!c) return [];
  const keep = c.path;
  command(s, cabId, pts);
  const out = c.path.map((w) => ({ ...w }));
  c.path = keep;
  return out;
}

/** Planning in progress: a held Roadster drives its street legs but waits before a hop until I let it go. */
export function hold(s: State, cabId: number, on: boolean) {
  const c = s.cabs.find((k) => k.id === cabId);
  if (c) c.hold = on;
}

/** Snaps a board point to the street cell a command would use (for drawing flags where they'll land). */
export const snap = (s: State, p: Pt): Pt => center(s, streetNear(s, p.x, p.y));

export function fillRiders(s: State) {
  const n = s.w * s.h;
  while (s.riders.length < B.riders.onMap) {
    let placed = false;
    for (let k = 0; k < 400 && !placed; k++) {
      const i = Math.floor(rand(s) * n);
      if (s.map.blocked[i] || s.owned[i] || s.rivalLand[i] || s.trail[i] >= 0 || s.riders.some((r) => r.cell === i)) continue;
      const x = i % s.w, y = Math.floor(i / s.w);
      if (s.rivals.some((r) => Math.abs(r.x - x) + Math.abs(r.y - y) < 3)) continue;
      s.riders.push({ id: s.nextId++, cell: i, born: s.tick });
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
  const rush = s.level.rush;
  if (rush && s.tick % Math.round(rush.every / DT) === 0) {
    const r = addRival(s, rush.spawns[(s.rivals.length - s.level.rivals.length) % rush.spawns.length]);
    // it brings its own little depot, taken out of my land if need be, so there is always somewhere to loop from
    for (let y = Math.max(0, r.y - 1); y <= Math.min(s.h - 1, r.y + 1); y++) for (let x = Math.max(0, r.x - 1); x <= Math.min(s.w - 1, r.x + 1); x++) {
      const i = y * s.w + x; s.owned[i] = 0; s.trail[i] = -1; s.rivalLand[i] = 1;
    }
    r.based = true; r.homing = false;
    s.events.push({ type: 'arrive', rival: r.id, kind: r.kind, x: r.x + 0.5, y: r.y + 0.5 });
  }
  hits(s);
  walkOff(s);
  // every street mine: no rider can turn up anywhere else, so the city is mine
  if (s.phase === 'play' && !s.level.rush && !s.owned.some((o, i) => !o && !s.map.blocked[i])) end(s, 'won');
  if (s.phase === 'play' && s.tick * DT >= s.level.timeLimit) end(s, 'lost', 'time');
}

/** Riders who waited too long hail an old cab instead. */
function walkOff(s: State) {
  const limit = B.riders.patience / DT;
  const gone = s.riders.filter((r) => s.tick - r.born >= limit);
  if (!gone.length || s.phase !== 'play') return;
  s.riders = s.riders.filter((r) => s.tick - r.born < limit);
  for (const r of gone) {
    s.stolen++;
    s.walked++;
    s.events.push({ type: 'stolen', rival: -1, kind: null, rider: r.id, x: (r.cell % s.w) + 0.5, y: Math.floor(r.cell / s.w) + 0.5 });
  }
  if (s.stolen >= s.level.target) end(s, 'lost', 'race');
  fillRiders(s);
}

/** 0 when a rider just arrived, 1 when they give up. */
export const impatience = (s: State, r: Rider) => Math.min(1, (s.tick - r.born) * DT / B.riders.patience);

function end(s: State, phase: 'won' | 'lost', why: LoseWhy = 'towed') {
  if (s.phase !== 'play') return;
  s.phase = phase;
  if (phase === 'lost') s.why = why;
  for (const c of s.cabs) c.air = false; // nothing is left hovering behind the result card
  s.events.push(phase === 'won' ? { type: 'won' } : { type: 'lost', why });
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function stepCab(s: State, c: Cab) {
  c.immune = Math.max(0, c.immune - DT);
  // while still planning, a Roadster waits at the take-off point (battery rules still apply)
  if (c.path.length && !(c.path[0].fly && !c.air && c.hold)) {
    const t = c.path[0], dx = t.x - c.x, dy = t.y - c.y, d = Math.hypot(dx, dy);
    if (t.fly && !c.air) {
      c.air = true;
      c.hops = Math.max(0, c.hops - 1);
      s.events.push({ type: 'fly', cab: c.id, x: c.x, y: c.y, hops: c.hops });
    }
    const sp = (c.air ? B.roadster.flySpeed : B.cab.speed) * DT * (c.limp ? B.cab.limpSpeed : 1);
    if (d <= sp) {
      c.x = t.x; c.y = t.y; c.path.shift();
      // a U-turn at a waypoint pivots on the spot instead of swinging its nose through a building corner
      const nt = c.path[0];
      if (nt && !c.air) { const w = Math.atan2(nt.y - c.y, nt.x - c.x); if (Math.abs(wrap(w - c.heading)) > 1.5) c.heading = w; }
      if (t.fly) {
        c.air = false;
        c.immune = Math.max(c.immune, B.roadster.landImmune); // a hop is an escape: a moment to get clear of the lane it jumped
        if (!c.path.length && !s.owned[Math.floor(t.y) * s.w + Math.floor(t.x)]) c.path = plan(s, t, Math.floor(t.y) * s.w + Math.floor(t.x), [nearest(s.w, s.h, Math.floor(t.y) * s.w + Math.floor(t.x), (i) => !!s.owned[i] && !s.map.blocked[i])]);
      }
      if (t.flag) s.events.push({ type: 'flag', cab: c.id, x: t.x, y: t.y });
    } else {
      const want = Math.atan2(dy, dx), diff = wrap(want - c.heading), mt = B.cab.turnRate * DT;
      // a sharp turn (a fresh route behind me, say) pivots on the spot: swinging wide puts the nose through a wall
      c.heading = d < 1 || (!c.air && Math.abs(diff) > 1.0) ? want : c.heading + Math.max(-mt, Math.min(mt, diff));
      const k = Math.abs(diff) > 1.2 ? 0.45 : 1; // brake into sharp corners
      c.x = Math.min(s.w - 0.05, Math.max(0.05, c.x + Math.cos(c.heading) * sp * k));
      c.y = Math.min(s.h - 0.05, Math.max(0.05, c.y + Math.sin(c.heading) * sp * k));
    }
  }
  const cx = Math.floor(c.x), cy = Math.floor(c.y), cell = cy * s.w + cx;
  if (cell !== c.cell) {
    const lx = c.cell % s.w, ly = Math.floor(c.cell / s.w);
    // a diagonal step would leave a gap the fill leaks through, so add the corner cell
    if (lx !== cx && ly !== cy) enter(s, c, s.map.blocked[ly * s.w + cx] ? cy * s.w + lx : ly * s.w + cx);
    if (!s.cabs.includes(c)) return;
    enter(s, c, cell);
    c.cell = cell;
  }
  if (!s.cabs.includes(c) || s.phase !== 'play') return;
  if (s.owned[c.cell]) c.battery = Math.min(B.cab.battery, c.battery + B.cab.recharge * DT);
  else c.battery -= B.cab.drain * DT;
  if (c.battery <= 0) tow(s, c);
}

function enter(s: State, c: Cab, cell: number) {
  if (s.rtrail[cell] >= 0 && !c.air) {
    const r = s.rivals.find((k) => k.id === s.rtrail[cell]);
    if (r) { snip(s, r); s.events.push({ type: 'snip', rival: r.id, cab: c.id, x: (cell % s.w) + 0.5, y: Math.floor(cell / s.w) + 0.5 }); }
  }
  if (s.owned[cell]) {
    c.limp = false;
    if (c.trail.length) capture(s, c);
  } else {
    // crossing another cab's open trail still counts as my loop, or the fill leaks out through the gap
    if (s.trail[cell] < 0) s.trail[cell] = c.id;
    if (c.trail[c.trail.length - 1] !== cell) c.trail.push(cell);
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

/** Cells not reachable from the map edge or from any rival, through cells that aren't mine. */
function enclosed(s: State): number[] {
  const { w, h, owned } = s, n = w * h;
  const seen = new Uint8Array(n), q: number[] = [];
  const seed = (i: number) => { if (!owned[i] && !seen[i]) { seen[i] = 1; q.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  for (const r of s.rivals) if (WALLED.has(r.kind)) { seed(r.y * w + r.x); seed(r.ny * w + r.nx); }
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % w, y = (i / w) | 0;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (!owned[i] && !seen[i]) out.push(i);
  return out;
}

/** A free street in my land for a new car: at least 2 cells from every car, or failing that any free one. */
function parking(s: State, from: number): number {
  const ok = (i: number, gap: number) => !!s.owned[i] && !s.map.blocked[i] &&
    s.cabs.every((k) => Math.hypot((i % s.w) + 0.5 - k.x, Math.floor(i / s.w) + 0.5 - k.y) >= gap);
  const far = nearest(s.w, s.h, from, (i) => ok(i, 2));
  if (ok(far, 2)) return far;
  const near = nearest(s.w, s.h, from, (i) => ok(i, 1));
  return ok(near, 1) ? near : -1; // nearest() hands back its start when nothing matches
}

/** Thin strips left between my land and the edge of the board: a lane or two that no loop could ever close. */
function edgeStrips(s: State): number[] {
  const { w, h, owned, rivalLand } = s, d = B.edgeSnap, got = new Set<number>();
  const mine = (i: number) => !!owned[i] || got.has(i);
  // walk in from each edge; if my land starts within d cells, the cells before it are mine too
  const walk = (cellAt: (k: number) => number) => {
    let k = 1;
    while (k <= d && !mine(cellAt(k))) k++;
    if (k > d) return;
    for (let j = 0; j < k; j++) { const i = cellAt(j); if (rivalLand[i] || mine(i)) return; }
    for (let j = 0; j < k; j++) got.add(cellAt(j));
  };
  // twice, so a corner left between two strips fills in too
  for (let pass = 0; pass < 2; pass++) {
    for (let x = 0; x < w; x++) { walk((k) => k * w + x); walk((k) => (h - 1 - k) * w + x); }
    for (let y = 0; y < h; y++) { walk((k) => y * w + k); walk((k) => y * w + w - 1 - k); }
  }
  return [...got];
}
function capture(s: State, c: Cab) {
  const { owned, trail, rivalLand } = s;
  const cells: number[] = [];
  for (const i of c.trail) { if (!owned[i]) { owned[i] = 1; cells.push(i); } trail[i] = -1; }
  c.trail = [];
  for (const i of enclosed(s)) { owned[i] = 1; trail[i] = -1; cells.push(i); }
  for (const i of edgeStrips(s)) { owned[i] = 1; trail[i] = -1; cells.push(i); }
  for (const i of cells) {
    rivalLand[i] = 0;
    // a rival trail that my new land swallows is gone
    if (s.rtrail[i] >= 0) { const r = s.rivals.find((k) => k.id === s.rtrail[i]); if (r) snip(s, r); }
  }
  for (const o of s.cabs) o.trail = o.trail.filter((i) => !owned[i]);
  // an old taxi caught inside new land is put back on the nearest free street, or it would sit there forever
  for (const r of s.rivals) {
    if (!WALLED.has(r.kind) || (!owned[r.y * s.w + r.x] && !owned[r.ny * s.w + r.nx])) continue;
    const to = nearest(s.w, s.h, r.y * s.w + r.x, (i) => !owned[i] && !s.map.blocked[i]);
    if (owned[to] || s.map.blocked[to]) continue;
    r.x = r.nx = to % s.w; r.y = r.ny = Math.floor(to / s.w); r.t = 1;
  }
  const got = s.riders.filter((r) => owned[r.cell]);
  s.riders = s.riders.filter((r) => !owned[r.cell]);
  s.served += got.length;
  s.events.push({ type: 'capture', cab: c.id, cells, riders: got.map((r) => r.cell), x: c.x, y: c.y });
  s.sincePop += cells.length;
  while (s.sincePop >= B.cab.popEvery) {
    s.sincePop -= B.cab.popEvery;
    if (s.cabs.length < B.cab.max) {
      // the new cab parks on a free street in my land, next to the one that earned it
      const spot = parking(s, c.cell);
      const k = spot >= 0 ? addCab(s, (spot % s.w) + 0.5, Math.floor(spot / s.w) + 0.5) : addCab(s, c.x, c.y);
      s.events.push({ type: 'pop', cab: k.id, x: k.x, y: k.y });
    }
  }
  if (got.length >= B.roadster.riders && s.roadsters < B.roadster.perLevel) {
    s.roadsters++;
    const spot = parking(s, c.cell);
    const r = spot >= 0 ? addCab(s, (spot % s.w) + 0.5, Math.floor(spot / s.w) + 0.5) : addCab(s, c.x, c.y);
    r.roadster = true; r.hops = B.roadster.hops;
    s.events.push({ type: 'roadster', cab: r.id, x: r.x, y: r.y });
  }
  fillRiders(s);
  if (s.served >= s.level.target && !s.level.rush) end(s, 'won');
}

function free(s: State, x: number, y: number, r?: Rival) {
  return x >= 0 && y >= 0 && x < s.w && y < s.h && !s.map.blocked[y * s.w + x] && (!s.owned[y * s.w + x] || (!!r && !WALLED.has(r.kind)));
}

/** Tries relative turns in order (0 straight, 1 right, 2 back, 3 left). */
function go(s: State, r: Rival, order: number[]): boolean {
  for (const k of order) {
    const d = (r.dir + k) % 4;
    if (free(s, r.x + DX[d], r.y + DY[d], r)) { r.dir = d; r.nx = r.x + DX[d]; r.ny = r.y + DY[d]; return true; }
  }
  // boxed in by my land with no way out: hop to the nearest street that still has one, so it never freezes
  const home = r.y * s.w + r.x;
  const out = nearest(s.w, s.h, home, (i) => i !== home && !s.owned[i] && !s.map.blocked[i] &&
    [0, 1, 2, 3].some((d) => free(s, (i % s.w) + DX[d], Math.floor(i / s.w) + DY[d], r)));
  if (out !== home && !s.owned[out] && !s.map.blocked[out]) { r.x = r.nx = out % s.w; r.y = r.ny = Math.floor(out / s.w); }
  else { r.nx = r.x; r.ny = r.y; }
  return false;
}

const manhattan = (ax: number, ay: number, bx: number, by: number) => Math.abs(ax - bx) + Math.abs(ay - by);

/** Each taxi type has one rule. These are the whole of their brains. */
function decide(s: State, r: Rival, px: number, py: number) {
  const atCross = !!s.map.cross[r.y * s.w + r.x] && !s.map.cross[py * s.w + px];
  // heading back to the depot: at a crossing, the turn its own rule allows that gets closest (yellow cabs still never turn left)
  // (a black cab with one of my cabs out on the street hunts first and goes home later)
  const hunting = r.kind === 'black' && s.cabs.some((c) => !s.owned[c.cell]);
  if (r.homing && atCross && r.kind !== 'beetle' && !hunting) {
    const goal = nearest(s.w, s.h, r.y * s.w + r.x, (i) => !!s.rivalLand[i]);
    if (s.rivalLand[goal]) {
      const turns = r.kind === 'yellow' ? [0, 1] : [0, 1, 3];
      let pick = -1, pd = Infinity;
      for (const k of turns) {
        const d = (r.dir + k) % 4, nx = r.x + DX[d], ny = r.y + DY[d];
        if (!free(s, nx, ny, r)) continue;
        const m = manhattan(nx, ny, goal % s.w, Math.floor(goal / s.w));
        if (m < pd) { pd = m; pick = k; }
      }
      if (pick >= 0) { go(s, r, [pick]); return; }
    }
  }
  switch (r.kind) {
    case 'yellow': {
      // never turns left: right on every third crossing, or when blocked
      let turn = false;
      if (atCross) turn = ++r.count % B.rivals.yellow.turnEvery === 0;
      go(s, r, turn ? [1, 0, 2, 3] : [0, 1, 2, 3]);
      return;
    }
    case 'black': {
      // the Knowledge: at each crossing, picks the turn that gets closest to the nearest cab outside my land
      const ahead = free(s, r.x + DX[r.dir], r.y + DY[r.dir], r);
      if (!atCross && ahead) { go(s, r, [0]); return; }
      let tx = r.corner[0], ty = r.corner[1], best = Infinity;
      for (const c of s.cabs) {
        if (s.owned[c.cell]) continue;
        const d = manhattan(r.x, r.y, c.x, c.y);
        if (d < best) { best = d; tx = Math.floor(c.x); ty = Math.floor(c.y); }
      }
      let pick = -1, pd = Infinity;
      for (const k of [0, 3, 1]) {
        const d = (r.dir + k) % 4, nx = r.x + DX[d], ny = r.y + DY[d];
        if (!free(s, nx, ny, r)) continue;
        const m = manhattan(nx, ny, tx, ty);
        if (m < pd) { pd = m; pick = k; }
      }
      go(s, r, pick >= 0 ? [pick] : [2]);
      return;
    }
    case 'tuktuk': {
      // zigzag: left, right, left, right at every crossing
      if (atCross) r.count++;
      const side = r.count % 2 ? 3 : 1;
      go(s, r, atCross ? [side, 0, 4 - side, 2] : [0, side, 4 - side, 2]);
      return;
    }
    case 'beetle': {
      // straight until something is in the way, then straight back; my land counts as in the way, so turf fences them in
      const ax = r.x + DX[r.dir], ay = r.y + DY[r.dir];
      if (ax >= 0 && ay >= 0 && ax < s.w && ay < s.h && s.owned[ay * s.w + ax] && !s.map.blocked[ay * s.w + ax])
        s.events.push({ type: 'bonk', rival: r.id, x: r.x + 0.5 + DX[r.dir] * 0.5, y: r.y + 0.5 + DY[r.dir] * 0.5 });
      go(s, r, [0, 2, 1, 3]);
      return;
    }
    case 'tram': {
      // rails: end to end and back, never steering, never stopping; my land is no wall to a tram
      if (r.x === r.route[r.leg][0] && r.y === r.route[r.leg][1]) {
        if (r.count === 0 && r.leg === r.route.length - 1) r.count = 1;
        else if (r.count === 1 && r.leg === 0) r.count = 0;
        r.leg += r.count === 0 ? 1 : -1;
      }
      r.dir = towards([r.x, r.y], r.route[r.leg]);
      r.nx = r.x + DX[r.dir]; r.ny = r.y + DY[r.dir];
      return;
    }
    case 'sedan': {
      // a timetable: corner to corner, a bow at every corner, never a shortcut
      const goal = r.route[r.leg];
      if (r.x === goal[0] && r.y === goal[1]) {
        r.wait = B.rivals.sedan.bow;
        r.leg = (r.leg + 1) % r.route.length;
        if (r.leg === 1) lap(s, r);
      }
      const next = r.route[r.leg];
      // after a skipped corner the next one can be diagonal: try along x, then along y, and never stare at a wall
      const opts = [next[0] > r.x ? 0 : next[0] < r.x ? 2 : -1, next[1] > r.y ? 1 : next[1] < r.y ? 3 : -1].filter((d) => d >= 0);
      r.dir = opts.find((d) => free(s, r.x + DX[d], r.y + DY[d])) ?? opts.find((d) => !s.map.blocked[(r.y + DY[d]) * s.w + r.x + DX[d]]) ?? opts[0] ?? r.dir;
      const nx = r.x + DX[r.dir], ny = r.y + DY[r.dir];
      if (s.map.blocked[ny * s.w + nx] || nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) { r.stuck = false; r.count = 0; go(s, r, [0, 1, 3, 2]); }
      else if (free(s, nx, ny)) { r.nx = nx; r.ny = ny; r.stuck = false; r.count = 0; }
      else if (s.owned[ny * s.w + nx] && !s.map.blocked[ny * s.w + nx] && ++r.count > 12) {
        // my land cut the timetable: it waits politely for a while (about 3 s), then gives up this corner and drives round
        r.leg = (r.leg + 1) % r.route.length; r.clean = false; r.stuck = false; r.count = 0;
        go(s, r, [0, 1, 3, 2]);
      } else {
        r.nx = r.x; r.ny = r.y; r.clean = false;
        if (!r.stuck) s.events.push({ type: 'polite', rival: r.id, x: r.x + 0.5, y: r.y + 0.5 });
        r.stuck = true;
      }
    }
  }
}

/** A sedan that finishes a full lap without being held up claims what's inside it. */
function lap(s: State, r: Rival) {
  const clean = r.clean;
  r.clean = true;
  if (!clean) return;
  const xs = r.route.map((p) => p[0]), ys = r.route.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let cells = 0;
  for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) {
    const i = y * s.w + x;
    if (s.owned[i] || s.rivalLand[i]) continue;
    s.rivalLand[i] = 1;
    cells++;
  }
  const lost = s.riders.filter((k) => s.rivalLand[k.cell]);
  s.riders = s.riders.filter((k) => !s.rivalLand[k.cell]);
  // riders inside a clean lap ride with the timetable: they count for them
  s.stolen += lost.length; s.taken += lost.length;
  if (s.stolen >= s.level.target) end(s, 'lost', 'race');
  if (cells || lost.length) s.events.push({ type: 'rivalLand', rival: r.id, cells, riders: lost.length, x: (x0 + x1) / 2 + 0.5, y: (y0 + y1) / 2 + 0.5 });
  fillRiders(s);
  let total = 0, open = 0;
  for (let i = 0; i < s.rivalLand.length; i++) if (!s.map.blocked[i]) { open++; if (s.rivalLand[i]) total++; }
  if (total >= open * B.rivals.sedan.loseShare) end(s, 'lost', 'land');
}

function stepRival(s: State, r: Rival) {
  if (r.wait > 0) { r.wait -= DT; return; }
  r.t += rivalSpeed(r.kind) * DT;
  while (r.t >= 1 && r.wait <= 0) {
    r.t -= 1;
    const px = r.x, py = r.y;
    r.x = r.nx; r.y = r.ny;
    if (CLAIMS.has(r.kind)) ring(s, r);
    decide(s, r, px, py);
  }
  if (r.t > 1) r.t = 1;
}

/** Where each old taxi will drive over the next few seconds if I change nothing: rivals only, on a copy.
 *  Their rules are fixed and use no dice, so this is exactly what happens unless my cabs get in the way. */
export function forecast(s: State, seconds: number): Map<number, Pt[]> {
  const c: State = {
    ...s, owned: s.owned.slice(), rivalLand: s.rivalLand.slice(), trail: s.trail.slice(), rtrail: s.rtrail.slice(),
    cabs: s.cabs.map((k) => ({ ...k, path: [...k.path], trail: [...k.trail] })),
    rivals: s.rivals.map((r) => ({ ...r, trail: [...r.trail], corner: [...r.corner] })),
    riders: s.riders.map((r) => ({ ...r })), events: [],
  };
  const out = new Map<number, Pt[]>(c.rivals.map((r) => [r.id, [{ x: r.nx + 0.5, y: r.ny + 0.5 }]]));
  for (let t = 0; t < seconds / DT && c.phase === 'play'; t++) {
    for (const r of c.rivals) {
      const nx = r.nx, ny = r.ny;
      stepRival(c, r);
      if (r.nx !== nx || r.ny !== ny) out.get(r.id)!.push({ x: r.nx + 0.5, y: r.ny + 0.5 });
    }
  }
  return out;
}

/** A land-ringing taxi arrives in a cell: back home closes its loop; out on the street it lays trail. */
function ring(s: State, r: Rival) {
  const cell = r.y * s.w + r.x;
  if (s.rivalLand[cell]) {
    r.based = true;
    if (r.trail.length) rivalCapture(s, r);
    r.homing = false;
    return;
  }
  if (!r.based) return;
  if (s.rtrail[cell] < 0) s.rtrail[cell] = r.id;
  if (r.trail[r.trail.length - 1] !== cell) r.trail.push(cell);
  if (r.trail.length >= B.rivalLand.roam) r.homing = true;
  if (r.trail.length >= B.rivalLand.giveUp) snip(s, r); // lost: the loop is dropped and it heads home to start again
}

/** A rival trail is broken: it vanishes and the taxi has to go home before it can try again. */
function snip(s: State, r: Rival) {
  for (const i of r.trail) if (s.rtrail[i] === r.id) s.rtrail[i] = -1;
  r.trail = [];
  r.homing = true;
}

/** A rival got home with a trail: the trail and everything it rings becomes theirs, mine included. */
function rivalCapture(s: State, r: Rival) {
  const { w, h, rivalLand, owned } = s, n = w * h;
  const got: number[] = [];
  let mine = 0;
  const take = (i: number) => { if (rivalLand[i]) return; rivalLand[i] = 1; got.push(i); if (owned[i]) { owned[i] = 0; mine++; } };
  for (const i of r.trail) { take(i); if (s.rtrail[i] === r.id) s.rtrail[i] = -1; }
  r.trail = [];
  // what the loop rings: cells that cannot reach the map edge or one of my cabs without crossing their land
  const seen = new Uint8Array(n), q: number[] = [];
  const seed = (i: number) => { if (!rivalLand[i] && !seen[i]) { seen[i] = 1; q.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  for (const c of s.cabs) seed(c.cell);
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % w, y = (i / w) | 0;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  for (let i = 0; i < n; i++) if (!rivalLand[i] && !seen[i]) take(i);
  // my open trails that are now inside their land stay open; their own other trails swallowed by it are gone
  for (const o of s.rivals) if (o !== r && o.trail.some((i) => rivalLand[i])) snip(s, o);
  const lost = s.riders.filter((k) => rivalLand[k.cell]);
  s.riders = s.riders.filter((k) => !rivalLand[k.cell]);
  s.stolen += lost.length; s.taken += lost.length;
  if (got.length) {
    let sx = 0, sy = 0;
    for (const i of got) { sx += i % w; sy += Math.floor(i / w); }
    s.events.push({ type: 'rivalLand', rival: r.id, cells: got.length, riders: lost.length, x: sx / got.length + 0.5, y: sy / got.length + 0.5, mine });
  }
  if (s.stolen >= s.level.target) end(s, 'lost', 'race');
  if (mine && !owned.some((v) => v === 1)) end(s, 'lost', 'land');
  fillRiders(s);
}

export const rivalPos = (r: Rival): Pt => {
  const t = Math.min(1, r.t);
  return { x: r.x + (r.nx - r.x) * t + 0.5, y: r.y + (r.ny - r.y) * t + 0.5 };
};

/** An old taxi hit my open trail, or my cab out on the street: that Cybercab is wrecked. */
function cut(s: State, c: Cab, r: Rival) {
  const p = rivalPos(r);
  s.events.push({ type: 'cut', cab: c.id, rival: r.id, kind: r.kind, x: p.x, y: p.y });
  s.wrecked++;
  tow(s, c);
}
function hits(s: State) {
  let took = false;
  for (const r of s.rivals) {
    const occ = r.t < 0.5 ? r.y * s.w + r.x : r.ny * s.w + r.nx;
    const p = rivalPos(r);
    // old taxis pick up any rider they drive over (tuk-tuks are always full of tourists)
    // tuk-tuks only stop where they turn: a rider waiting on a crossing is theirs
    // a tram's doors open on both sides: riders a lane either side of the rails get on too
    const wide = r.kind === 'tram' ? (r.dir % 2 === 0 ? [occ, occ - s.w, occ + s.w] : [occ, r.x > 0 ? occ - 1 : occ, r.x < s.w - 1 ? occ + 1 : occ]) : [occ];
    const st = B.rivals[r.kind].steals, k = st && (st !== 'corners' || s.map.cross[occ]) ? s.riders.findIndex((q) => wide.includes(q.cell)) : -1;
    if (k >= 0 && s.phase === 'play') {
      const q = s.riders[k];
      s.riders.splice(k, 1);
      s.stolen++;
      s.taken++;
      took = true;
      s.events.push({ type: 'stolen', rival: r.id, kind: r.kind, rider: q.id, x: p.x, y: p.y });
      if (s.stolen >= s.level.target) end(s, 'lost', 'race');
    }
    for (const c of [...s.cabs]) {
      if (c.immune > 0 || s.phase !== 'play') continue;
      const onTrail = s.trail[occ] === c.id;
      const onCab = !c.air && !s.owned[c.cell] && Math.hypot(c.x - p.x, c.y - p.y) < B.rivals[r.kind].hit;
      if (onTrail || onCab) cut(s, c, r);
    }
  }
  if (took) fillRiders(s);
}

/** Stars measure the lead: how few riders the old cabs got before I reached the target. */
export function starsFor(s: State): number {
  return s.stolen <= s.level.stars[0] ? 3 : s.stolen <= s.level.stars[1] ? 2 : 1;
}

export const clone = (s: State): State => {
  const map = s.map, level = s.level;
  const c = structuredClone({ ...s, map: null, level: null }) as unknown as State;
  c.map = map; c.level = level;
  return c;
};
