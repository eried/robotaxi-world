// Best result per level (city plus variant), kept in localStorage.
import { load, save } from '../core/storage';

export const PROGRESS_KEY = 'rw2.progress';
export interface Progress { levels: Record<string, { stars: number; bestFares: number }> }

export function loadProgress(): Progress {
  const p = load<Progress>(PROGRESS_KEY);
  return p && typeof p.levels === 'object' ? p : { levels: {} };
}

/** Keeps the best stars and the best fares independently. Pure. */
export function recordResult(p: Progress, levelKey: string, stars: number, fares: number): Progress {
  const old = p.levels[levelKey] ?? { stars: 0, bestFares: 0 };
  return { levels: { ...p.levels, [levelKey]: { stars: Math.max(old.stars, stars), bestFares: Math.max(old.bestFares, fares) } } };
}

export function saveProgress(p: Progress) { save(PROGRESS_KEY, p); }
