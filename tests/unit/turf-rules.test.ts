import { describe, it, expect } from 'vitest';
import { makeCtx, newMatch, playRound, chargers, starsFor, TURF } from '../../src/game/turf/rules';
import { bfs, pathTo, clampRoute } from '../../src/game/turf/paths';
import { cellOf } from '../../src/game/turf/grid';
import type { Rider, RivalCar, TurfState } from '../../src/game/turf/types';

const ctx = makeCtx('osl');
const at = (x: number, y: number) => cellOf(ctx.map, x, y);
const path = (a: number, b: number) => pathTo(bfs(ctx.map, a), b);

/** A round-1 match with no riders and no rivals, so each test sets up exactly what it needs. */
function bare(seed = 1): TurfState {
  const s = newMatch(ctx, seed);
  s.riders = [];
  s.rivals = [];
  return s;
}
function rider(s: TurfState, x: number, y: number, dx: number, dy: number, extra: Partial<Rider> = {}): Rider {
  const r: Rider = { id: s.nextId++, at: at(x, y), dest: at(dx, dy), zone: ctx.map.zoneOf[at(x, y)], group: false, patience: 3, state: 'waiting', car: null, ...extra };
  s.riders.push(r);
  return r;
}
function rival(s: TurfState, company: RivalCar['company'], x: number, y: number, target: Rider | null): RivalCar {
  const r: RivalCar = { id: s.nextId++, company, at: at(x, y), intent: { target: target?.id ?? null, path: [], cancel: false }, route: target ? path(at(x, y), target.at) : [], age: 0 };
  r.intent.path = r.route.slice(0, TURF.rivals[company].speed + 1);
  s.rivals.push(r);
  return r;
}

describe('turf match setup', () => {
  it('starts with one cab on the depot charger, riders waiting and Checker & Sons on the way', () => {
    const s = newMatch(ctx, 1);
    expect(s.round).toBe(1);
    expect(s.cars).toHaveLength(1);
    expect(s.cars[0].at).toBe(ctx.map.zones[ctx.map.depot].charger);
    expect(s.cars[0].battery).toBe(TURF.cars.cab.battery);
    expect(s.riders.length).toBe(TURF.spawn.base);
    expect(s.rivals.map((r) => r.company)).toEqual(['checker']);
    expect(s.rivals[0].intent.target).not.toBeNull();
  });
  it('the same seed gives the same match', () => {
    expect(newMatch(ctx, 9)).toEqual(newMatch(ctx, 9));
  });
  it('every zone has curbs and a charger on a road', () => {
    for (const z of ctx.map.zones) {
      expect(z.curbs.length).toBeGreaterThan(4);
      expect(ctx.map.tiles[z.charger]).toBe(0);
    }
  });
});

describe('your turn', () => {
  it('a route through a rider and then their pin delivers them and scores in their zone', () => {
    const s = bare();
    const car = s.cars[0];
    const r = rider(s, 9, 6, 9, 3);
    const route = [...path(car.at, r.at), ...path(r.at, r.dest).slice(1)];
    const before = structuredClone(s);
    const { state, timeline } = playRound(s, { [car.id]: route }, ctx);
    expect(s).toEqual(before); // prev untouched
    expect(state.served).toBe(1);
    expect(state.zones[r.zone].sat.you).toBe(TURF.fare.single);
    expect(timeline.driveEvents.map((e) => e.kind)).toEqual(['pickup', 'deliver']);
    expect(state.cars[0].battery).toBe(Math.min(TURF.cars.cab.battery, TURF.cars.cab.battery - (route.length - 1) + TURF.regen));
  });
  it('a cab cannot take a group; a rider left aboard is delivered on a later round', () => {
    const s = bare();
    const car = s.cars[0];
    const g = rider(s, 9, 6, 9, 3, { group: true });
    const one = rider(s, 9, 5, 6, 3);
    const route = path(car.at, one.at);
    const { state } = playRound(s, { [car.id]: route }, ctx);
    expect(state.riders.find((x) => x.id === g.id)?.state).toBe('waiting');
    expect(state.riders.find((x) => x.id === one.id)?.state).toBe('aboard');
    const c2 = state.cars[0];
    const next = playRound(state, { [c2.id]: path(c2.at, one.dest) }, ctx).state;
    expect(next.served).toBe(1);
  });
  it('routes stop at the battery, at rival cars and at the first jump', () => {
    const start = at(9, 6);
    const long = path(start, at(0, 0));
    expect(clampRoute(ctx.map, long, start, 4, new Set())).toHaveLength(5);
    expect(clampRoute(ctx.map, long, start, 99, new Set([long[3]]))).toHaveLength(3);
    expect(clampRoute(ctx.map, [start, at(9, 4)], start, 9, new Set())).toEqual([start]);
    expect(clampRoute(ctx.map, [at(0, 0)], start, 9, new Set())).toEqual([start]);
  });
  it('ending on a charger fills the battery', () => {
    const s = bare();
    const car = s.cars[0];
    car.battery = 8;
    const plug = chargers(s, ctx)[0];
    const away = path(plug, at(9, 3));
    car.at = away[away.length - 1];
    const { state, timeline } = playRound(s, { [car.id]: path(car.at, plug) }, ctx);
    expect(timeline.driveEvents.some((e) => e.kind === 'charge')).toBe(true);
    expect(state.cars[0].battery).toBe(TURF.cars.cab.battery);
  });
});

describe('their turn', () => {
  it('Lyfd drives the shortest way around your line and steals the rider', () => {
    const s = bare();
    const r = rider(s, 3, 5, 3, 9);
    rival(s, 'lyfd', 3, 3, r);
    const { state, timeline } = playRound(s, {}, ctx);
    expect(timeline.rivalMoves[0].events.some((e) => e.kind === 'steal')).toBe(true);
    expect(state.zones[r.zone].sat.lyfd).toBe(TURF.rivals.lyfd.steal);
  });
  it('a rider under your line is out of reach for everyone', () => {
    const s = bare();
    const car = s.cars[0];
    const r = rider(s, 6, 4, 0, 4);
    rival(s, 'lyfd', 6, 3, r);
    // park the cab's route on the rider's cell: full seats so the cab does not pick them up
    car.seats = 0;
    const route = path(car.at, r.at);
    const { state, timeline } = playRound(s, { [car.id]: route }, ctx);
    expect(state.riders.some((x) => x.id === r.id)).toBe(true);
    expect(timeline.rivalMoves[0].events.some((e) => e.kind === 'steal')).toBe(false);
  });
  it('Checker & Sons never reroutes: it honks at your line and stops', () => {
    const s = bare();
    const car = s.cars[0];
    const r = rider(s, 0, 9, 3, 9);
    const cab = rival(s, 'checker', 0, 3, r);
    const wall = path(car.at, at(0, 6));
    car.battery = 99;
    const { state, timeline } = playRound(s, { [car.id]: wall }, ctx);
    const move = timeline.rivalMoves.find((m) => m.rival === cab.id)!;
    expect(move.events.map((e) => e.kind)).toContain('honk');
    expect(state.rivals[0].at).not.toBe(r.at);
  });
  it('Yoober cancels on schedule', () => {
    let s = newMatch(ctx, 3);
    for (let i = 0; i < 12 && s.phase === 'plan'; i++) {
      const y = s.rivals.find((r) => r.company === 'yoober');
      if (y && y.age % (TURF.rivals.yoober.cancelEvery ?? 0) === (TURF.rivals.yoober.cancelEvery ?? 0) - 1) {
        expect(y.intent.cancel).toBe(true);
        const { timeline } = playRound(s, {}, ctx);
        expect(timeline.rivalMoves.find((m) => m.rival === y.id)!.events[0].kind).toBe('cancel');
        return;
      }
      s = playRound(s, {}, ctx).state;
    }
    throw new Error('Yoober never cancelled');
  });
});

describe('end of round', () => {
  it('a rider who waits too long walks: you lose satisfaction, the leading rival gains', () => {
    const s = bare();
    const r = rider(s, 9, 6, 9, 3, { patience: 1 });
    s.zones[r.zone].sat.you = 2;
    s.zones[r.zone].sat.lyfd = 1;
    const { state, timeline } = playRound(s, {}, ctx);
    expect(timeline.endEvents.find((e) => e.kind === 'walked')).toMatchObject({ hailed: 'lyfd' });
    expect(state.zones[r.zone].sat.you).toBe(2 - TURF.walkPenalty);
    expect(state.zones[r.zone].sat.lyfd).toBe(1 + TURF.hailBonus);
  });
  it('conquering a zone needs the threshold and a lead; the first one unlocks the van', () => {
    const s = bare();
    s.zones[0].sat.you = TURF.conquerAt;
    s.zones[0].sat.checker = TURF.conquerAt - TURF.conquerLead + 1;
    s.zones[1].sat.you = TURF.conquerAt;
    const { state, timeline } = playRound(s, {}, ctx);
    expect(state.zones[0].owner).toBeNull();
    expect(state.zones[1].owner).toBe('you');
    expect(timeline.endEvents.some((e) => e.kind === 'unlock')).toBe(true);
    expect(state.cars.map((c) => c.kind)).toEqual(['cab', 'van']);
    expect(chargers(state, ctx)).toContain(ctx.map.zones[1].charger);
  });
  it('four zones win; a rival with three wins for them; running out of rounds loses', () => {
    const won = bare();
    for (const i of [0, 1, 2, 3]) won.zones[i].sat.you = TURF.conquerAt;
    const w = playRound(won, {}, ctx).state;
    expect(w.phase).toBe('won');
    expect(starsFor(w, TURF)).toBe(3);
    const bully = bare();
    for (const i of [0, 1, 2]) bully.zones[i].sat.yoober = TURF.conquerAt;
    expect(playRound(bully, {}, ctx).state).toMatchObject({ phase: 'lost', lostReason: 'yoober' });
    const late = bare();
    late.round = TURF.rounds;
    expect(playRound(late, {}, ctx).state).toMatchObject({ phase: 'lost', lostReason: 'time' });
  });
  it('rivals arrive on their rounds', () => {
    let s = newMatch(ctx, 2);
    const seen: string[] = [];
    while (s.phase === 'plan' && s.round < TURF.rivals.yoober.from) s = playRound(s, {}, ctx).state;
    for (const r of s.rivals) seen.push(r.company);
    expect(new Set(seen)).toEqual(new Set(['checker', 'lyfd', 'yoober']));
  });
});
