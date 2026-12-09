// Fits the city cost table in balance.json so the three bots follow a target pacing.
// Iterative proportional fitting: each city's cost is scaled by how early or late the bots reached it.
// Usage: npx tsx scripts/fit.ts [iterations] [--write]
import { readFileSync, writeFileSync } from 'node:fs';
import { chooseBotPurchase, type BotName } from '../src/game/sim';
import { newGame, tick, buy, canAfford, ownedCityIds, type Balance } from '../src/game/rules';

const FILE = 'src/game/balance.json';
const RHO = 1.101, FIRST = 30; // city 2 at ~30 s, gaps grow ~10% per city, city 40 at ~3.5 h
const target: number[] = [];
{ let t = 0; for (let n = 2; n <= 40; n++) { t += FIRST * Math.pow(RHO, n - 2); target[n] = t; } }

function timesFor(b: Balance, bot: BotName, start: string): number[] {
  let s = newGame(start, b);
  const t: number[] = [];
  let last = 1;
  const limit = 6 * 3600;
  for (let sec = 0; sec < limit && last < 40; sec += 2) {
    s = tick(s, 2, b);
    for (let i = 0; i < 300; i++) { const p = chooseBotPurchase(s, bot, b); if (!p || !canAfford(s, p, b)) break; s = buy(s, p, b); }
    const n = ownedCityIds(s).length;
    for (let k = last + 1; k <= n; k++) t[k] = s.time;
    last = n;
  }
  for (let k = last + 1; k <= 40; k++) t[k] = limit * 1.3;
  return t;
}

const b: Balance = JSON.parse(readFileSync(FILE, 'utf8'));
const iters = Number(process.argv[2] ?? 10);
for (let it = 0; it < iters; it++) {
  // all bots from Austin, plus one bot each from other starts so the table is not tuned to one city
  const plan: [BotName, string][] = [['breadth', 'aus'], ['density', 'aus'], ['learning', 'aus'], ['breadth', 'osl'], ['density', 'tyo'], ['learning', 'sao'], ['breadth', 'tyo'], ['density', 'syd']];
  const runs = plan.map(([bot, start]) => timesFor(b, bot, start));
  let loss = 0;
  const costs = b.city.costs.slice();
  for (let n = 2; n <= 40; n++) {
    const g = Math.exp(runs.reduce((a, r) => a + Math.log(r[n]), 0) / runs.length); // geometric mean time
    const err = Math.log(target[n] / g);
    loss += err * err;
    costs[n - 2] = costs[n - 2] * Math.exp(0.6 * Math.max(-1.5, Math.min(1.5, err)));
  }
  for (let k = 1; k < costs.length; k++) costs[k] = Math.max(costs[k], costs[k - 1] * 1.05); // strictly rising
  b.city.costs = costs.map((c) => Math.round(c > 1e4 ? Number(c.toPrecision(3)) : c));
  const w = runs.map((r) => (r[40] / 3600).toFixed(2));
  if (process.argv.includes('--write')) writeFileSync(FILE, JSON.stringify(b, null, 2) + '\n');
  console.log(`iter ${it} loss ${loss.toFixed(3)} c2 ${runs.map((r) => r[2]).join('/')} c5 ${runs.map((r) => r[5]).join('/')} c20 ${runs.map((r) => Math.round(r[20] / 60)).join('/')}m world ${w.join('/')}h`);
}

