// Generates stylised globe textures at runtime from Natural Earth land polygons.
import * as THREE from 'three';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import { CITIES } from '../game/world';

type Ring = [number, number][];

function landRings(topo: Topology): Ring[] {
  const fc = feature(topo, topo.objects.land as GeometryCollection) as unknown as GeoJSON.FeatureCollection;
  const rings: Ring[] = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (g.type === 'Polygon') rings.push(...(g.coordinates as Ring[]));
    else if (g.type === 'MultiPolygon') for (const poly of g.coordinates as Ring[][]) rings.push(...poly);
  }
  return rings;
}

function drawLand(ctx: CanvasRenderingContext2D, rings: Ring[], W: number, H: number) {
  const X = (lon: number) => ((lon + 180) / 360) * W;
  const Y = (lat: number) => ((90 - lat) / 180) * H;
  ctx.beginPath();
  for (const ring of rings) {
    // unwrap across the antimeridian
    const pts: [number, number][] = [];
    let prev = ring[0][0];
    let off = 0;
    for (const [lon, lat] of ring) {
      if (lon - prev > 180) off -= 360;
      else if (prev - lon > 180) off += 360;
      prev = lon;
      pts.push([lon + off, lat]);
    }
    const span = pts[pts.length - 1][0] - pts[0][0];
    if (Math.abs(span) > 180) {
      // ring around a pole: close it along the pole edge
      const poleLat = pts.reduce((a, p) => a + p[1], 0) < 0 ? -90 : 90;
      pts.push([pts[pts.length - 1][0], poleLat], [pts[0][0], poleLat]);
    }
    for (const shift of [-360, 0, 360]) {
      pts.forEach(([lon, lat], i) => (i === 0 ? ctx.moveTo(X(lon + shift), Y(lat)) : ctx.lineTo(X(lon + shift), Y(lat))));
      ctx.closePath();
    }
  }
  ctx.fill('nonzero');
}

// Small deterministic PRNG so the world looks the same every load.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

function fbm(x: number, y: number, z: number, oct: number): number {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; }
  return s;
}

/** Seamless spherical fbm into an RGBA canvas (alpha = value). */
function noiseCanvas(W: number, H: number, scale: number, oct: number, shape: (n: number, lat: number) => number, seed = 0, gray = false): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const th = (y / H) * Math.PI;
    const lat = 90 - (y / H) * 180;
    const sy = Math.cos(th), st = Math.sin(th);
    for (let x = 0; x < W; x++) {
      const ph = (x / W) * Math.PI * 2;
      const n = fbm((Math.cos(ph) * st + 3.1) * scale + seed, (sy + 5.7) * scale, (Math.sin(ph) * st + 1.3) * scale, oct);
      const v = Math.max(0, Math.min(1, shape(n, lat)));
      const i = (y * W + x) * 4;
      if (gray) { img.data[i] = img.data[i + 1] = img.data[i + 2] = v * 255; img.data[i + 3] = 255; }
      else { img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v * 255; }
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

export interface EarthTextures {
  day: THREE.CanvasTexture;
  night: THREE.CanvasTexture;
  mask: THREE.CanvasTexture;
  clouds: THREE.CanvasTexture;
  /** Natural Earth shaded relief (flat = 206/255) and a baked "how mountainous" map. */
  relief: THREE.Texture;
  rugged: THREE.Texture;
}

function loadData(url: string, anisotropy: number): Promise<THREE.Texture> {
  return new THREE.TextureLoader().loadAsync(url).then((t) => {
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    return t;
  });
}

export async function buildEarthTextures(landUrl: string, size: number, anisotropy: number): Promise<EarthTextures> {
  const base = landUrl.slice(0, landUrl.lastIndexOf('/') + 1);
  const reliefP = loadData(`${base}relief-${size >= 4096 ? 4096 : 2048}.jpg`, anisotropy);
  const ruggedP = loadData(`${base}rugged-1024.jpg`, 1);
  const topo = (await (await fetch(landUrl)).json()) as Topology;
  const rings = landRings(topo);
  const W = size, H = size / 2;

  // --- land mask
  const mask = document.createElement('canvas');
  mask.width = W; mask.height = H;
  const m = mask.getContext('2d')!;
  m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
  m.fillStyle = '#fff';
  drawLand(m, rings, W, H);

  // --- day colour
  const day = document.createElement('canvas');
  day.width = W; day.height = H;
  const d = day.getContext('2d')!;
  const ocean = d.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0, '#0b2440');
  ocean.addColorStop(0.25, '#0b2a52');
  ocean.addColorStop(0.5, '#0c3560');
  ocean.addColorStop(0.75, '#0b2a52');
  ocean.addColorStop(1, '#0b2440');
  d.fillStyle = ocean; d.fillRect(0, 0, W, H);
  // shallow-water halo around coasts
  d.save();
  d.filter = `blur(${Math.round(W / 300)}px)`;
  d.globalAlpha = 0.55;
  d.globalCompositeOperation = 'lighter';
  d.drawImage(tint(mask, '#145f78'), 0, 0);
  d.restore();
  // land colour by latitude band
  const land = document.createElement('canvas');
  land.width = W; land.height = H;
  const l = land.getContext('2d')!;
  const lg = l.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0.0, '#dfe8f2');
  lg.addColorStop(0.13, '#c3d1de');
  lg.addColorStop(0.2, '#55716a');
  lg.addColorStop(0.3, '#3f6158');
  lg.addColorStop(0.36, '#8c7b5a');
  lg.addColorStop(0.42, '#a08a5f');
  lg.addColorStop(0.47, '#3e6a55');
  lg.addColorStop(0.53, '#386650');
  lg.addColorStop(0.6, '#8f7d58');
  lg.addColorStop(0.67, '#4c6b5c');
  lg.addColorStop(0.8, '#62786f');
  lg.addColorStop(0.86, '#dfe8f2');
  lg.addColorStop(1.0, '#f2f6fa');
  l.fillStyle = lg; l.fillRect(0, 0, W, H);
  // texture variation
  const n = noiseCanvas(512, 256, 3.2, 5, (v) => (v - 0.35) * 1.6);
  l.globalCompositeOperation = 'soft-light';
  l.globalAlpha = 0.9;
  l.drawImage(tint(n, '#000000', false), 0, 0, W, H);
  l.globalAlpha = 0.5;
  l.drawImage(tint(noiseCanvas(512, 256, 9, 4, (v) => (v - 0.4) * 2, 11), '#ffffff', false), 0, 0, W, H);
  l.globalAlpha = 1;
  maskAlphaFromLuma(l, W, H, mask);
  d.drawImage(land, 0, 0);
  // thin glowing coastline
  d.save();
  d.globalCompositeOperation = 'lighter';
  d.globalAlpha = 0.35;
  d.filter = `blur(${Math.max(1, Math.round(W / 2048))}px)`;
  d.drawImage(edge(mask, W, H), 0, 0);
  d.restore();

  // --- night lights
  const night = document.createElement('canvas');
  night.width = W; night.height = H;
  const nl = night.getContext('2d')!;
  nl.fillStyle = '#000'; nl.fillRect(0, 0, W, H);
  const maskData = m.getImageData(0, 0, W, H).data;
  const onLand = (x: number, y: number) => maskData[((Math.floor(y) * W + Math.floor(x)) << 2)] > 128;
  const rand = rng(7);
  nl.globalCompositeOperation = 'lighter';
  const dot = (x: number, y: number, r: number, a: number) => {
    const g = nl.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,214,140,${a})`);
    g.addColorStop(1, 'rgba(255,160,60,0)');
    nl.fillStyle = g;
    nl.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const px = W / 4096;
  // scattered towns on habitable land
  for (let i = 0; i < 26000; i++) {
    const x = rand() * W;
    const lat = Math.asin(rand() * 2 - 1) * (180 / Math.PI);
    if (Math.abs(lat) > 62) continue;
    const y = ((90 - lat) / 180) * H;
    if (!onLand(x, y)) continue;
    const temperate = 1 - Math.abs(Math.abs(lat) - 35) / 40;
    if (rand() > 0.25 + temperate * 0.5) continue;
    dot(x, y, (1 + rand() * 2.5) * px, 0.18 + rand() * 0.3);
  }
  // dense metro clusters at game cities
  for (const c of CITIES) {
    const cx = ((c.lon + 180) / 360) * W;
    const cy = ((90 - c.lat) / 180) * H;
    // modest metro glow: owned cities get their light from the gold markers instead
    dot(cx, cy, 14 * px, 0.16);
    for (let i = 0; i < 70; i++) {
      const r = Math.pow(rand(), 1.8) * 40 * px;
      const a = rand() * Math.PI * 2;
      const x = cx + Math.cos(a) * r * 1.3;
      const y = cy + Math.sin(a) * r;
      if (!onLand(x, y)) continue;
      dot(x, y, (1 + rand() * 2) * px, 0.15 + rand() * 0.2);
    }
  }

  // --- clouds
  const cloudW = Math.min(1024, W / 2);
  const clouds = noiseCanvas(cloudW, cloudW / 2, 2.4, 6, (v, lat) => {
    const band = 0.75 + 0.35 * Math.cos((lat * Math.PI) / 30) * (1 - Math.abs(lat) / 120);
    return Math.pow(Math.max(0, v * band - 0.4) * 2.4, 1.3);
  }, 31, true);

  const mk = (cv: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  const [relief, rugged] = await Promise.all([reliefP, ruggedP]);
  return { day: mk(day, true), night: mk(night, true), mask: mk(mask, false), clouds: mk(clouds, false), relief, rugged };
}

/** Colour a mask. fromLuma: source is an opaque black/white mask; otherwise its alpha is used. */
function tint(src: HTMLCanvasElement, color: string, fromLuma = true): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d')!;
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(fromLuma ? lumaToAlpha(src) : src, 0, 0);
  return c;
}

function lumaToAlpha(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d')!;
  x.drawImage(src, 0, 0);
  const img = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) { img.data[i + 3] = img.data[i]; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; }
  x.putImageData(img, 0, 0);
  return c;
}

function maskAlphaFromLuma(ctx: CanvasRenderingContext2D, W: number, H: number, mask: HTMLCanvasElement) {
  // destination-in with an opaque mask keeps everything; use luma as alpha instead
  ctx.globalCompositeOperation = 'copy';
  const tmp = document.createElement('canvas');
  tmp.width = W; tmp.height = H;
  const t = tmp.getContext('2d')!;
  t.drawImage(ctx.canvas, 0, 0);
  t.globalCompositeOperation = 'destination-in';
  t.drawImage(lumaToAlpha(mask), 0, 0);
  ctx.drawImage(tmp, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}

function edge(mask: HTMLCanvasElement, W: number, H: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  const a = lumaToAlpha(mask);
  const w = Math.max(1, Math.round(W / 2048));
  x.filter = `blur(${w}px)`;
  x.drawImage(tint(mask, '#7fe9df'), 0, 0);
  x.filter = 'none';
  x.globalCompositeOperation = 'destination-out';
  x.drawImage(a, 0, 0);
  return c;
}
