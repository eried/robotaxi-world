// Prints how each bot does on a city. Usage: npm run sim [recipeId]
import { runBot, type BotName } from '../src/game/td/bots';

const city = process.argv[2] ?? 'osl';
for (const bot of ['idle', 'random', 'greedy'] as BotName[]) {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = runBot(bot, city, seed);
    console.log(`${bot.padEnd(6)} seed ${seed}: ${r.won ? 'won ' : 'lost'} failedWave ${r.failedWave ?? '-'} fares ${r.fares} trust ${r.trust} flat ${r.anyFlat} actions ${r.actions}`);
  }
}
