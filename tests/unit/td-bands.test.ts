// Balance contract for summer Oslo. Tune balance.json td and osl.json waves, never these bands.
import { describe, it, expect } from 'vitest';
import { runBot, parFor, waveSeconds, type BotName } from '../../src/game/td/bots';

const seeds = [1, 2, 3, 4, 5];
const runs = Object.fromEntries((['idle', 'random', 'greedy'] as BotName[]).map((b) => [b, seeds.map((s) => runBot(b, 'osl', s))]));
const mean = (b: BotName) => runs[b].reduce((a, r) => a + r.fares, 0) / seeds.length;

describe('summer Oslo bands', () => {
  it('idle bot fails summer Oslo by the end of wave 4 on every seed', () => {
    for (const r of runs.idle) { expect(r.won).toBe(false); expect(r.failedWave!).toBeLessThanOrEqual(3); }
  });
  it('greedy bot clears summer Oslo on every seed', () => {
    for (const r of runs.greedy) expect(r.won).toBe(true);
  });
  it('random bot lands between idle and greedy on mean fares', () => {
    expect(mean('random')).toBeGreaterThan(mean('idle'));
    expect(mean('random')).toBeLessThan(mean('greedy'));
  });
  it('greedy needs at least one meaningful action every 4 s of wave time', () => {
    expect(runs.greedy[0].actions).toBeGreaterThanOrEqual(Math.floor(waveSeconds('osl') / 4));
  });
  it('par is the greedy score and is stable', () => {
    expect(parFor('osl')).toBe(runs.greedy[0].fares);
  });
});
