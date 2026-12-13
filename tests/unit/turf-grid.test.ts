import { describe, it, expect } from 'vitest';
import { parseRows, distanceField, cellOf, nextStep, FieldCache } from '../../src/game/turf/grid';
import { makeRng } from '../../src/game/turf/rng';

const rows = ['....', '.##.', '....'];
describe('grid', () => {
  it('parses and rejects ragged rows', () => {
    const g = parseRows(rows);
    expect([g.w, g.h]).toEqual([4, 3]);
    expect(() => parseRows(['..', '...'])).toThrow();
    expect(() => parseRows(['.x'])).toThrow();
  });
  it('bfs distances go around blocks', () => {
    const g = parseRows(rows);
    const f = distanceField(g, [cellOf(g, 0, 0)]);
    expect(f[cellOf(g, 3, 2)]).toBe(5);
    expect(f[cellOf(g, 1, 1)]).toBe(-1);
  });
  it('nextStep walks downhill and stops at target', () => {
    const g = parseRows(rows);
    const t = cellOf(g, 0, 0);
    const f = new FieldCache(g).get(t);
    let c = cellOf(g, 3, 2), n = 0;
    while (c !== t && n++ < 20) c = nextStep(g, f, c);
    expect(c).toBe(t);
    expect(n).toBe(5);
  });
  it('rng is deterministic', () => {
    const a = makeRng(7), b = makeRng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
