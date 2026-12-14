// The balance contract. If one of these fails, tune balance.json; never loosen the bands.
import { describe, expect, it } from 'vitest';
import B from '../src/balance.json';
import { play } from '../src/sim/bots';
import type { Level } from '../src/sim/sim';

const LEVELS = B.levels as Level[];

describe('balance bands', () => {
  it('doing nothing loses every level, and not too slowly', () => {
    for (const l of LEVELS) {
      const r = play(l, 'idle');
      expect(r.phase, l.id).toBe('lost');
      expect(r.time, `${l.id} idle should lose inside 2 minutes`).toBeLessThan(120);
    }
  });

  it('the smart bot wins every level on its own seed', () => {
    for (const l of LEVELS) expect(play(l, 'smart').phase, l.id).toBe('won');
  }, 120000);

  it('a slow, human-paced player wins most of the first city on every seed tried', () => {
    let wins = 0;
    for (const l of LEVELS.filter((x) => x.city === 'ny')) for (const k of [0, 1, 2]) if (play(l, 'human', l.seed + k * 101).phase === 'won') wins++;
    expect(wins).toBeGreaterThanOrEqual(9);
  }, 120000);

  it('scribbling without looking loses more often than it wins after the first city', () => {
    let wins = 0, n = 0;
    for (const l of LEVELS.filter((x) => x.city !== 'ny')) { n++; if (play(l, 'reckless').phase === 'won') wins++; }
    expect(wins / n).toBeLessThan(0.5);
  }, 120000);
});
