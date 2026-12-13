import { describe, it, expect } from 'vitest';
import { fitDistance, CITY_FOV, CITY_PITCH, CITY_MARGIN } from '../../src/render/cityCamera';
import { buildCity, RECIPES } from '../../src/game/turf/recipe';

describe('city camera fit', () => {
  it('grows when the screen gets narrower and with margin', () => {
    const wide = fitDistance(12, 16, 1.6, 20, 50, 0.06), tall = fitDistance(12, 16, 0.46, 20, 50, 0.06);
    expect(tall).toBeGreaterThan(wide);
    expect(fitDistance(12, 16, 1, 20, 50, 0.2)).toBeGreaterThan(fitDistance(12, 16, 1, 20, 50, 0.06));
  });
  it('fit keeps street cells big enough to draw on with a finger on a 390x844 phone (bars 56 px top, 170 px bottom)', () => {
    const m = buildCity(RECIPES.osl);
    const W = 390, H = 844 - 56 - 170;
    const d = fitDistance(m.w, m.h, W / H, 2 * Math.atan(Math.tan((CITY_FOV / 2) * Math.PI / 180) * H / 844) * 180 / Math.PI, CITY_PITCH, CITY_MARGIN);
    const tv = Math.tan((CITY_FOV / 2) * Math.PI / 180) * H / 844;
    const px = H / (2 * tv * d); // CSS px per board unit at the board centre
    expect(px).toBeGreaterThanOrEqual(26);
    // rows are foreshortened by the camera pitch; they still need room for a fingertip
    expect(px * Math.sin(CITY_PITCH * Math.PI / 180)).toBeGreaterThanOrEqual(20);
  });
});
