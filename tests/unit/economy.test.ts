// Economy simulation without rendering: three bots play 4 hours of game time.
import { describe, expect, it } from 'vitest';
import { simulate, type BotName, type SimResult } from '../../src/game/sim';

const BOTS: BotName[] = ['breadth', 'density', 'learning'];
const HOURS = 4;

for (const start of ['aus', 'osl']) {
  describe(`economy from ${start}`, () => {
    const results: SimResult[] = BOTS.map((b) => simulate(b, start, HOURS * 3600));
    const report = results.map((r) =>
      `${r.bot}: city2 ${r.secondCity}s city5 ${r.fifthCity}s world ${r.worldCovered === null ? 'never' : (r.worldCovered / 3600).toFixed(2) + 'h'} idleMax ${r.longestNothingAffordable}s`,
    ).join('\n');
    console.log(`[economy ${start}]\n${report}`);

    for (const r of results) {
      it(`${r.bot}: second city within 60 s`, () => {
        expect(r.secondCity).not.toBeNull();
        expect(r.secondCity!).toBeLessThanOrEqual(60);
      });
      it(`${r.bot}: fifth city within 5 min`, () => {
        expect(r.fifthCity).not.toBeNull();
        expect(r.fifthCity!).toBeLessThanOrEqual(300);
      });
      it(`${r.bot}: world covered in 3 to 4 h`, () => {
        expect(r.worldCovered).not.toBeNull();
        expect(r.worldCovered!).toBeGreaterThanOrEqual(3 * 3600);
        expect(r.worldCovered!).toBeLessThanOrEqual(4 * 3600);
      });
      it(`${r.bot}: never more than 60 s with nothing affordable`, () => expect(r.longestNothingAffordable).toBeLessThanOrEqual(60));
    }
    it('no bot is more than 30% faster than another', () => {
      const t = results.map((r) => r.worldCovered ?? Infinity);
      expect(Math.max(...t) / Math.min(...t)).toBeLessThanOrEqual(1.3);
    });
  });
}
