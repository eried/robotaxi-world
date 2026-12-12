// Headless bots that play a city. Their results are the balance contract (see tests/unit/td-bands.test.ts).

import { makeCtx, newMatch, step } from './match';
import { manhattan, built } from './agents';
import { makeRng } from './rng';
import { Tile } from './grid';
import type { Input, MatchCtx, MatchState } from './types';

export type BotName = 'idle' | 'greedy' | 'random';

export interface BotResult { bot: BotName; seed: number; won: boolean; failedWave: number | null; fares: number; trust: number; anyFlat: boolean; actions: number }

export const waveSeconds = (recipeId: string) => makeCtx(recipeId).recipe.waves.reduce((a, w) => a + w.duration, 0);

function padScore(s: MatchState, ctx: MatchCtx, pad: number): number {
  const w = ctx.recipe.waves[Math.min(s.wave, ctx.recipe.waves.length - 1)];
  let n = 0;
  for (const sp of w.spawns) {
    const h = ctx.map.hotspots.find((x) => x.id === sp.hotspot)!;
    if (manhattan(ctx, ctx.map.pads[pad], h.curb) <= ctx.bal.charger.ring) n += sp.count * (sp.kind === 'group' ? 4 : 1);
  }
  // already covered hotspots are worth less
  const covered = s.chargers.filter(built).some((c) => manhattan(ctx, ctx.map.pads[c.pad], ctx.map.pads[pad]) <= ctx.bal.charger.ring);
  return covered ? n * 0.3 : n;
}

function greedy(s: MatchState, ctx: MatchCtx, lastBuildWave: { w: number }, sinceTap: { t: number }): Input[] {
  const out: Input[] = [];
  const { bal, map } = ctx;
  if (s.phase === 'build' && lastBuildWave.w !== s.wave) {
    lastBuildWave.w = s.wave;
    let cash = s.cash;
    const taken = new Set(s.chargers.map((c) => c.pad));
    const ranked = map.pads.map((_, i) => i).filter((i) => !taken.has(i)).sort((a, b) => padScore(s, ctx, b) - padScore(s, ctx, a));
    for (const p of ranked) {
      if (cash < bal.charger.cost || padScore(s, ctx, p) <= 0) break;
      out.push({ type: 'build', pad: p });
      cash -= bal.charger.cost;
    }
    let cabs = s.cabs.length;
    while (cash >= bal.cabCost && cabs < bal.fleetCap + 1) { out.push({ type: 'buyCab' }); cash -= bal.cabCost; cabs++; }
    out.push({ type: 'startWave' });
  }
  if (s.phase === 'wave') {
    if (s.events.some((e) => e.kind === 'waveStart')) {
      const w = ctx.recipe.waves[s.wave];
      const top = [...w.spawns].sort((a, b) => b.count - a.count)[0];
      out.push({ type: 'goldTo', cell: map.hotspots.find((h) => h.id === top.hotspot)!.curb });
    }
    sinceTap.t += bal.step;
    if (sinceTap.t >= 2) {
      const waiting = s.riders.filter((r) => r.state === 'waiting' && !r.priority);
      if (waiting.length) {
        sinceTap.t = 0;
        out.push({ type: 'tapRider', id: waiting.reduce((a, b) => (b.patience < a.patience ? b : a)).id });
      }
    }
  }
  return out;
}

function random(s: MatchState, ctx: MatchCtx, rng: () => number, since: { t: number }): Input[] {
  since.t += ctx.bal.step;
  if (since.t < 3) return [];
  since.t = 0;
  const roads: number[] = [];
  for (let i = 0; i < ctx.map.tiles.length; i++) if (ctx.map.tiles[i] === Tile.Road) roads.push(i);
  const waiting = s.riders.filter((r) => r.state === 'waiting');
  const opts: (() => Input)[] = [
    () => ({ type: 'build', pad: Math.floor(rng() * ctx.map.pads.length) }),
    () => ({ type: 'goldTo', cell: roads[Math.floor(rng() * roads.length)] }),
    () => ({ type: 'buyCab' }),
    () => ({ type: 'startWave' }),
  ];
  if (waiting.length) opts.push(() => ({ type: 'tapRider', id: waiting[Math.floor(rng() * waiting.length)].id }));
  return [opts[Math.floor(rng() * opts.length)]()];
}

export function runBot(bot: BotName, recipeId: string, seed: number): BotResult {
  const ctx = makeCtx(recipeId);
  let s = newMatch(ctx, seed);
  const rng = makeRng(seed * 7919 + 1);
  const lastBuild = { w: -1 }, since = { t: 0 };
  let actions = 0;
  let failedWave: number | null = null;
  const maxSteps = Math.ceil((20 * 60) / ctx.bal.step);
  for (let i = 0; i < maxSteps && s.phase !== 'won' && s.phase !== 'lost'; i++) {
    const inputs = bot === 'greedy' ? greedy(s, ctx, lastBuild, since) : bot === 'random' ? random(s, ctx, rng, since) : [];
    actions += inputs.filter((x) => x.type !== 'startWave' && x.type !== 'buyCab').length;
    s = step(s, inputs, ctx);
    if (s.phase === 'lost') failedWave = s.wave;
  }
  return { bot, seed, won: s.phase === 'won', failedWave, fares: s.fares, trust: s.trust, anyFlat: s.cabs.some((c) => c.everFlat), actions };
}

const parCache = new Map<string, number>();
export function parFor(recipeId: string): number {
  if (!parCache.has(recipeId)) parCache.set(recipeId, runBot('greedy', recipeId, 1).fares);
  return parCache.get(recipeId)!;
}
