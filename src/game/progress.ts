// Best result per level (city plus variant), kept in localStorage.
import { load, save } from '../core/storage';

export const PROGRESS_KEY = 'rw2.progress';
export interface Progress { levels: Record<string, { stars: number; bestFares: number }> }

/** Reads saved progress, dropping anything malformed instead of trusting it. */
export function loadProgress(): Progress {
  const raw = load<{ levels?: unknown }>(PROGRESS_KEY);
  const levels: Progress['levels'] = {};
  if (raw && raw.levels && typeof raw.levels === 'object') {
    for (const [k, v] of Object.entries(raw.levels as Record<string, unknown>)) {
      const e = v as { stars?: unknown; bestFares?: unknown } | null;
      if (!e || typeof e.stars !== 'number' || typeof e.bestFares !== 'number' || !isFinite(e.stars) || !isFinite(e.bestFares)) continue;
      levels[k] = { stars: Math.max(0, Math.min(3, Math.round(e.stars))), bestFares: Math.max(0, e.bestFares) };
    }
  }
  return { levels };
}

/** Keeps the best stars and the best fares independently. Pure. */
export function recordResult(p: Progress, levelKey: string, stars: number, fares: number): Progress {
  const old = p.levels[levelKey] ?? { stars: 0, bestFares: 0 };
  return { levels: { ...p.levels, [levelKey]: { stars: Math.max(old.stars, stars), bestFares: Math.max(old.bestFares, fares) } } };
}

export function saveProgress(p: Progress) { save(PROGRESS_KEY, p); }
