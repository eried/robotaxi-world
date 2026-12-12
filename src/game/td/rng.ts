// Seeded RNG (mulberry32). State is a single uint32 so it can live in match state.

export function rngNext(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  return [((r ^ (r >>> 14)) >>> 0) / 4294967296, t];
}

export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    const [v, n] = rngNext(s);
    s = n;
    return v;
  };
}
