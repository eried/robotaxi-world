// Company names, colours and what their drivers say. Fictional parody fleets, no real brands.
import type { Company, RivalId } from './types';

export const BRAND: Record<Company, { name: string; color: number; css: string; tag: string }> = {
  you: { name: 'Robotaxi', color: 0xf2bd56, css: '#f2bd56', tag: 'No driver. No small talk.' },
  checker: { name: 'Checker & Sons', color: 0xf2c230, css: '#f2c230', tag: 'Cash only since 1971.' },
  lyfd: { name: 'Lyfd', color: 0xff4fa3, css: '#ff4fa3', tag: 'Moustache included.' },
  yoober: { name: 'Yoober', color: 0xc9ced8, css: '#c9ced8', tag: 'Your driver is 2 min away. Forever.' },
};

type Line = 'arrive' | 'steal' | 'honk' | 'stuck' | 'cancel';

export const LINES: Record<RivalId, Record<Line, string[]>> = {
  checker: {
    arrive: ['Checker & Sons is in town. They know every street. From 1971.', 'An old yellow cab rolls in. The meter is already running.'],
    steal: ['Hop in. Card machine is broken.', 'Forty years, never used a map.', 'Got one. Meter was already running.'],
    honk: ['HONK. Who painted this?', 'HONK HONK. This was a street yesterday.', 'I am not turning. HONK.'],
    stuck: ['Smoke break.', 'Reading the paper.'],
    cancel: ['Lunch.'],
  },
  lyfd: {
    arrive: ['Lyfd is here. Pink car, fist bumps, moustache on the grille.'],
    steal: ['Fist bump? No? Okay.', 'Welcome aboard, friend!', 'Love the energy. Five stars please.'],
    honk: ['No worries, rerouting with good vibes.'],
    stuck: ['Can\'t get there. Took a selfie instead.', 'Blocked. Posting about it.'],
    cancel: ['Vibe check failed.'],
  },
  yoober: {
    arrive: ['Yoober has arrived. Surge pricing is in effect.'],
    steal: ['Surge x3.2. Thanks for riding.', 'Your trip has a small fee. And a medium fee.', 'Rate your driver. Or else.'],
    honk: ['Recalculating.'],
    stuck: ['Recalculating... recalculating...', 'Your driver is 2 min away.', 'Looking for drivers near you.'],
    cancel: ['Driver cancelled. Finding you another driver.', 'Driver cancelled. Again.'],
  },
};

export const pickLine = (id: RivalId, kind: Line): string => {
  const list = LINES[id][kind];
  return list[Math.floor(Math.random() * list.length)];
};

/** Rider colours: each rider and their drop-off pin share one. */
export const RIDER_HUES = [0x4fd1c5, 0x7aa2ff, 0xb98cff, 0xff8a65, 0x8bd450, 0x5ad1ff, 0xf4f1ea, 0x3fa7ff];
