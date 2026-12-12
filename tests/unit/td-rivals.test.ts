import { describe, it, expect } from 'vitest';
import { spawnRival } from '../../src/game/td/agents';
import { step } from '../../src/game/td/match';
import { ctx, fresh, run, quiet, addRider, roadAt } from './td-helpers';

function setup() {
  const c = ctx(); const s = quiet(fresh(c)); s.phaseT = -1e6; s.cabs = [];
  return { c, s };
}

describe('rivals', () => {
  it('rival grabs an impatient unclaimed rider and costs trust', () => {
    const { c, s } = setup();
    addRider(s, roadAt(c, 3, 3), roadAt(c, 11, 12), { patience: 9, maxPatience: 20 });
    spawnRival(s, c, 'oldYellow');
    const { s: out, events } = run(s, c, 400);
    expect(events.some((e) => e.kind === 'stolen')).toBe(true);
    expect(out.trust).toBe(19);
  });
  it('rival ignores riders a cab of yours is heading to', () => {
    const { c, s } = setup();
    const r = addRider(s, roadAt(c, 3, 3), roadAt(c, 11, 12), { patience: 9, maxPatience: 20 });
    r.claimedBy = 999;
    spawnRival(s, c, 'oldYellow');
    const out = step(s, [], c);
    expect(out.rivals[0].riderId).toBeNull();
  });
  it('two rivals never target the same rider', () => {
    const { c, s } = setup();
    addRider(s, roadAt(c, 3, 3), roadAt(c, 11, 12), { patience: 9, maxPatience: 20 });
    spawnRival(s, c, 'oldYellow'); spawnRival(s, c, 'oldYellow');
    const out = step(s, [], c);
    expect(out.rivals.filter((x) => x.riderId !== null)).toHaveLength(1);
  });
  it('rival commits its target before moving', () => {
    const { c, s } = setup();
    const r = addRider(s, roadAt(c, 3, 3), roadAt(c, 11, 12), { patience: 9, maxPatience: 20 });
    spawnRival(s, c, 'oldYellow');
    const out = step(s, [], c);
    expect(out.rivals[0].target).toBe(r.curb);
  });
  it('kerbside parks on your curb and blocks pickups there; old yellow never parks', () => {
    const { c, s } = setup();
    spawnRival(s, c, 'kerbside'); spawnRival(s, c, 'oldYellow');
    const out = run(s, c, 600).s;
    const kb = out.rivals.find((x) => x.company === 'kerbside')!;
    expect(kb.mode).toBe('parked');
    expect(kb.cell).toBe(c.map.padCurb[c.map.startPad]);
    expect(out.rivals.find((x) => x.company === 'oldYellow')!.mode).not.toBe('parked');
    // a cab sent to a rider on that curb waits without picking up
    const cab = fresh(c).cabs.find((x) => !x.gold)!;
    out.cabs = [cab];
    const r = addRider(out, kb.cell, roadAt(c, 0, 0), { patience: 1000, maxPatience: 1000, priority: true });
    const later = run(out, c, 200);
    expect(later.events.some((e) => e.kind === 'pickup' && e.riderId === r.id)).toBe(false);
  });
  it('rivals leave the board after a drop', () => {
    const { c, s } = setup();
    addRider(s, roadAt(c, 3, 3), roadAt(c, 6, 6), { patience: 9, maxPatience: 20 });
    spawnRival(s, c, 'oldYellow');
    const out = run(s, c, 400, (i, st) => { if (i === 300) { for (const rv of st.rivals) if (rv.mode === 'enter') { rv.mode = 'leave'; rv.target = c.map.edges[0]; } } return []; }).s;
    expect(out.rivals).toHaveLength(0);
  });
});
