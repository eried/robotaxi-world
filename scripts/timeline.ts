import base from '../src/game/balance.json';
import { chooseBotPurchase, type BotName } from '../src/game/sim';
import { newGame, tick, buy, canAfford, ownedCityIds, type Balance } from '../src/game/rules';
const k = JSON.parse(process.argv[2] ?? '{}');
const b: Balance = JSON.parse(JSON.stringify(base));
if (k.cityScale !== undefined) b.city.costs = b.city.costs.map((c) => c * k.cityScale);
if (k.gv) { b.vehicles.cab.growth = k.gv; b.vehicles.van.growth = k.gv + 0.01; b.vehicles.semi.growth = k.gv + 0.02; }
if (k.go) b.vehicles.optimus.growth = k.go;
if (k.te !== undefined) { b.skills.traitEffect = k.te; b.skills.highwayEffect = k.te; }
if (k.fe !== undefined) b.skills.fleetEffect = k.fe;
if (k.tg) b.skills.trainGrowth = k.tg;
if (k.xg) b.skills.xpGrowth = k.xg;
if (k.np !== undefined) b.network.perCity = k.np;
if (k.cb !== undefined) b.corridorBonus = k.cb;
if (k.kb !== undefined) b.continentBonus = k.kb;
if (k.xb !== undefined) b.codexBonus = k.xb;
for (const bot of ['breadth', 'density', 'learning'] as BotName[]) {
  let s = newGame(process.argv[3] ?? 'aus', b);
  const times: string[] = [];
  let last = 1;
  for (let t = 0; t < 5 * 3600 && ownedCityIds(s).length < 40; t++) {
    s = tick(s, 1, b);
    for (let i = 0; i < 200; i++) { const p = chooseBotPurchase(s, bot, b); if (!p || !canAfford(s, p, b)) break; s = buy(s, p, b); }
    const n = ownedCityIds(s).length;
    if (n !== last) { last = n; times.push(`${n}@${(s.time / 60).toFixed(1)}`); }
  }
  console.log(bot, times.join(' '));
}
