// Progress lives in localStorage. Bad or missing data falls back to a fresh save, never a crash.
const KEY = 'cybercab-turf-v1';

export interface Save { stars: Record<string, number>; music: boolean; sound: boolean }

const fresh = (): Save => ({ stars: {}, music: true, sound: true });

export function load(): Save {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return fresh();
    const stars: Record<string, number> = {};
    if (raw.stars && typeof raw.stars === 'object') {
      for (const [k, v] of Object.entries(raw.stars)) if (typeof v === 'number' && v >= 1 && v <= 3) stars[k] = Math.floor(v);
    }
    return { stars, music: raw.music !== false, sound: raw.sound !== false };
  } catch {
    return fresh();
  }
}

export function store(s: Save) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: progress lasts this visit */ }
}
