// Prints how each bot does on a city. Usage: npm run sim [recipeId] [seeds]
import { runBot, type BotName } from '../src/game/turf/bots';
import { makeCtx } from '../src/game/turf/rules';

const ctx = makeCtx(process.argv[2] ?? 'osl');
const seeds = Number(process.argv[3] ?? 10);
for (const bot of ['idle', 'random', 'greedy', 'blocker'] as BotName[]) {
  let wins = 0, rounds = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = runBot(ctx, bot, seed);
    if (r.won) { wins++; rounds += r.rounds; }
    if (seeds <= 10) console.log(`${bot.padEnd(6)} seed ${seed}: ${r.won ? 'won ' : 'lost'} round ${r.rounds} zones ${r.zones} served ${r.served} stolen ${r.stolen} walked ${r.walked} ${r.lostReason ?? ''}`);
  }
  console.log(`${bot}: ${wins}/${seeds} wins${wins ? `, avg win round ${(rounds / wins).toFixed(1)}` : ''}`);
}
