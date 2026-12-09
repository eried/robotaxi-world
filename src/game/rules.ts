// Pure game rules. No DOM, no rendering, no randomness, no clocks.
// Every function takes state (and balance) and returns values or new state.

import defaultBalance from './balance.json';
import {
  CITIES, CITY_BY_ID, CODEX, CORRIDORS, CONTINENTS, SKILLS, TRAITS, VEHICLES,
  type ContinentId, type SkillId, type Trait, type VehicleType,
} from './world';

export type Balance = typeof defaultBalance;
export const BALANCE: Balance = defaultBalance;

export type Fleet = Record<VehicleType, number>;

export interface HistoryPoint {
  t: number;
  miles: number; // lifetime miles in this version
  rate: number;
  fleet: Fleet;
  skills: number; // total skill levels
}

export interface GameState {
  time: number;
  miles: number;
  totalMiles: number;
  lifetimeMiles: number;
  restarts: number;
  startCity: string;
  cities: Record<string, Fleet>;
  skillXp: Record<SkillId, number>;
  skillBought: Record<SkillId, number>;
  codex: string[];
  history: HistoryPoint[];
}

export type Purchase =
  | { kind: 'vehicle'; city: string; vehicle: VehicleType }
  | { kind: 'city'; city: string }
  | { kind: 'skill'; skill: SkillId };

const emptyFleet = (): Fleet => ({ cab: 0, van: 0, semi: 0, optimus: 0 });
const zeroSkills = (): Record<SkillId, number> =>
  Object.fromEntries(SKILLS.map((s) => [s, 0])) as Record<SkillId, number>;

export function newGame(startCity: string, bal: Balance = BALANCE): GameState {
  if (!CITY_BY_ID[startCity]) throw new Error(`Unknown city ${startCity}`);
  const s: GameState = {
    time: 0,
    miles: bal.startMiles,
    totalMiles: 0,
    lifetimeMiles: 0,
    restarts: 0,
    startCity,
    cities: { [startCity]: { ...emptyFleet(), cab: 1 } },
    skillXp: zeroSkills(),
    skillBought: zeroSkills(),
    codex: [],
    history: [],
  };
  return withCodex(s);
}

// ---------- derived facts ----------

export const ownedCityIds = (s: GameState): string[] => Object.keys(s.cities);
export const ownsCity = (s: GameState, id: string): boolean => id in s.cities;

export function completedCorridors(s: GameState): string[] {
  return CORRIDORS.filter((c) => c.cities.every((id) => ownsCity(s, id))).map((c) => c.id);
}

export function completedContinents(s: GameState): ContinentId[] {
  return (Object.keys(CONTINENTS) as ContinentId[]).filter((k) =>
    CITIES.filter((c) => c.continent === k).every((c) => ownsCity(s, c.id)),
  );
}

export function learnedLevel(xp: number, bal: Balance = BALANCE): number {
  const { xpBase, xpGrowth, maxLearned } = bal.skills;
  if (xp < xpBase) return 0;
  return Math.min(maxLearned, Math.floor(Math.log(xp / xpBase) / Math.log(xpGrowth) + 1e-9) + 1);
}

/** XP needed to reach the given learned level. */
export function xpForLevel(level: number, bal: Balance = BALANCE): number {
  if (level <= 0) return 0;
  return bal.skills.xpBase * Math.pow(bal.skills.xpGrowth, level - 1);
}

export function skillLevel(s: GameState, skill: SkillId, bal: Balance = BALANCE): number {
  return learnedLevel(s.skillXp[skill], bal) + s.skillBought[skill];
}

export function totalSkillLevels(s: GameState, bal: Balance = BALANCE): number {
  return SKILLS.reduce((a, k) => a + skillLevel(s, k, bal), 0);
}

/** Codex pairs present in a city (0 or 1 for cities with two traits). */
export function cityPairs(cityId: string): string[] {
  const t = CITY_BY_ID[cityId].traits;
  return CODEX.filter((e) => t.includes(e.traits[0]) && t.includes(e.traits[1])).map((e) => e.id);
}

function withCodex(s: GameState): GameState {
  const found = new Set(s.codex);
  let changed = false;
  for (const id of ownedCityIds(s)) {
    for (const p of cityPairs(id)) {
      if (!found.has(p)) { found.add(p); changed = true; }
    }
  }
  if (!changed) return s;
  return { ...s, codex: CODEX.map((e) => e.id).filter((id) => found.has(id)) };
}

// ---------- income ----------

interface Context {
  corridorCities: Set<string>;
  continents: Set<ContinentId>;
  levels: Record<SkillId, number>;
  global: number;
}

function context(s: GameState, bal: Balance): Context {
  const corridorCities = new Set<string>();
  for (const c of CORRIDORS) if (c.cities.every((id) => ownsCity(s, id))) c.cities.forEach((id) => corridorCities.add(id));
  const levels = Object.fromEntries(SKILLS.map((k) => [k, skillLevel(s, k, bal)])) as Record<SkillId, number>;
  const owned = ownedCityIds(s).length;
  const global =
    Math.pow(1 + bal.network.perCity, Math.max(0, owned - 1)) *
    (1 + bal.codexBonus * s.codex.length) *
    (1 + bal.skills.fleetEffect * levels.fleet) *
    Math.pow(bal.restart.multiplier, s.restarts);
  return { corridorCities, continents: new Set(completedContinents(s)), levels, global };
}

function affinity(vehicle: VehicleType, traits: Trait[], bal: Balance): number {
  const table = (bal.affinity as Record<string, Partial<Record<Trait, number>>>)[vehicle];
  if (!table) return 1;
  let m = 1;
  for (const t of traits) m = Math.max(m, table[t] ?? 1);
  return m;
}

/** Multiplier applied to one city's base vehicle rate. */
function cityMultiplier(s: GameState, id: string, ctx: Context, bal: Balance): number {
  const city = CITY_BY_ID[id];
  const fleet = s.cities[id];
  let m = ctx.global;
  for (const t of city.traits) m *= 1 + bal.skills.traitEffect * ctx.levels[t];
  if (ctx.corridorCities.has(id)) m *= (1 + bal.corridorBonus) * (1 + bal.skills.highwayEffect * ctx.levels.highway);
  if (ctx.continents.has(city.continent)) m *= 1 + bal.continentBonus;
  m *= 1 + bal.vehicles.optimus.cityBoost * fleet.optimus;
  return m;
}

function cityIncomeCtx(s: GameState, id: string, ctx: Context, bal: Balance): number {
  const fleet = s.cities[id];
  if (!fleet) return 0;
  const traits = CITY_BY_ID[id].traits;
  let base = 0;
  for (const v of VEHICLES) base += fleet[v] * bal.vehicles[v].rate * affinity(v, traits, bal);
  return base * cityMultiplier(s, id, ctx, bal);
}

/** Miles per second earned by one city. */
export function cityIncome(s: GameState, id: string, bal: Balance = BALANCE): number {
  return cityIncomeCtx(s, id, context(s, bal), bal);
}

/** Miles per second earned by the whole fleet. */
export function totalIncome(s: GameState, bal: Balance = BALANCE): number {
  const ctx = context(s, bal);
  let sum = 0;
  for (const id of ownedCityIds(s)) sum += cityIncomeCtx(s, id, ctx, bal);
  return sum;
}

/** Ride payout used for visuals: one ride per vehicle every `ride.seconds`. */
export function ridePayout(s: GameState, id: string, bal: Balance = BALANCE): number {
  const f = s.cities[id];
  if (!f) return 0;
  const n = f.cab + f.van + f.semi;
  return n === 0 ? 0 : (cityIncome(s, id, bal) * bal.ride.seconds) / n;
}

// ---------- time ----------

export function tick(s: GameState, dt: number, bal: Balance = BALANCE): GameState {
  if (dt <= 0) return s;
  const ctx = context(s, bal);
  const xp = { ...s.skillXp };
  let earned = 0;
  for (const id of ownedCityIds(s)) {
    const m = cityIncomeCtx(s, id, ctx, bal) * dt;
    earned += m;
    for (const t of CITY_BY_ID[id].traits) xp[t] += m;
    if (ctx.corridorCities.has(id)) xp.highway += m;
  }
  xp.fleet += earned;
  const time = s.time + dt;
  let history = s.history;
  const iv = bal.history.interval;
  if (Math.floor(time / iv) > Math.floor(s.time / iv) || history.length === 0) {
    const next: GameState = { ...s, skillXp: xp };
    const point: HistoryPoint = {
      t: time,
      miles: s.totalMiles + earned,
      rate: totalIncome(next, bal),
      fleet: fleetTotals(s),
      skills: totalSkillLevels(next, bal),
    };
    history = [...history, point];
    if (history.length > bal.history.maxPoints) history = thinHistory(history);
  }
  return {
    ...s,
    time,
    miles: s.miles + earned,
    totalMiles: s.totalMiles + earned,
    lifetimeMiles: s.lifetimeMiles + earned,
    skillXp: xp,
    history,
  };
}

/** Halve resolution of old history so the array stays bounded. Keeps first and last. */
export function thinHistory(h: HistoryPoint[]): HistoryPoint[] {
  const out = h.filter((_, i) => i % 2 === 0);
  if (out[out.length - 1] !== h[h.length - 1]) out.push(h[h.length - 1]);
  return out;
}

export function fleetTotals(s: GameState): Fleet {
  const f = emptyFleet();
  for (const id of ownedCityIds(s)) for (const v of VEHICLES) f[v] += s.cities[id][v];
  return f;
}

// ---------- costs ----------

/** Vehicle prices grow with the fleet-wide count of that type, so new cities do not reset prices. */
export function vehicleCost(s: GameState, _city: string, v: VehicleType, bal: Balance = BALANCE): number {
  let owned = 0;
  for (const id in s.cities) owned += s.cities[id][v];
  const spec = bal.vehicles[v];
  return Math.ceil(spec.cost * Math.pow(spec.growth, owned));
}

/** Cost of the next city: a fitted table in balance.json, indexed by cities bought so far. */
export function cityCost(s: GameState, bal: Balance = BALANCE): number {
  const k = ownedCityIds(s).length - 1;
  const t = bal.city.costs;
  return t[Math.min(k, t.length - 1)];
}

export function skillCost(s: GameState, skill: SkillId, bal: Balance = BALANCE): number {
  return Math.ceil(bal.skills.trainCost * Math.pow(bal.skills.trainGrowth, s.skillBought[skill]));
}

export function purchaseCost(s: GameState, p: Purchase, bal: Balance = BALANCE): number {
  switch (p.kind) {
    case 'vehicle': return vehicleCost(s, p.city, p.vehicle, bal);
    case 'city': return cityCost(s, bal);
    case 'skill': return skillCost(s, p.skill, bal);
  }
}

export function isAvailable(s: GameState, p: Purchase): boolean {
  switch (p.kind) {
    case 'vehicle': return ownsCity(s, p.city);
    case 'city': return !!CITY_BY_ID[p.city] && !ownsCity(s, p.city);
    case 'skill': return SKILLS.includes(p.skill);
  }
}

export function canAfford(s: GameState, p: Purchase, bal: Balance = BALANCE): boolean {
  return isAvailable(s, p) && s.miles >= purchaseCost(s, p, bal);
}

/** Applies a purchase. Returns the same state object if it is not allowed. */
export function buy(s: GameState, p: Purchase, bal: Balance = BALANCE): GameState {
  if (!canAfford(s, p, bal)) return s;
  const miles = s.miles - purchaseCost(s, p, bal);
  switch (p.kind) {
    case 'vehicle': {
      const fleet = { ...s.cities[p.city], [p.vehicle]: s.cities[p.city][p.vehicle] + 1 };
      return { ...s, miles, cities: { ...s.cities, [p.city]: fleet } };
    }
    case 'city': {
      const fleet = { ...emptyFleet(), cab: bal.city.freeCab ? 1 : 0 };
      return withCodex({ ...s, miles, cities: { ...s.cities, [p.city]: fleet } });
    }
    case 'skill':
      return { ...s, miles, skillBought: { ...s.skillBought, [p.skill]: s.skillBought[p.skill] + 1 } };
  }
}

/** Every purchase that is currently allowed (affordable or not). */
export function availablePurchases(s: GameState): Purchase[] {
  const out: Purchase[] = [];
  for (const id of ownedCityIds(s)) for (const v of VEHICLES) out.push({ kind: 'vehicle', city: id, vehicle: v });
  for (const c of CITIES) if (!ownsCity(s, c.id)) out.push({ kind: 'city', city: c.id });
  for (const k of SKILLS) out.push({ kind: 'skill', skill: k });
  return out;
}

/** Cheapest allowed purchase cost. Infinity if none. */
export function cheapestCost(s: GameState, bal: Balance = BALANCE): number {
  let min = Infinity;
  for (const p of availablePurchases(s)) min = Math.min(min, purchaseCost(s, p, bal));
  return min;
}

/** Income gained per second if this purchase were made (ignores cost). */
export function incomeGain(s: GameState, p: Purchase, bal: Balance = BALANCE): number {
  if (!isAvailable(s, p)) return 0;
  const rich = { ...s, miles: Infinity };
  return totalIncome(buy(rich, p, bal), bal) - totalIncome(s, bal);
}

/**
 * Income gain for every available purchase, computed in one pass.
 * Vehicle gains are analytic; city and skill gains use a full recompute.
 * Same results as calling incomeGain for each purchase.
 */
export function allIncomeGains(s: GameState, bal: Balance = BALANCE): { p: Purchase; gain: number; cost: number }[] {
  const ctx = context(s, bal);
  const base = totalIncome(s, bal);
  const out: { p: Purchase; gain: number; cost: number }[] = [];
  const rich = { ...s, miles: Infinity };
  for (const id of ownedCityIds(s)) {
    const traits = CITY_BY_ID[id].traits;
    const mult = cityMultiplier(s, id, ctx, bal);
    const inc = cityIncomeCtx(s, id, ctx, bal);
    for (const v of VEHICLES) {
      const p: Purchase = { kind: 'vehicle', city: id, vehicle: v };
      let gain: number;
      if (v === 'optimus') {
        const o = s.cities[id].optimus;
        const b = bal.vehicles.optimus.cityBoost;
        gain = (inc * b) / (1 + b * o);
      } else gain = bal.vehicles[v].rate * affinity(v, traits, bal) * mult;
      out.push({ p, gain, cost: vehicleCost(s, id, v, bal) });
    }
  }
  for (const c of CITIES) {
    if (ownsCity(s, c.id)) continue;
    const p: Purchase = { kind: 'city', city: c.id };
    out.push({ p, gain: totalIncome(buy(rich, p, bal), bal) - base, cost: cityCost(s, bal) });
  }
  for (const k of SKILLS) {
    const p: Purchase = { kind: 'skill', skill: k };
    out.push({ p, gain: totalIncome(buy(rich, p, bal), bal) - base, cost: skillCost(s, k, bal) });
  }
  return out;
}

// ---------- version restart ----------

export function canRestart(s: GameState, bal: Balance = BALANCE): boolean {
  return s.restarts < 1 && ownedCityIds(s).length >= bal.restart.citiesRequired;
}

/** Ship the next software version: fleet resets, skills XP, codex and lifetime miles stay. */
export function restart(s: GameState, bal: Balance = BALANCE): GameState {
  if (!canRestart(s, bal)) return s;
  const fresh = newGame(s.startCity, bal);
  return {
    ...fresh,
    restarts: s.restarts + 1,
    lifetimeMiles: s.lifetimeMiles,
    skillXp: { ...s.skillXp },
    codex: [...s.codex],
  };
}

export const worldCovered = (s: GameState): boolean => ownedCityIds(s).length === CITIES.length;

export { TRAITS };
