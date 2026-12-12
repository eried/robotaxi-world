import { describe, it, expect } from 'vitest';
import { buildCity, RECIPES } from '../../src/game/td/recipe';
import { distanceField, Tile } from '../../src/game/td/grid';

const m = buildCity(RECIPES.osl, 1);
describe('oslo board', () => {
  it('is 12x16 with 10 to 14 pads and 3 named hotspots', () => {
    expect([m.w, m.h]).toEqual([12, 16]);
    expect(m.pads.length).toBeGreaterThanOrEqual(10);
    expect(m.pads.length).toBeLessThanOrEqual(14);
    expect(m.hotspots.map((h) => h.id).sort()).toEqual(['harbour', 'park', 'station']);
  });
  it('pads are not road and each touches a road curb', () => {
    m.pads.forEach((p, i) => {
      expect(m.tiles[p]).not.toBe(Tile.Road);
      expect(m.tiles[m.padCurb[i]]).toBe(Tile.Road);
    });
  });
  it('every hotspot curb reaches every pad curb and an edge', () => {
    for (const h of m.hotspots) {
      const f = distanceField(m, [h.curb]);
      for (const c of m.padCurb) expect(f[c]).toBeGreaterThan(-1);
      expect(m.edges.some((e) => f[e] > -1)).toBe(true);
    }
  });
  it('has water on the bottom row and 5 waves', () => {
    expect([...m.tiles.slice((m.h - 1) * m.w)].every((t) => t === Tile.Water)).toBe(true);
    expect(RECIPES.osl.waves).toHaveLength(5);
  });
  it('start charger is one of the pads', () => {
    expect(m.startPad).toBeGreaterThanOrEqual(0);
  });
  it('pads do not sit on hotspots', () => {
    for (const h of m.hotspots) expect(m.pads).not.toContain(h.cell);
  });
});
