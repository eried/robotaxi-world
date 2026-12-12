import { describe, it, expect } from 'vitest';
import { step, starsFor } from '../../src/game/td/match';
import { ctx, fresh, run, quiet, addRider, roadAt } from './td-helpers';

describe('inputs', () => {
  it('tap makes a rider priority and steals the nearest free cab', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const r = addRider(s, roadAt(c, 0, 0), roadAt(c, 11, 12), { patience: 100, maxPatience: 100 });
    const out = step(s, [{ type: 'tapRider', id: r.id }], c);
    const rr = out.riders.find((x) => x.id === r.id)!;
    expect(rr.priority).toBe(true);
    expect(rr.claimedBy).not.toBeNull();
    expect(out.cabs.find((x) => x.id === rr.claimedBy)!.gold).toBe(false);
  });
  it('ignores stale tapRider', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const r = addRider(s, roadAt(c, 0, 0), roadAt(c, 11, 12), { state: 'done' });
    const a = step(s, [{ type: 'tapRider', id: r.id }, { type: 'tapRider', id: 99999 }], c);
    const b = step(s, [], c);
    expect(a).toEqual(b);
    expect(a.events).toHaveLength(0);
  });
  it('rejects bad builds', () => {
    const c = ctx(); const s = fresh(c);
    for (const [pad, reason, cash] of [[c.map.startPad, 'occupied', 500], [99, 'not a pad', 500], [0, 'cash', 10]] as const) {
      const t = { ...s, cash };
      const n = step(t, [{ type: 'build', pad }], c);
      expect(n.cash).toBe(cash);
      expect(n.events.filter((e) => e.kind === 'rejected')).toEqual([{ kind: 'rejected', reason }]);
    }
  });
  it('charger has no ring until built', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6; s.cash = 500;
    const pad = c.map.pads.findIndex((_, i) => i !== c.map.startPad && c.map.padCurb[i] === roadAt(c, 3, 1));
    const far = pad >= 0 ? pad : 0;
    let n = step(s, [{ type: 'build', pad: far }], c);
    expect(n.cash).toBe(400);
    expect(n.chargers.find((x) => x.pad === far)!.buildLeft).toBeGreaterThan(0);
    const { events } = run(n, c, Math.ceil(c.bal.charger.buildSeconds / c.bal.step) + 1);
    expect(events.some((e) => e.kind === 'built' && e.pad === far)).toBe(true);
  });
  it('goldTo rejects water and accepts road', () => {
    const c = ctx(); const s = fresh(c);
    const water = 15 * c.map.w;
    expect(step(s, [{ type: 'goldTo', cell: water }], c).events).toEqual([{ kind: 'rejected', reason: 'not a road' }]);
    const n = step(s, [{ type: 'goldTo', cell: roadAt(c, 0, 0) }], c);
    expect(n.cabs.find((x) => x.gold)!.mode).toBe('manual');
  });
  it('buyCab only between waves and under the cap', () => {
    const c = ctx(); const s = fresh(c); s.cash = 10000;
    expect(step(s, [{ type: 'buyCab' }], c).cabs).toHaveLength(s.cabs.length + 1);
    expect(step(quiet(s), [{ type: 'buyCab' }], c).cabs).toHaveLength(s.cabs.length);
    const full = { ...s, cabs: Array.from({ length: c.bal.fleetCap + 1 }, () => s.cabs[1]) };
    expect(step(full, [{ type: 'buyCab' }], c).cabs).toHaveLength(c.bal.fleetCap + 1);
  });
});

describe('stars', () => {
  const c = ctx();
  const base = fresh(c);
  it('scores 0 to 3', () => {
    expect(starsFor({ ...base, phase: 'lost' }, 100)).toBe(0);
    expect(starsFor({ ...base, phase: 'won', fares: 50, trust: 20 }, 100)).toBe(1);
    expect(starsFor({ ...base, phase: 'won', fares: 100, trust: 10 }, 100)).toBe(2);
    expect(starsFor({ ...base, phase: 'won', fares: 100, trust: 15 }, 100)).toBe(3);
    const flat = base.cabs.map((x, i) => ({ ...x, everFlat: i === 1 }));
    expect(starsFor({ ...base, cabs: flat, phase: 'won', fares: 100, trust: 15 }, 100)).toBe(2);
  });
});
