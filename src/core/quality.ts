export type Tier = 'desktop' | 'car' | 'phone';

export interface Quality {
  tier: Tier;
  pixelRatio: number;
  msaa: number;
  shadowSize: number;
  bloomScale: number;
  textureSize: number; // equirect width for generated globe textures
  stars: number;
  maxVehiclesPerCity: number;
  sphereSegments: number;
}

export const TIERS: Record<Tier, Omit<Quality, 'tier' | 'pixelRatio'> & { maxDpr: number }> = {
  desktop: { maxDpr: 2, msaa: 4, shadowSize: 2048, bloomScale: 1, textureSize: 4096, stars: 4000, maxVehiclesPerCity: 30, sphereSegments: 160 },
  car: { maxDpr: 1, msaa: 4, shadowSize: 1024, bloomScale: 0.5, textureSize: 2048, stars: 2000, maxVehiclesPerCity: 16, sphereSegments: 112 },
  phone: { maxDpr: 1.5, msaa: 0, shadowSize: 1024, bloomScale: 0.5, textureSize: 2048, stars: 1500, maxVehiclesPerCity: 14, sphereSegments: 96 },
};

/** Pick a tier from the user agent and screen. `?quality=car` overrides it. */
export function detectTier(): Tier {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'desktop' || q === 'car' || q === 'phone') return q;
  const ua = navigator.userAgent;
  if (/Tesla|QtCarBrowser/i.test(ua)) return 'car';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 820;
  if (/Android|iPhone|iPad|Mobile/i.test(ua) || (coarse && small)) return 'phone';
  return 'desktop';
}

export function qualityFor(tier: Tier): Quality {
  const t = TIERS[tier];
  return {
    tier,
    pixelRatio: Math.min(window.devicePixelRatio || 1, t.maxDpr),
    msaa: t.msaa,
    shadowSize: t.shadowSize,
    bloomScale: t.bloomScale,
    textureSize: t.textureSize,
    stars: t.stars,
    maxVehiclesPerCity: t.maxVehiclesPerCity,
    sphereSegments: t.sphereSegments,
  };
}
