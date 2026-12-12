import { describe, it, expect } from 'vitest';
import { clampSteps, pickAt, riderSpot } from '../../src/city/pick';
import { recordResult } from '../../src/game/progress';
import { ctx, fresh, quiet, addRider, roadAt } from './td-helpers';

describe('city controller helpers', () => {
  it('clampSteps cuts long frames to 0.25 s of sim', () => {
    expect(clampSteps(0, 5, 0.05)).toEqual({ steps: 5, accum: 0 });
    const r = clampSteps(0.04, 0.02, 0.05);
    expect(r.steps).toBe(1);
    expect(r.accum).toBeCloseTo(0.01, 6);
  });
  it('pickAt prefers a rider over the pad next to it', () => {
    const c = ctx(); const s = quiet(fresh(c));
    const padCell = c.map.pads[0], curb = c.map.padCurb[0];
    const r = addRider(s, curb, roadAt(c, 0, 0));
    const spot = riderSpot(c.map, curb);
    expect(pickAt(s, c.map, spot)).toEqual({ kind: 'rider', id: r.id });
    const padCenter = { x: (padCell % c.map.w) + 0.5, y: Math.floor(padCell / c.map.w) + 0.5 };
    s.riders = [];
    expect(pickAt(s, c.map, padCenter)).toEqual({ kind: 'pad', pad: 0 });
    expect(pickAt(s, c.map, { x: 0.5, y: 0.5 })).toEqual({ kind: 'road', cell: 0 });
    expect(pickAt(s, c.map, null)).toEqual({ kind: 'none' });
  });
  it('recordResult keeps the higher stars and higher fares independently', () => {
    let p = recordResult({ levels: {} }, 'osl:base', 2, 3000);
    p = recordResult(p, 'osl:base', 1, 5000);
    expect(p.levels['osl:base']).toEqual({ stars: 2, bestFares: 5000 });
  });
});
