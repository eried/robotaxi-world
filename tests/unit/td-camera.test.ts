import { describe, it, expect } from 'vitest';
import { fitDistance, CITY_FOV, CITY_PITCH, CITY_MARGIN } from '../../src/render/cityCamera';
import { buildCity, RECIPES } from '../../src/game/td/recipe';

describe('city camera fit', () => {
  it('grows when the screen gets narrower and with margin', () => {
    const wide = fitDistance(12, 16, 1.6, 20, 50, 0.06), tall = fitDistance(12, 16, 0.46, 20, 50, 0.06);
    expect(tall).toBeGreaterThan(wide);
    expect(fitDistance(12, 16, 1, 20, 50, 0.2)).toBeGreaterThan(fitDistance(12, 16, 1, 20, 50, 0.06));
  });
  it('fit keeps pads tappable on a 390x844 phone (HUD bars 56 px top, 150 px bottom)', () => {
    const W = 390, H = 844 - 56 - 150;
    const d = fitDistance(12, 16, W / H, 2 * Math.atan(Math.tan((CITY_FOV / 2) * Math.PI / 180) * H / 844) * 180 / Math.PI, CITY_PITCH, CITY_MARGIN);
    const tv = Math.tan((CITY_FOV / 2) * Math.PI / 180) * H / 844;
    const px = H / (2 * tv * d); // CSS px per board unit at the board centre
    expect(px).toBeGreaterThanOrEqual(28);
    const m = buildCity(RECIPES.osl, 1);
    const sin = Math.sin(CITY_PITCH * Math.PI / 180);
    let min = Infinity;
    for (const a of m.pads) for (const b of m.pads) if (a !== b) {
      const dx = (a % m.w) - (b % m.w), dy = Math.floor(a / m.w) - Math.floor(b / m.w);
      min = Math.min(min, Math.hypot(dx * px, dy * px * sin));
    }
    expect(min).toBeGreaterThanOrEqual(44);
  });
});
