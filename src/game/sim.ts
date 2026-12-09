// Headless economy simulation. Pure: no DOM, no rendering.

import {
  BALANCE, allIncomeGains, buy, canAfford, cheapestCost, newGame, ownedCityIds,
  tick, totalIncome, type Balance, type GameState, type Purchase,
} from './rules';
import { CITIES } from './world';

export type BotName = 'breadth' | 'density' | 'learning';

const FOCUS: Record<BotName, Purchase['kind']> = {
  breadth: 'city',
  density: 'vehicle',
  learning: 'skill',
};

/** How strongly a bot prefers its focus category (divides its payback score). */
export const BOT_BIAS = 2.5;

/**
 * Pick the purchase the bot wants next, or null.
 * Score = seconds until affordable + seconds to pay back. Focus category is favoured.
 */
export function chooseBotPurchase(s: GameState, bot: BotName, bal: Balance = BALANCE): Purchase | null {
  const income = totalIncome(s, bal);
  let best: Purchase | null = null;
  let bestScore = Infinity;
  for (const { p, gain, cost } of allIncomeGains(s, bal)) {
    if (gain <= 0) continue;
    const wait = Math.max(0, cost - s.miles) / Math.max(income, 1e-9);
    let score = wait + cost / gain;
    if (p.kind === FOCUS[bot]) score /= BOT_BIAS;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  return best;
}

export interface SimResult {
  bot: BotName;
  start: string;
  secondCity: number | null;
  fifthCity: number | null;
  worldCovered: number | null;
  longestNothingAffordable: number;
  finalCities: number;
  purchases: Record<Purchase['kind'], number>;
  state: GameState;
}

export function simulate(
  bot: BotName, start: string, seconds: number, bal: Balance = BALANCE, dt = 1, stopWhenCovered = false,
): SimResult {
  let s = newGame(start, bal);
  const r: SimResult = {
    bot, start, secondCity: null, fifthCity: null, worldCovered: null,
    longestNothingAffordable: 0, finalCities: 1,
    purchases: { vehicle: 0, city: 0, skill: 0 }, state: s,
  };
  let streak = 0;
  for (let t = 0; t < seconds; t += dt) {
    s = tick(s, dt, bal);
    for (let i = 0; i < 200; i++) {
      const p = chooseBotPurchase(s, bot, bal);
      if (!p || !canAfford(s, p, bal)) break;
      s = buy(s, p, bal);
      r.purchases[p.kind]++;
    }
    const n = ownedCityIds(s).length;
    if (n >= 2 && r.secondCity === null) r.secondCity = s.time;
    if (n >= 5 && r.fifthCity === null) r.fifthCity = s.time;
    if (n >= CITIES.length && r.worldCovered === null) {
      r.worldCovered = s.time;
      if (stopWhenCovered) break;
    }
    if (s.miles < cheapestCost(s, bal)) {
      streak += dt;
      r.longestNothingAffordable = Math.max(r.longestNothingAffordable, streak);
    } else streak = 0;
  }
  r.finalCities = ownedCityIds(s).length;
  r.state = s;
  return r;
}
