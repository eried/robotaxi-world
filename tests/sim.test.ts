import { describe, expect, it } from 'vitest';
import B from '../src/balance.json';
import { command, DT, newGame, step, type Level, type State } from '../src/sim/sim';

const NY1 = B.levels[0] as Level;
const level = (over: Partial<Level>): Level => ({ ...NY1, ...over });
const run = (s: State, seconds: number) => { for (let i = 0; i < seconds / DT; i++) step(s); };
const cell = (s: State, x: number, y: number) => y * s.w + x;

describe('yellow cab rule', () => {
  it('turns right on the third crossing and never before', () => {
    const s = newGame(level({ rivals: [[13, 0, 0, 0]] }));
    const r = s.rivals[0];
    let guard = 0;
    while (r.dir === 0 && guard++ < 2000) step(s);
    // crossings at x 18, 24, 30: the third one turns it south
    expect(r.x).toBe(30);
    expect(r.dir).toBe(1);
  });

  it('turns right when the street ahead is blocked by my land', () => {
    const s = newGame(level({ rivals: [[8, 21, 2, 0]] })); // heading west into home (x 0..7)
    const r = s.rivals[0];
    step(s);
    expect(r.dir).toBe(3); // west is blocked, right of west is north
  });
});

describe('capture', () => {
  it('closing a loop takes the enclosed block and serves riders inside it', () => {
    const s = newGame(level({ rivals: [] }));
    s.riders = [{ id: 999, cell: cell(s, 1, 13) }];
    const id = s.cabs[0].id;
    command(s, id, 0.5, 10.5); run(s, 1.5);
    command(s, id, 7.5, 10.5); run(s, 1.5);
    command(s, id, 7.5, 18.5); run(s, 1.5);
    expect(s.owned[cell(s, 3, 13)]).toBe(1);
    expect(s.owned[cell(s, 1, 13)]).toBe(1);
    expect(s.served).toBe(1);
    expect(s.cabs[0].trail).toEqual([]);
  });

  it('a rival touching the open trail wipes it and costs battery', () => {
    const s = newGame(level({ rivals: [] }));
    const c = s.cabs[0];
    command(s, c.id, 0.5, 8.5); run(s, 2);
    expect(c.trail.length).toBeGreaterThan(5);
    s.rivals.push({ id: 500, kind: 'yellow', x: 0, y: 12, nx: 0, ny: 12, t: 0, dir: 3, count: 0 });
    const before = c.battery;
    step(s);
    expect(c.trail).toEqual([]);
    expect(c.battery).toBeLessThan(before - 30);
    expect(c.limp).toBe(true);
  });
});

describe('determinism', () => {
  it('same seed and same commands give the same match', () => {
    const play = () => {
      const s = newGame(NY1);
      for (let t = 0; t < 4000; t++) {
        if (t % 300 === 0) s.cabs.forEach((c, k) => command(s, c.id, (t / 7 + k * 11) % 32, (t / 13 + k * 5) % 22));
        step(s);
      }
      return JSON.stringify({ c: s.cabs.map((c) => [c.x, c.y, c.battery]), r: s.rivals, o: [...s.owned].join(''), served: s.served, ph: s.phase });
    };
    expect(play()).toBe(play());
  });
});
