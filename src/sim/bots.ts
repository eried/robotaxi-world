// Bots that play levels through the same command() a player uses. They set the balance bands.
import { nearest } from './path';
import { clone, command, DT, newGame, rand, starsFor, step, type Level, type State } from './sim';

export type BotName = 'idle' | 'reckless' | 'human' | 'smart';
export interface Result { level: string; bot: BotName; phase: string; why?: string; time: number; served: number; stolen: number; stars: number; cuts: number }

export interface Mind { rng: number }

function candidates(s: State, cab: { cell: number }, m: Mind, k: number): number[][] {
  const out: number[][] = [];
  const cx = cab.cell % s.w, cy = Math.floor(cab.cell / s.w);
  const open = (i: number) => !s.map.blocked[i] && !s.owned[i];
  const pickNear = (x: number, y: number, lo: number, hi: number) => {
    for (let t = 0; t < 60; t++) {
      const nx = x + Math.round((rand(m) * 2 - 1) * hi), ny = y + Math.round((rand(m) * 2 - 1) * hi);
      if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) continue;
      const d = Math.abs(nx - x) + Math.abs(ny - y), i = ny * s.w + nx;
      if (d >= lo && d <= hi && open(i)) return i;
    }
    return -1;
  };
  for (let n = 0; n < k; n++) {
    const reach = 4 + Math.floor(rand(m) * 8);
    const a = pickNear(cx, cy, 3, reach);
    if (a < 0) continue;
    const pts = [a];
    if (rand(m) < 0.7) {
      const b = pickNear(a % s.w, Math.floor(a / s.w), 3, reach);
      if (b >= 0) pts.push(b);
    }
    const last = pts[pts.length - 1];
    pts.push(nearest(s.w, s.h, last, (i) => !!s.owned[i] && !s.map.blocked[i]));
    out.push(pts);
  }
  return out;
}

const toPts = (s: State, cells: number[]) => cells.map((i) => ({ x: (i % s.w) + 0.5, y: Math.floor(i / s.w) + 0.5 }));

/** Plays the plan forward on a copy and scores it: riders and land gained, minus time, and a big minus for a cut. */
function rollout(s: State, cabId: number, cells: number[]): number {
  const c = clone(s);
  command(c, cabId, toPts(c, cells));
  let riders = 0, land = 0;
  for (let t = 0; t < 25 / DT; t++) {
    step(c);
    for (const e of c.events) {
      if (e.type === 'cut' && e.cab === cabId) return -100;
      if (e.type === 'towed' && e.cab === cabId) return -150;
      if (e.type === 'capture' && e.cab === cabId) { riders += e.riders.length; land += e.cells.length; }
    }
    if (c.phase === 'won') return 1000 - t * DT;
    if (c.phase === 'lost') return -200;
    const me = c.cabs.find((k) => k.id === cabId);
    if (!me) return -150;
    if (!me.path.length && !me.trail.length && c.owned[me.cell]) return riders * 20 + land * 0.25 - t * DT;
  }
  return -50;
}

function best(s: State, cabId: number, opts: number[][]): number[] | null {
  let top = 0, plan: number[] | null = null;
  for (const o of opts) {
    const sc = rollout(s, cabId, o);
    if (sc > top) { top = sc; plan = o; }
  }
  return plan;
}

/** The smart bot's pick of flags for one cab, as board points, or null if nothing looks safe. */
export function suggest(s: State, cabId: number, m: Mind) {
  const cab = s.cabs.find((c) => c.id === cabId);
  if (!cab) return null;
  const plan = best(s, cabId, candidates(s, cab, m, 18));
  return plan && toPts(s, plan);
}

// human: thinks every 1.5 s, moves one cab per thought, weighs only a few loops
export function act(s: State, bot: BotName, m: Mind) {
  if (bot === 'idle' || s.tick % (bot === 'human' ? 90 : 15)) return;
  for (const cab of s.cabs) {
    if (cab.path.length || cab.limp || !s.owned[cab.cell] || cab.battery < (bot === 'human' ? 70 : 85)) continue;
    const opts = candidates(s, cab, m, bot === 'smart' ? 18 : bot === 'human' ? 5 : 1);
    if (!opts.length) continue;
    if (bot === 'reckless') { command(s, cab.id, toPts(s, opts[0])); continue; }
    const plan = best(s, cab.id, opts);
    if (plan) { command(s, cab.id, toPts(s, plan)); if (bot === 'human') return; }
  }
}

export function play(level: Level, bot: BotName, seed = level.seed): Result {
  const s = newGame(level, seed);
  const m: Mind = { rng: seed ^ 0x5bd1e995 };
  let cuts = 0;
  while (s.phase === 'play') {
    act(s, bot, m);
    step(s);
    for (const e of s.events) if (e.type === 'cut') cuts++;
  }
  return { level: level.id, bot, phase: s.phase, why: s.why, time: Math.round(s.tick * DT), served: s.served, stolen: s.stolen, stars: s.phase === 'won' ? starsFor(s) : 0, cuts };
}
