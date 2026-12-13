import { describe, it, expect } from 'vitest';
import { extendRoute, stepRoute } from '../../src/city/draw';
import { parseRows, cellOf } from '../../src/game/turf/grid';
import { recordResult, loadProgress, PROGRESS_KEY } from '../../src/game/progress';

const g = parseRows(['.....', '.#.#.', '.....']);
const c = (x: number, y: number) => cellOf(g, x, y);

describe('drawing a route', () => {
  it('extends one road cell at a time and stepping back undoes', () => {
    let r = [c(0, 0)];
    r = extendRoute(g, r, c(1, 0), 9, new Set());
    r = extendRoute(g, r, c(2, 0), 9, new Set());
    expect(r).toEqual([c(0, 0), c(1, 0), c(2, 0)]);
    expect(extendRoute(g, r, c(1, 0), 9, new Set())).toEqual([c(0, 0), c(1, 0)]);
  });
  it('turning around on a rider or a pin is a U-turn, not an undo', () => {
    const r = [c(0, 0), c(1, 0), c(2, 0)];
    expect(extendRoute(g, r, c(1, 0), 9, new Set(), new Set([c(2, 0)]))).toEqual([c(0, 0), c(1, 0), c(2, 0), c(1, 0)]);
  });
  it('ignores blocks, blocked cells and cells over budget', () => {
    const r = [c(0, 0), c(1, 0)];
    expect(extendRoute(g, r, c(1, 1), 9, new Set())).toBe(r);
    expect(extendRoute(g, r, c(2, 0), 9, new Set([c(2, 0)]))).toBe(r);
    expect(extendRoute(g, r, c(2, 0), 1, new Set())).toBe(r);
  });
  it('fills a short gap from a fast drag, but not a long one', () => {
    const r = extendRoute(g, [c(0, 0)], c(2, 1), 9, new Set());
    expect(r[r.length - 1]).toBe(c(2, 1));
    expect(r.length).toBe(4);
    expect(extendRoute(g, [c(0, 0)], c(4, 2), 9, new Set())).toEqual([c(0, 0)]);
    // the gap fill stops at the budget
    expect(extendRoute(g, [c(0, 0)], c(2, 1), 2, new Set())).toHaveLength(3);
  });
  it('arrow keys step from the end of the route', () => {
    expect(stepRoute(g, [c(0, 0)], 1, 0, 9, new Set())).toEqual([c(0, 0), c(1, 0)]);
    expect(stepRoute(g, [c(0, 0)], -1, 0, 9, new Set())).toEqual([c(0, 0)]);
  });
});

describe('progress', () => {
  it('keeps the best stars and fares per level', () => {
    let p = recordResult({ levels: {} }, 'osl:base', 1, 100);
    p = recordResult(p, 'osl:base', 3, 50);
    expect(p.levels['osl:base']).toEqual({ stars: 3, bestFares: 100 });
  });
  it('drops corrupt saves instead of crashing', () => {
    const store: Record<string, string> = {};
    const localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
    (globalThis as { window?: unknown }).window ??= { localStorage };
    store[PROGRESS_KEY] = JSON.stringify({ levels: null });
    expect(loadProgress()).toEqual({ levels: {} });
    store[PROGRESS_KEY] = JSON.stringify({ levels: { 'osl:base': { stars: 9, bestFares: 500 }, bad: { stars: 'x' } } });
    expect(loadProgress().levels).toEqual({ 'osl:base': { stars: 3, bestFares: 500 } });
  });
});
