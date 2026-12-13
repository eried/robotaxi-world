// Balance contract for Oslo. Tune balance.json turf, never these bands.
import { describe, it, expect } from 'vitest';
import { runBot } from '../../src/game/turf/bots';
import { makeCtx, TURF } from '../../src/game/turf/rules';

const ctx = makeCtx('osl');
const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe('Oslo balance bands', () => {
  it('doing nothing loses, mostly to a rival taking three zones', () => {
    const r = seeds.map((s) => runBot(ctx, 'idle', s));
    expect(r.every((x) => !x.won)).toBe(true);
    expect(r.filter((x) => x.lostReason !== 'time').length).toBeGreaterThanOrEqual(7);
  });
  it('scribbling loses', () => {
    expect(seeds.map((s) => runBot(ctx, 'random', s)).filter((x) => x.won)).toHaveLength(0);
  });
  it('a sensible player wins most cities, with rounds to spare', () => {
    const r = seeds.map((s) => runBot(ctx, 'greedy', s));
    const wins = r.filter((x) => x.won);
    expect(wins.length).toBeGreaterThanOrEqual(7);
    expect(wins.length).toBeLessThanOrEqual(10);
    const avg = wins.reduce((a, x) => a + x.rounds, 0) / wins.length;
    expect(avg).toBeGreaterThan(8);
    expect(avg).toBeLessThan(TURF.rounds - 3);
  });
  it('blocking rivals with your lines wins faster than fares alone', () => {
    const avg = (bot: 'greedy' | 'blocker') => {
      const w = seeds.map((s) => runBot(ctx, bot, s)).filter((x) => x.won);
      return w.reduce((a, x) => a + x.rounds, 0) / Math.max(1, w.length);
    };
    expect(avg('blocker')).toBeLessThan(avg('greedy'));
  });
});
