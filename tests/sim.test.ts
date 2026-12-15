import { describe, expect, it } from 'vitest';
import B from '../src/balance.json';
import { cityMap, CITY_IDS } from '../src/sim/map';
import { command, forecast, hold, DT, newGame, step, type Level, type RivalDef, type State } from '../src/sim/sim';

const LEVELS = B.levels as Level[];
const NY1 = LEVELS[0];
const level = (over: Partial<Level>): Level => ({ ...NY1, ...over });
const run = (s: State, seconds: number) => { for (let i = 0; i < seconds / DT; i++) step(s); };
const cell = (s: State, x: number, y: number) => y * s.w + x;
// one rival with its turning rule alone: no depot, so it never heads home
const only = (r: RivalDef) => { const s = newGame(level({ rivals: [r] })); s.rivalLand.fill(0); return s; };

describe('maps', () => {
  it('every city parses, and crossings sit where two streets meet', () => {
    for (const id of CITY_IDS) {
      const m = cityMap(id);
      expect(m.w).toBe(32);
      expect(m.h).toBe(22);
    }
    const ny = cityMap('ny');
    expect(ny.cross[6 * 32 + 6]).toBe(1); // avenue meets street
    expect(ny.cross[3 * 32 + 6]).toBe(0); // plain avenue
  });

  it('every level starts its cars on streets, cabs inside home, rivals outside', () => {
    for (const l of LEVELS) {
      const s = newGame(l);
      for (const c of s.cabs) expect(s.owned[c.cell], `${l.id} cab`).toBe(1);
      for (const r of s.rivals) {
        expect(s.map.blocked[cell(s, r.x, r.y)], `${l.id} ${r.kind}`).toBe(0);
        expect(s.owned[cell(s, r.x, r.y)], `${l.id} ${r.kind} in home`).toBe(0);
      }
      expect(s.riders.length).toBe(B.riders.onMap);
    }
  });
});

describe('rival rules', () => {
  it('trams: every route is two street ends on one straight line', () => {
    for (const l of LEVELS) for (const r of l.rivals) if (r.kind === 'tram') {
      const m = cityMap(l.city), [[ax, ay], [bx, by]] = r.route!;
      expect(r.route!.length, l.id).toBe(2);
      expect(ax === bx || ay === by, `${l.id} straight`).toBe(true);
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++)
        expect(m.blocked[y * m.w + x], `${l.id} rail at ${x},${y}`).toBe(0);
    }
  });

  it('a tram runs end to end and back, straight through my land, and takes riders beside the rails', () => {
    const oslo = LEVELS.find((l) => l.id === 'oslo1')!;
    const s = newGame({ ...oslo, rivals: [{ kind: 'tram', route: [[0, 8], [31, 8]] }] });
    const t = s.rivals[0];
    for (let x = 10; x <= 12; x++) s.owned[cell(s, x, 8)] = 1; // my land across its line
    s.riders = [{ id: 901, cell: cell(s, 20, 9), born: s.tick }, { id: 902, cell: cell(s, 20, 11), born: s.tick }];
    let far = false, ys = new Set<number>();
    for (let i = 0; i < 20 / DT && !(far && t.x === 0); i++) { step(s); ys.add(t.y); if (t.x === 31) far = true; }
    expect(far).toBe(true);
    expect(t.x).toBe(0);
    expect([...ys]).toEqual([8]);
    const ids = s.riders.map((r) => r.id);
    expect(ids).not.toContain(901); // one lane beside the rails
    expect(ids).toContain(902); // two lanes away is safe
  });

  it('yellow cab turns right on the third crossing and never before', () => {
    const s = only({ kind: 'yellow', at: [13, 0], dir: 0, count: 0 });
    const r = s.rivals[0];
    let guard = 0;
    while (r.dir === 0 && guard++ < 2000) step(s);
    expect(r.x).toBe(30); // crossings at x 18, 24, 30
    expect(r.dir).toBe(1);
  });

  it('my land is no wall to a yellow cab: it drives straight in', () => {
    const s = only({ kind: 'yellow', at: [8, 21], dir: 2 });
    step(s);
    expect(s.rivals[0].dir).toBe(2);
    for (let i = 0; i < 40; i++) step(s);
    expect(s.owned[cell(s, s.rivals[0].x, s.rivals[0].y)]).toBe(1);
  });

  it('old taxis head for their blue depot, loop out, and take what they ring, my land included', () => {
    const s = newGame(level({ rivals: [{ kind: 'yellow', at: [31, 0], dir: 2 }] }));
    const depot = s.rivalLand.reduce((a, b) => a + b, 0);
    expect(depot).toBeGreaterThan(0);
    const mineBefore = s.owned.reduce((a, b) => a + b, 0);
    let claimed = 0;
    for (let i = 0; i < 90 / DT && !claimed; i++) { step(s); for (const e of s.events) if (e.type === 'rivalLand') claimed += e.cells; }
    expect(claimed).toBeGreaterThan(0);
    expect(s.rivalLand.reduce((a, b) => a + b, 0)).toBeGreaterThan(depot);
    // nothing of mine is both mine and theirs
    for (let i = 0; i < s.owned.length; i++) expect(s.owned[i] && s.rivalLand[i]).toBeFalsy();
    expect(s.owned.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(mineBefore);
  });

  it('my cab driving over a rival trail snaps it, and it has to go home to start again', () => {
    const s = newGame(level({ rivals: [{ kind: 'yellow', at: [31, 0], dir: 2 }] }));
    const r = s.rivals[0];
    for (let i = 0; i < 90 / DT && r.trail.length < 4; i++) step(s);
    expect(r.trail.length).toBeGreaterThanOrEqual(4);
    const at = r.trail[1], c = s.cabs[0];
    c.x = (at % s.w) + 0.5; c.y = Math.floor(at / s.w) + 0.5; c.path = [{ x: c.x + 0.01, y: c.y }];
    step(s);
    expect(s.events.some((e) => e.type === 'snip')).toBe(true);
    expect(r.trail.length).toBe(0);
    expect(r.homing).toBe(true);
    expect([...s.rtrail].every((v) => v !== r.id)).toBe(true);
  });

  it('black cab picks, at a crossing, the turn closest to a cab outside my land, else its corner', () => {
    const decideAt18 = (t: State) => { for (let i = 0; i < 200 && t.rivals[0].x < 18; i++) step(t); return t.rivals[0].dir; };
    const s = only({ kind: 'black', at: [17, 5], dir: 0, corner: [31, 0] });
    expect(decideAt18(s)).toBe(0); // nobody out: east and north tie for the corner, straight wins
    const t = only({ kind: 'black', at: [17, 5], dir: 0, corner: [31, 0] });
    const c = t.cabs[0];
    c.x = 0.5; c.y = 8.5; c.cell = cell(t, 0, 8); // a cab out on the west avenue
    c.path = [{ x: 0.5, y: 8.5 }];
    expect(decideAt18(t)).toBe(1); // south gets closest to it
  });

  it('tuk-tuk alternates right and left at crossings', () => {
    const s = newGame({ ...LEVELS.find((l) => l.id === 'bangkok1')!, rivals: [{ kind: 'tuktuk', at: [16, 0], dir: 0, count: 0 }] });
    const r = s.rivals[0];
    const turns: number[] = [];
    let last = r.dir;
    for (let i = 0; i < 3000 && turns.length < 2; i++) {
      step(s);
      if (r.dir !== last) { turns.push((r.dir - last + 4) % 4); last = r.dir; }
    }
    expect(turns).toEqual([1, 3]);
  });

  it('beetle drives straight back when blocked', () => {
    const s = newGame({ ...LEVELS.find((l) => l.id === 'mexico1')!, rivals: [{ kind: 'beetle', at: [3, 0], dir: 2 }] });
    const r = s.rivals[0];
    for (let i = 0; i < 120 && r.dir === 2; i++) step(s);
    expect(r.dir).toBe(0);
  });

  it('sedan claims the inside of a clean lap, and waits politely when my land is in the way', () => {
    const tk = LEVELS.find((l) => l.id === 'tokyo1')!;
    const route = [[0, 0], [10, 0], [10, 8], [0, 8]];
    const s = newGame({ ...tk, rivals: [{ kind: 'sedan', route }] });
    let claimed = false;
    for (let i = 0; i < 40 / DT && !claimed; i++) { step(s); claimed = s.events.some((e) => e.type === 'rivalLand'); }
    expect(claimed).toBe(true);
    expect(s.rivalLand[cell(s, 5, 4)]).toBe(1);
    const t = newGame({ ...tk, rivals: [{ kind: 'sedan', route }] });
    t.owned[cell(t, 5, 0)] = 1;
    let polite = false;
    for (let i = 0; i < 10 / DT && !polite; i++) { step(t); polite = t.events.some((e) => e.type === 'polite'); }
    expect(polite).toBe(true);
    expect(t.rivals[0].x).toBe(4);
  });
});

describe('capture', () => {
  it('a loop that crosses another cab\'s open trail still takes the inside', () => {
    const s = newGame(level({ rivals: [], target: 999 }));
    const [a, b] = s.cabs, P = (x: number, y: number) => ({ x: x + 0.5, y: y + 0.5 });
    command(s, b.id, [P(7, 13)]);
    for (let t = 0; t < 120; t++) step(s);
    expect(b.trail.length).toBeGreaterThan(0);
    command(s, a.id, [P(0, 15), P(13, 15), P(13, 21), P(7, 21)]);
    for (let t = 0; t < 900 && !s.owned[cell(s, 10, 16)]; t++) step(s);
    for (const [x, y] of [[10, 16], [3, 16], [9, 20], [12, 18]]) expect(s.owned[cell(s, x, y)], `${x},${y}`).toBe(1);
  });

  it('an old taxi caught inside new land is put back on a free street', () => {
    const s = newGame(level({ rivals: [{ kind: 'beetle', at: [3, 16], dir: 0 }], target: 999 }));
    const r = s.rivals[0];
    for (let y = 14; y < 22; y++) for (let x = 0; x < 8; x++) s.owned[cell(s, x, y)] = 1; // land grows over it
    command(s, s.cabs[0].id, [{ x: 0.5, y: 12.5 }]);
    for (let t = 0; t < 600; t++) step(s);
    expect(s.owned[cell(s, r.x, r.y)]).toBeFalsy();
  });

  it('closing a loop through flags takes the enclosed block and serves riders inside it', () => {
    const s = newGame(level({ rivals: [] }));
    s.riders = [{ id: 999, cell: cell(s, 1, 13), born: 0 }];
    command(s, s.cabs[0].id, [{ x: 0.5, y: 10.5 }, { x: 7.5, y: 10.5 }, { x: 7.5, y: 18.5 }]);
    expect(s.cabs[0].path.filter((p) => p.flag).length).toBe(3);
    run(s, 5);
    expect(s.owned[cell(s, 3, 13)]).toBe(1);
    expect(s.served).toBe(1);
    expect(s.cabs[0].trail).toEqual([]);
  });

  it('every block mine is a win, not a wait for riders who have nowhere to stand', () => {
    const s = newGame(level({ rivals: [] }));
    s.owned.fill(1);
    s.riders = [];
    step(s);
    expect(s.phase).toBe('won');
  });

  it('a loop that hugs the edge of the board takes the thin strip between it and the edge', () => {
    const s = newGame(level({ rivals: [] }));
    const c = s.cabs[0];
    // up the inner lane of the left edge street, across, and back down into my gold
    command(s, c.id, [{ x: 1.5, y: 16.5 }, { x: 1.5, y: 10.5 }, { x: 7.5, y: 10.5 }, { x: 7.5, y: 17.5 }]);
    run(s, 8);
    expect(c.trail).toEqual([]);
    for (let y = 10; y <= 16; y++) expect(s.owned[cell(s, 0, y)], `0,${y}`).toBe(1);
    // the snap only reaches a lane or two: the far side of the board stays open
    expect(s.owned[cell(s, 0, 4)]).toBe(0);
    expect(s.owned[cell(s, 31, 12)]).toBe(0);
  });

  it('a rival touching the open trail wrecks that Cybercab, and losing the last one ends the game', () => {
    const s = newGame(level({ rivals: [] }));
    const c = s.cabs[0], others = s.cabs.length - 1;
    command(s, c.id, [{ x: 0.5, y: 8.5 }]);
    run(s, 2);
    expect(c.trail.length).toBeGreaterThan(5);
    const trail = [...c.trail];
    const beetle = newGame(level({ rivals: [{ kind: 'beetle', at: [0, 12], dir: 3 }] })).rivals[0];
    s.rivals.push({ ...beetle, id: 500, t: 0 });
    step(s);
    expect(s.cabs.includes(c)).toBe(false);
    expect(s.cabs).toHaveLength(others);
    expect(s.wrecked).toBe(1);
    expect(trail.every((i) => s.trail[i] === -1)).toBe(true);
    expect(s.events.some((e) => e.type === 'towed' && e.cab === c.id)).toBe(true);
    expect(s.phase).toBe(others ? 'play' : 'lost');
    // the same again with one cab left: that is the game
    const t = newGame(level({ rivals: [] }));
    t.cabs = t.cabs.slice(0, 1);
    command(t, t.cabs[0].id, [{ x: 0.5, y: 8.5 }]);
    run(t, 2);
    t.rivals.push({ ...beetle, id: 500, t: 0 });
    step(t);
    expect(t.cabs).toHaveLength(0);
    expect(t.phase).toBe('lost');
    expect(t.why).toBe('towed');
  });

  it('old taxis take riders they drive over, and tuk-tuks never do', () => {
    const s = only({ kind: 'yellow', at: [20, 0], dir: 0 });
    s.riders = [{ id: 900, cell: cell(s, 22, 0), born: s.tick }];
    run(s, 1);
    expect(s.stolen).toBe(1);
    const t = only({ kind: 'tuktuk', at: [20, 0], dir: 0 });
    t.riders = [{ id: 900, cell: cell(t, 22, 0), born: t.tick }];
    run(t, 1);
    expect(t.stolen).toBe(0);
  });

  it('riders who wait too long go to the old cabs, and that race can lose the level', () => {
    const s = newGame(level({ rivals: [], target: 3 }));
    run(s, B.riders.patience + 0.5);
    expect(s.stolen).toBeGreaterThanOrEqual(3);
    expect(s.phase).toBe('lost');
    expect(s.why).toBe('race');
  });
});

describe('determinism', () => {
  it('same seed and same commands give the same match', () => {
    const play = () => {
      const s = newGame(LEVELS[5]);
      for (let t = 0; t < 4000; t++) {
        if (t % 300 === 0) s.cabs.forEach((c, k) => command(s, c.id, [{ x: (t / 7 + k * 11) % 32, y: (t / 13 + k * 5) % 22 }, { x: 3, y: 18 }]));
        step(s);
      }
      return JSON.stringify({ c: s.cabs.map((c) => [c.x, c.y, c.battery]), r: s.rivals, o: [...s.owned].join(''), served: s.served, st: s.stolen, ph: s.phase });
    };
    expect(play()).toBe(play());
  });
});

describe('roadster', () => {
  // NY streets: columns x%6<2, rows y%5<2, so (10,3) is a roof. A flag on a roof is a hop; on a street it is a drive
  const withRoadster = () => {
    const s = newGame(level({ rivals: [] }));
    const c = s.cabs[0];
    c.x = 0.5; c.y = 12.5; c.cell = 12 * s.w; c.roadster = true; c.hops = B.roadster.hops;
    return { s, c };
  };

  it('flies straight to a flag on a roof, spending one hop, and lands on the street', () => {
    const { s, c } = withRoadster();
    command(s, c.id, [{ x: 10.5, y: 3.5 }]);
    expect(c.path).toHaveLength(1);
    expect(c.path[0].fly).toBe(true);
    let flew = 0, overRoof = false;
    for (let i = 0; i < 300 && c.path.length; i++) {
      step(s);
      if (c.air && s.map.blocked[c.cell]) overRoof = true;
      flew += s.events.filter((e) => e.type === 'fly').length;
    }
    expect(flew).toBe(1);
    expect(overRoof).toBe(true);
    expect(c.hops).toBe(B.roadster.hops - 1);
    expect(c.air).toBe(false);
    expect(s.map.blocked[c.cell]).toBe(0);
  });

  it('lands past the roof I tapped, not back on my side of it', () => {
    const { s, c } = withRoadster();
    c.x = 0.5; c.y = 3.5; c.cell = 3 * s.w; // on the street left of the block x 2..5, rows 2..4
    command(s, c.id, [{ x: 3.5, y: 3.5 }]);
    expect(c.path[0].fly).toBe(true);
    expect(c.path[0].x).toBeGreaterThan(5);
  });

  it('waits on the ground while I am still planning, then hops when let go', () => {
    const { s, c } = withRoadster();
    hold(s, c.id, true);
    command(s, c.id, [{ x: 10.5, y: 3.5 }]);
    for (let i = 0; i < 60; i++) step(s);
    expect(c.air).toBe(false);
    expect(c.hops).toBe(B.roadster.hops);
    command(s, c.id, [{ x: 10.5, y: 3.5 }, { x: 0.5, y: 12.5 }]); // more flags still go in
    expect(c.path.filter((w) => w.flag)).toHaveLength(2);
    hold(s, c.id, false);
    step(s);
    expect(c.air).toBe(true);
  });

  it('drives to street flags, drives once hops are gone, and plain Cybercabs never fly', () => {
    const { s, c } = withRoadster();
    command(s, c.id, [{ x: 12.5, y: 0.5 }]);
    expect(c.path.some((w) => w.fly)).toBe(false);
    c.hops = 0;
    command(s, c.id, [{ x: 10.5, y: 3.5 }]);
    expect(c.path.some((w) => w.fly)).toBe(false);
    c.roadster = false; c.hops = 3; // a plain Cybercab, even with hops set, stays on the road
    command(s, c.id, [{ x: 10.5, y: 3.5 }]);
    expect(c.path.some((w) => w.fly)).toBe(false);
  });

  it('is earned by serving several riders in one loop, once per level', () => {
    const s = newGame(level({ rivals: [] }));
    const c = s.cabs[0];
    // put riders inside a block I am about to close
    s.riders = [0, 1, 2, 3].map((k) => ({ id: 100 + k, cell: 2 * s.w + 2 + k, born: 0 }));
    for (let x = 2; x < 6; x++) s.owned[2 * s.w + x] = 0;
    c.trail = [2 * s.w + 2, 2 * s.w + 3, 2 * s.w + 4, 2 * s.w + 5];
    for (const i of c.trail) s.trail[i] = c.id;
    c.x = 0.5; c.y = 0.5; c.cell = 0; s.owned[0] = 1;
    c.cell = 1; // enter an owned cell next step to close the loop
    c.x = 0.5; c.y = 0.5;
    step(s);
    const got = s.cabs.filter((k) => k.roadster);
    expect(got).toHaveLength(1);
    expect(got[0].hops).toBe(B.roadster.hops);
  });
});

describe('forecast', () => {
  it('draws exactly where every old taxi drives next, and changes nothing', () => {
    for (const l of B.levels as unknown as Level[]) {
      const s = newGame(l);
      for (let i = 0; i < 300; i++) step(s);
      const snap = JSON.stringify({ r: s.rivals, o: [...s.owned], l: [...s.rivalLand], t: s.tick, rng: s.rng });
      const f = forecast(s, 3);
      expect(JSON.stringify({ r: s.rivals, o: [...s.owned], l: [...s.rivalLand], t: s.tick, rng: s.rng }), l.id).toBe(snap);
      // my cabs sit at home, so nothing of mine changes their minds: each step lands on the line, in order
      const seen = new Map(s.rivals.map((r) => [r.id, [`${r.nx},${r.ny}`]]));
      for (let i = 0; i < 3 / DT; i++) {
        step(s);
        for (const r of s.rivals) { const a = seen.get(r.id)!; if (a[a.length - 1] !== `${r.nx},${r.ny}`) a.push(`${r.nx},${r.ny}`); }
      }
      for (const r of s.rivals) {
        const want = f.get(r.id)!.map((p) => `${p.x - 0.5},${p.y - 0.5}`);
        expect(seen.get(r.id), `${l.id} ${r.kind} ${r.id}`).toEqual(want);
      }
    }
  });
});

describe('rush hour', () => {
  const RUSH = (B as unknown as { rush: Level }).rush;
  it('one more old taxi joins on the clock, and serving riders never ends it', () => {
    const s = newGame(RUSH);
    const start = s.rivals.length, every = RUSH.rush!.every;
    run(s, every * 3 + 0.5);
    expect(s.rivals.length).toBe(start + 3);
    // each one arrives with its own patch of blue, even in the middle of my land
    const last = s.rivals[s.rivals.length - 1];
    expect(s.rivalLand[last.y * s.w + last.x]).toBe(1);
    s.served = 999;
    step(s);
    expect(s.phase).toBe('play');
  });
  it('ends when they get their riders', () => {
    const s = newGame(RUSH);
    s.stolen = RUSH.target - 1;
    s.riders = [{ id: 900, cell: s.rivals[0].ny * s.w + s.rivals[0].nx, born: s.tick }];
    run(s, 1);
    expect(s.phase).toBe('lost');
    expect(s.why).toBe('race');
  });
});
