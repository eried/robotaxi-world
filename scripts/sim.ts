// Usage: npx tsx scripts/sim.ts [start] [hours]
import { simulate, type BotName } from '../src/game/sim';
const start = process.argv[2] ?? 'aus';
const hours = Number(process.argv[3] ?? 4);
const fmt = (x: number | null) => (x === null ? '  -   ' : (x / 60).toFixed(1).padStart(6) + 'm');
for (const bot of ['breadth', 'density', 'learning'] as BotName[]) {
  const t0 = Date.now();
  const r = simulate(bot, start, hours * 3600);
  console.log(
    `${bot.padEnd(9)} city2 ${fmt(r.secondCity)} city5 ${fmt(r.fifthCity)} world ${fmt(r.worldCovered)} ` +
      `idleMax ${r.longestNothingAffordable}s cities ${r.finalCities} buys ${JSON.stringify(r.purchases)} (${Date.now() - t0}ms)`,
  );
}
