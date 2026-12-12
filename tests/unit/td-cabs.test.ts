import { describe, it, expect } from 'vitest';
import { ctx, fresh, run, quiet, addRider, roadAt, dist } from './td-helpers';

describe('cabs', () => {
  it('cab outside every ring ignores a rider', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const r = addRider(s, roadAt(c, 0, 0), roadAt(c, 0, 12), { patience: 100, maxPatience: 100 });
    const out = run(s, c, 40).s;
    expect(out.riders.find((x) => x.id === r.id)!.claimedBy).toBeNull();
  });
  it('cab takes a rider inside the start ring', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const r = addRider(s, roadAt(c, 9, 9), roadAt(c, 0, 0));
    const out = run(s, c, 2).s;
    expect(out.riders.find((x) => x.id === r.id)!.claimedBy).not.toBeNull();
  });
  it('pickup then dropoff pays fare base plus distance', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const curb = roadAt(c, 9, 9), dest = roadAt(c, 3, 3);
    addRider(s, curb, dest, { patience: 1000, maxPatience: 1000 });
    const { s: out, events } = run(s, c, 600);
    expect(events.some((e) => e.kind === 'pickup')).toBe(true);
    expect(events.some((e) => e.kind === 'dropoff')).toBe(true);
    expect(out.fares).toBe(10 + 2 * dist(c, curb, dest));
  });
  it('battery drains per tile and a low cab goes to charge then returns to idle at 100', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const cab = s.cabs.find((x) => !x.gold)!;
    s.cabs = [cab]; cab.battery = 19;
    let out = run(s, c, 2).s;
    expect(out.cabs[0].mode).toBe('toCharger');
    out = run(out, c, 400).s;
    expect(out.cabs[0].battery).toBe(100);
    expect(out.cabs[0].mode).toBe('idle');
  });
  it('queues when stalls are full', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const cabs = s.cabs.filter((x) => !x.gold).slice(0, 3);
    s.cabs = cabs; cabs.forEach((x) => { x.battery = 19; });
    const targets = new Map<number, Set<number>>();
    let cur = s;
    for (let i = 0; i < 120; i++) {
      cur = run(cur, c, 1).s;
      for (const x of cur.cabs) { if (!targets.has(x.id)) targets.set(x.id, new Set()); if (x.chargerId !== null) targets.get(x.id)!.add(x.chargerId); }
    }
    expect(cur.cabs.filter((x) => x.mode === 'charging')).toHaveLength(2);
    expect(cur.cabs.filter((x) => x.mode === 'queued')).toHaveLength(1);
    for (const t of targets.values()) expect(t.size).toBeLessThanOrEqual(1);
  });
  it('flat cab stalls and is reported', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const cab = s.cabs.find((x) => !x.gold)!;
    s.cabs = [cab]; cab.battery = 1.5; cab.mode = 'toRider'; cab.target = roadAt(c, 0, 0);
    const { s: out, events } = run(s, c, 40);
    expect(events.some((e) => e.kind === 'flat')).toBe(true);
    expect(out.cabs[0].mode).toBe('stalled');
    expect(out.cabs[0].everFlat).toBe(true);
    const after = run(out, c, 5).s;
    expect([after.cabs[0].x, after.cabs[0].y]).toEqual([out.cabs[0].x, out.cabs[0].y]);
  });
  it('gold cab never drains and picks up riders it passes', () => {
    const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6;
    const gold = s.cabs.find((x) => x.gold)!;
    s.cabs = [gold];
    const curb = roadAt(c, 5, 0);
    addRider(s, curb, roadAt(c, 11, 12), { patience: 1000, maxPatience: 1000 });
    const { events, s: out } = run(s, c, 600, (i) => (i === 0 ? [{ type: 'goldTo', cell: roadAt(c, 0, 0) }] : []));
    expect(events.some((e) => e.kind === 'pickup' && e.cabId === gold.id)).toBe(true);
    expect(events.some((e) => e.kind === 'dropoff' && e.cabId === gold.id)).toBe(true);
    expect(out.cabs[0].battery).toBe(100);
  });
});
