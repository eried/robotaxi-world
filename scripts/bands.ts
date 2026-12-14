// npx tsx scripts/bands.ts [levelId|all] [seeds]
// Prints how each bot does on each level. Use it to tune balance.json.
import B from '../src/balance.json';
import { play, type BotName } from '../src/sim/bots';
import type { Level } from '../src/sim/sim';

const which = process.argv[2] ?? 'all';
const seeds = Number(process.argv[3] ?? 1);
const levels = (B.levels as Level[]).filter((l) => which === 'all' || l.id === which);
for (const level of levels) {
  const row: string[] = [level.id.padEnd(9)];
  for (const bot of ['idle', 'reckless', 'human', 'smart'] as BotName[]) {
    let wins = 0, time = 0, served = 0, cuts = 0, stars = 0, stolen = 0;
    for (let k = 0; k < seeds; k++) {
      const r = play(level, bot, level.seed + k * 101);
      if (r.phase === 'won') { wins++; time += r.time; stars += r.stars; } else if (bot === 'idle') time += r.time;
      served += r.served; cuts += r.cuts; stolen += r.stolen;
    }
    row.push(`${bot} ${wins}/${seeds} t${wins ? Math.round(time / wins) : bot === 'idle' ? Math.round(time / seeds) : '-'} s${(served / seeds).toFixed(0)}-${(stolen / seeds).toFixed(0)} c${(cuts / seeds).toFixed(1)} *${wins ? (stars / wins).toFixed(1) : '-'}`.padEnd(30));
  }
  console.log(row.join(' '));
}
