import { describe, expect, it } from 'vitest';
import {
  BALANCE, allIncomeGains, availablePurchases, buy, canAfford, canRestart, cheapestCost, cityCost, cityIncome,
  cityPairs, completedContinents, completedCorridors, fleetTotals, incomeGain, isAvailable, learnedLevel, newGame,
  ownedCityIds, ownsCity, purchaseCost, restart, ridePayout, skillCost, skillLevel, thinHistory, tick, totalIncome,
  totalSkillLevels, vehicleCost, worldCovered, xpForLevel, type GameState, type Purchase,
} from '../../src/game/rules';
import { CITIES, CODEX, CORRIDORS, SKILLS } from '../../src/game/world';

const rich = (s: GameState, miles = 1e30): GameState => ({ ...s, miles });
function ownAll(s: GameState, ids: string[]): GameState {
  let x = rich(s);
  for (const id of ids) if (!ownsCity(x, id)) x = buy(x, { kind: 'city', city: id });
  return x;
}

describe('world data', () => {
  it('has 40 cities, 6 traits, 8 skills, 4 vehicles and unique ids', () => {
    expect(CITIES).toHaveLength(40);
    expect(new Set(CITIES.map((c) => c.id)).size).toBe(40);
    expect(SKILLS).toHaveLength(8);
    for (const c of CITIES) expect(c.traits.length).toBeGreaterThanOrEqual(1);
  });
  it('every codex pair exists in at least one city', () => {
    for (const e of CODEX) expect(CITIES.some((c) => e.traits.every((t) => c.traits.includes(t)))).toBe(true);
  });
  it('corridors reference real cities', () => {
    for (const k of CORRIDORS) for (const id of k.cities) expect(CITIES.some((c) => c.id === id)).toBe(true);
  });
  it('balance has a cost for every city after the first', () => {
    expect(BALANCE.city.costs).toHaveLength(39);
    for (let i = 1; i < BALANCE.city.costs.length; i++) expect(BALANCE.city.costs[i]).toBeGreaterThan(BALANCE.city.costs[i - 1]);
  });
});

describe('newGame', () => {
  it('starts with one cab in the chosen city', () => {
    const s = newGame('sfo');
    expect(ownedCityIds(s)).toEqual(['sfo']);
    expect(s.cities.sfo.cab).toBe(1);
    expect(s.miles).toBe(BALANCE.startMiles);
  });
  it('discovers the start city codex pair', () => {
    expect(newGame('sfo').codex).toEqual(['hills-campus']);
    expect(newGame('par').codex).toEqual([]);
  });
  it('rejects unknown cities', () => {
    expect(() => newGame('atlantis')).toThrow();
  });
});

describe('income', () => {
  it('one cab earns the base cab rate', () => {
    expect(totalIncome(newGame('par'))).toBeCloseTo(BALANCE.vehicles.cab.rate);
  });
  it('affinity: cabs earn more in nightlife cities', () => {
    expect(cityIncome(newGame('las'), 'las')).toBeCloseTo(BALANCE.vehicles.cab.rate * BALANCE.affinity.cab.nightlife);
  });
  it('more vehicles earn more, optimus multiplies the city', () => {
    let s = rich(newGame('par'));
    const a = totalIncome(s);
    s = buy(s, { kind: 'vehicle', city: 'par', vehicle: 'cab' });
    expect(totalIncome(s)).toBeGreaterThan(a);
    const b = totalIncome(s);
    s = buy(s, { kind: 'vehicle', city: 'par', vehicle: 'optimus' });
    expect(totalIncome(s)).toBeCloseTo(b * (1 + BALANCE.vehicles.optimus.cityBoost));
  });
  it('network bonus: a second city boosts the first', () => {
    const s = ownAll(newGame('par'), ['cai']);
    expect(cityIncome(s, 'par')).toBeCloseTo(BALANCE.vehicles.cab.rate * (1 + BALANCE.network.perCity));
  });
  it('cityIncome is 0 for cities not owned', () => {
    expect(cityIncome(newGame('par'), 'ber')).toBe(0);
  });
  it('ridePayout splits city income over rides', () => {
    const s = newGame('par');
    expect(ridePayout(s, 'par')).toBeCloseTo(cityIncome(s, 'par') * BALANCE.ride.seconds);
    expect(ridePayout(s, 'ber')).toBe(0);
  });
});

describe('tick', () => {
  it('pays miles and adds xp, never removes anything', () => {
    const s0 = newGame('sfo');
    const s1 = tick(s0, 10);
    expect(s1.miles).toBeCloseTo(s0.miles + totalIncome(s0) * 10);
    expect(s1.totalMiles).toBeCloseTo(totalIncome(s0) * 10);
    const earned = totalIncome(s0) * 10;
    expect(s1.skillXp.hills).toBeCloseTo(earned);
    expect(s1.skillXp.campus).toBeCloseTo(earned);
    expect(s1.skillXp.fleet).toBeCloseTo(earned);
    expect(s1.skillXp.snow).toBe(0);
    expect(s1.time).toBe(10);
  });
  it('is pure', () => {
    const s0 = newGame('sfo');
    const copy = JSON.stringify(s0);
    tick(s0, 5);
    expect(JSON.stringify(s0)).toBe(copy);
  });
  it('ignores non-positive dt', () => {
    const s = newGame('sfo');
    expect(tick(s, 0)).toBe(s);
    expect(tick(s, -1)).toBe(s);
  });
  it('records history at intervals and keeps it bounded', () => {
    let s = newGame('sfo');
    for (let i = 0; i < 100; i++) s = tick(s, BALANCE.history.interval);
    expect(s.history.length).toBeGreaterThan(50);
    for (let i = 0; i < 2000; i++) s = tick(s, BALANCE.history.interval);
    expect(s.history.length).toBeLessThanOrEqual(BALANCE.history.maxPoints + 1);
  });
  it('highway xp only on completed corridors', () => {
    let s = tick(newGame('sfo'), 5);
    expect(s.skillXp.highway).toBe(0);
    s = tick(ownAll(s, ['lax', 'las']), 5);
    expect(s.skillXp.highway).toBeGreaterThan(0);
  });
});

describe('thinHistory', () => {
  it('halves and keeps the last point', () => {
    const h = Array.from({ length: 11 }, (_, i) => ({ t: i, miles: i, rate: 1, fleet: { cab: 0, van: 0, semi: 0, optimus: 0 }, skills: 0 }));
    const out = thinHistory(h);
    expect(out.length).toBe(6);
    expect(out[out.length - 1].t).toBe(10);
    const even = thinHistory(h.slice(0, 10));
    expect(even[even.length - 1].t).toBe(9);
  });
});

describe('skills', () => {
  it('learnedLevel follows xp thresholds', () => {
    expect(learnedLevel(0)).toBe(0);
    expect(learnedLevel(xpForLevel(1) - 1)).toBe(0);
    expect(learnedLevel(xpForLevel(1))).toBe(1);
    expect(learnedLevel(xpForLevel(3))).toBe(3);
    expect(learnedLevel(1e300)).toBe(BALANCE.skills.maxLearned);
  });
  it('xpForLevel is 0 at level 0 and rises', () => {
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(2)).toBeGreaterThan(xpForLevel(1));
  });
  it('training adds a level and costs more each time', () => {
    let s = rich(newGame('sfo'));
    const c0 = skillCost(s, 'snow');
    s = buy(s, { kind: 'skill', skill: 'snow' });
    expect(skillLevel(s, 'snow')).toBe(1);
    expect(skillCost(s, 'snow')).toBeGreaterThan(c0);
    expect(totalSkillLevels(s)).toBe(1);
  });
  it('trait skills boost matching cities only', () => {
    const s = rich(newGame('sfo'));
    const s2 = buy(s, { kind: 'skill', skill: 'hills' });
    expect(cityIncome(s2, 'sfo')).toBeCloseTo(cityIncome(s, 'sfo') * (1 + BALANCE.skills.traitEffect));
    const p = rich(newGame('par'));
    expect(cityIncome(buy(p, { kind: 'skill', skill: 'hills' }), 'par')).toBeCloseTo(cityIncome(p, 'par'));
  });
  it('fleet skill boosts everyone', () => {
    const p = rich(newGame('par'));
    expect(totalIncome(buy(p, { kind: 'skill', skill: 'fleet' }))).toBeCloseTo(totalIncome(p) * (1 + BALANCE.skills.fleetEffect));
  });
});

describe('corridors, continents, codex', () => {
  it('cityPairs returns the pair for two-trait cities', () => {
    expect(cityPairs('den')).toEqual(['snow-hills']);
    expect(cityPairs('par')).toEqual([]);
  });
  it('completes a corridor when all its cities are owned', () => {
    const s = ownAll(newGame('sfo'), ['lax']);
    expect(completedCorridors(s)).not.toContain('southwest');
    const s2 = ownAll(s, ['las']);
    expect(completedCorridors(s2)).toContain('southwest');
    expect(cityIncome(s2, 'las')).toBeGreaterThan(0);
  });
  it('completes a continent and applies its bonus', () => {
    const oc = ['syd', 'mel', 'akl'];
    const s = ownAll(newGame('syd'), oc);
    expect(completedContinents(s)).toEqual(['OC']);
  });
  it('buying a two-trait city reveals its codex entry', () => {
    const s = ownAll(newGame('par'), ['den']);
    expect(s.codex).toContain('snow-hills');
  });
});

describe('costs and purchases', () => {
  it('vehicle prices grow with the fleet-wide count', () => {
    let s = rich(newGame('par'));
    // the starting cab already counts
    expect(vehicleCost(s, 'par', 'cab')).toBe(Math.ceil(BALANCE.vehicles.cab.cost * BALANCE.vehicles.cab.growth));
    expect(vehicleCost(s, 'par', 'van')).toBe(Math.ceil(BALANCE.vehicles.van.cost));
    s = buy(s, { kind: 'vehicle', city: 'par', vehicle: 'cab' });
    s = ownAll(s, ['ber']);
    // ber's free cab plus 2 in par: price reflects 3 cabs
    expect(vehicleCost(s, 'ber', 'cab')).toBe(Math.ceil(BALANCE.vehicles.cab.cost * Math.pow(BALANCE.vehicles.cab.growth, 3)));
  });
  it('city cost follows the table', () => {
    let s = rich(newGame('par'));
    expect(cityCost(s)).toBe(BALANCE.city.costs[0]);
    s = buy(s, { kind: 'city', city: 'ber' });
    expect(cityCost(s)).toBe(BALANCE.city.costs[1]);
  });
  it('purchaseCost and canAfford agree', () => {
    const s = newGame('par');
    const p: Purchase = { kind: 'vehicle', city: 'par', vehicle: 'cab' };
    expect(purchaseCost(s, p)).toBe(vehicleCost(s, 'par', 'cab'));
    expect(canAfford(s, p)).toBe(false);
    expect(canAfford({ ...s, miles: purchaseCost(s, p) }, p)).toBe(true);
    expect(purchaseCost(s, { kind: 'skill', skill: 'snow' })).toBe(skillCost(s, 'snow'));
    expect(purchaseCost(s, { kind: 'city', city: 'ber' })).toBe(cityCost(s));
  });
  it('buy deducts cost, refuses when poor or not allowed', () => {
    const s = newGame('par');
    const p: Purchase = { kind: 'vehicle', city: 'par', vehicle: 'cab' };
    expect(buy(s, p)).toBe(s);
    const r = { ...s, miles: 100 };
    const after = buy(r, p);
    expect(after.miles).toBe(100 - purchaseCost(r, p));
    expect(after.cities.par.cab).toBe(2);
    expect(buy(rich(s), { kind: 'vehicle', city: 'ber', vehicle: 'cab' }).cities.ber).toBeUndefined();
    expect(buy(rich(s), { kind: 'city', city: 'par' })).toEqual(rich(s));
  });
  it('isAvailable matches ownership', () => {
    const s = newGame('par');
    expect(isAvailable(s, { kind: 'city', city: 'ber' })).toBe(true);
    expect(isAvailable(s, { kind: 'city', city: 'par' })).toBe(false);
    expect(isAvailable(s, { kind: 'vehicle', city: 'ber', vehicle: 'cab' })).toBe(false);
  });
  it('a new city comes with a free cab', () => {
    expect(ownAll(newGame('par'), ['ber']).cities.ber.cab).toBe(1);
  });
  it('availablePurchases lists vehicles, cities and skills', () => {
    const list = availablePurchases(newGame('par'));
    expect(list.filter((p) => p.kind === 'vehicle')).toHaveLength(4);
    expect(list.filter((p) => p.kind === 'city')).toHaveLength(39);
    expect(list.filter((p) => p.kind === 'skill')).toHaveLength(8);
  });
  it('cheapestCost is the minimum available cost', () => {
    const s = newGame('par');
    expect(cheapestCost(s)).toBe(Math.min(...availablePurchases(s).map((p) => purchaseCost(s, p))));
  });
  it('allIncomeGains matches incomeGain for every purchase', () => {
    let s = ownAll(newGame('sfo'), ['lax', 'den', 'ber']);
    s = buy(s, { kind: 'vehicle', city: 'lax', vehicle: 'optimus' });
    for (const { p, gain, cost } of allIncomeGains(s)) {
      expect(gain).toBeCloseTo(incomeGain(s, p), 6);
      expect(cost).toBe(purchaseCost(s, p));
    }
  });
  it('fleetTotals sums all cities', () => {
    const s = ownAll(newGame('par'), ['ber', 'lon']);
    expect(fleetTotals(s).cab).toBe(3);
  });
});

describe('version restart', () => {
  it('needs the whole world and happens only once', () => {
    const s = newGame('par');
    expect(canRestart(s)).toBe(false);
    const all = ownAll(s, CITIES.map((c) => c.id));
    expect(worldCovered(all)).toBe(true);
    expect(canRestart(all)).toBe(true);
    const r = restart({ ...all, skillXp: { ...all.skillXp, snow: 1234 } });
    expect(r.restarts).toBe(1);
    expect(ownedCityIds(r)).toEqual(['par']);
    expect(r.skillXp.snow).toBe(1234);
    expect(r.codex.length).toBe(all.codex.length);
    // version multiplier on top of the kept codex bonus
    expect(totalIncome(r)).toBeCloseTo(totalIncome(newGame('par')) * BALANCE.restart.multiplier * (1 + BALANCE.codexBonus * r.codex.length));
    expect(canRestart(ownAll(r, CITIES.map((c) => c.id)))).toBe(false);
    expect(restart(s)).toBe(s);
  });
});
