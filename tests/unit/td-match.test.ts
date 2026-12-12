import { describe, it, expect } from 'vitest';
import { step } from '../../src/game/td/match';
import { ctx, fresh, run, quiet, addRider, roadAt } from './td-helpers';

describe('match basics', () => {
  it('new match starts in build with one charger, gold cab and startCabs cabs', () => {
    const c = ctx(); const s = fresh(c);
    expect(s.phase).toBe('build');
    expect(s.chargers).toHaveLength(1);
    expect(s.cabs.filter((x) => x.gold)).toHaveLength(1);
    expect(s.cabs).toHaveLength(1 + c.bal.startCabs);
    expect(s.cash).toBe(150);
    expect(s.trust).toBe(20);
  });
  it('step is pure', () => {
    const c = ctx(); const s = fresh(c);
    const before = JSON.stringify(s);
    step(s, [{ type: 'startWave' }], c);
    expect(JSON.stringify(s)).toBe(before);
  });
  it('same seed same run', () => {
    const c = ctx();
    const a = run(fresh(c, 3), c, 400, (i) => (i === 0 ? [{ type: 'startWave' }] : [])).s;
    const b = run(fresh(c, 3), c, 400, (i) => (i === 0 ? [{ type: 'startWave' }] : [])).s;
    expect(a).toEqual(b);
  });
  it('break timer starts the wave on its own', () => {
    const c = ctx();
    const { events } = run(fresh(c), c, Math.ceil(c.bal.breakSeconds / c.bal.step) + 1);
    expect(events.some((e) => e.kind === 'waveStart')).toBe(true);
  });
  it('unattended rider times out and costs trust', () => {
    const c = ctx(); let s = quiet(fresh(c));
    s.cabs = [];
    addRider(s, roadAt(c, 0, 0), roadAt(c, 11, 12));
    s.phaseT = -1e6;
    const r = run(s, c, Math.ceil(20 / c.bal.step) + 2);
    expect(r.events.some((e) => e.kind === 'lost')).toBe(true);
    expect(r.s.trust).toBe(19);
  });
  it('trust zero fails', () => {
    const c = ctx(); const s = quiet(fresh(c));
    s.cabs = []; s.trust = 1; s.phaseT = -1e6;
    addRider(s, roadAt(c, 0, 0), roadAt(c, 11, 12), { patience: 0.01 });
    const n = step(s, [], c);
    expect(n.phase).toBe('lost');
    expect(n.events.some((e) => e.kind === 'failed')).toBe(true);
  });
  it('wave ends after its time with nobody waiting, and the last wave wins', () => {
    const c = ctx(); const s = quiet(fresh(c));
    s.wave = c.recipe.waves.length - 1;
    s.phaseT = c.recipe.waves[s.wave].duration;
    const n = step(s, [], c);
    expect(n.phase).toBe('won');
  });
});
