// Placeholder settlement on all the land the player has not automated yet: plain grey boxes,
// generated on the fly near the camera. Nothing is stored: every grid cell on the globe decides
// from a hash of its own coordinates whether it holds a building, weighted by
//   - land (Natural Earth mask) and a habitable-latitude factor,
//   - closeness to any of the 40 game cities (grey towns around unowned cities, suburbs around owned ones),
//   - a coarse noise field that scatters small towns across the countryside.
// Owned cities have their own lit skyline (ground.ts); the grey suburbs fade out of its edge so a
// city reads as part of a landscape instead of a circle.
import * as THREE from 'three';
import { CITIES } from '../game/world';
import { latLonToVec3 } from './geo';
import { BLOCK, CITY_RADIUS } from './ground';

const G = BLOCK; // grid cell, in radians on the unit globe (same spacing as city blocks)
const SIGMA = 0.045; // reach of a city's suburbs, in radians

/** Integer hash -> [0, 1). Same cell, same answer, every session. */
function hash(i: number, j: number, k: number): number {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise on the sphere (3D lattice), used to place small towns. */
function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  const L = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz + 9173);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** Fast land lookup from the globe's land-mask canvas (equirectangular), downsampled once. */
export type LandLookup = (lat: number, lon: number) => boolean;

export function landLookup(mask: HTMLCanvasElement): LandLookup {
  const W = 2048, H = 1024;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(mask, 0, 0, W, H);
  const rgba = x.getImageData(0, 0, W, H).data;
  const bits = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) bits[i] = rgba[i * 4] > 127 ? 1 : 0;
  return (lat, lon) => {
    const px = Math.min(W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * W)));
    const py = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H)));
    return bits[py * W + px] === 1;
  };
}

const DEG = 180 / Math.PI;
const cityDirs = CITIES.map((c) => ({ id: c.id, n: latLonToVec3(c.lat, c.lon).normalize() }));

export class Hinterland {
  readonly mesh: THREE.InstancedMesh;
  private isLand: LandLookup;
  private owned = new Set<string>();
  private lastFocus = new THREE.Vector3();
  private lastRise = -1;
  private lastRadius = 0;
  private dirty = true;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();
  private tmpFocus = new THREE.Vector3();

  constructor(isLand: LandLookup, private capacity: number) {
    this.isLand = isLand;
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    // faint on purpose: low-contrast and half see-through, they hint at a landscape without competing with your cities
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a8f86, roughness: 1, metalness: 0, envMapIntensity: 0.2, transparent: true, opacity: 0.42 });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  setOwned(ids: string[]) {
    const key = ids.slice().sort().join(',');
    if (key !== [...this.owned].sort().join(',')) { this.owned = new Set(ids); this.dirty = true; }
  }

  /** Call every frame; regenerates only when the camera has moved enough or the zoom changed the rise. */
  update(focusIn: THREE.Vector3, dist: number) {
    const focus = this.tmpFocus.copy(focusIn).normalize();
    const rise = 1 - THREE.MathUtils.smoothstep(dist, 1.1, 1.4);
    this.mesh.visible = rise > 0.01;
    if (!this.mesh.visible) return;
    const radius = THREE.MathUtils.clamp((dist - 1) * 1.7 + 0.04, 0.06, 0.26);
    const moved = focus.angleTo(this.lastFocus);
    if (!this.dirty && moved < this.lastRadius * 0.2 && Math.abs(rise - this.lastRise) < 0.05 && Math.abs(radius - this.lastRadius) < 0.02) return;
    this.dirty = false;
    this.lastFocus.copy(focus);
    this.lastRise = rise;
    this.lastRadius = radius;
    this.generate(focus, radius, rise);
  }

  private density(n: THREE.Vector3, lat: number): number {
    // habitable band: dense in temperate latitudes, nearly empty at the poles
    const climate = THREE.MathUtils.clamp(1 - Math.abs(Math.abs(lat) - 35) / 38, 0.08, 1) * (Math.abs(lat) > 66 ? 0.1 : 1);
    let city = 0;
    for (const c of cityDirs) {
      const a = n.angleTo(c.n);
      if (a > SIGMA * 3) continue;
      if (this.owned.has(c.id) && a < CITY_RADIUS * 0.82) return -1; // inside a lit skyline
      city = Math.max(city, Math.exp(-((a / SIGMA) ** 2)));
    }
    // small towns: peaks of a fine noise field, gated by a coarse one so whole regions stay empty
    const region = vnoise(n.x * 9, n.y * 9, n.z * 9);
    const town = THREE.MathUtils.smoothstep(vnoise(n.x * 95, n.y * 95, n.z * 95), 0.72, 0.9) * THREE.MathUtils.smoothstep(region, 0.35, 0.65);
    // ragged suburbs: noise bends the falloff so sprawl spreads in lobes, never a clean circle
    const sprawl = city * (0.35 + 1.1 * vnoise(n.x * 40 + 7, n.y * 40, n.z * 40));
    return Math.min(0.9, (0.004 + 0.85 * sprawl + 0.75 * town) * climate);
  }

  private generate(focus: THREE.Vector3, radius: number, rise: number) {
    const fLat = Math.asin(THREE.MathUtils.clamp(focus.y, -1, 1));
    const fLon = Math.atan2(-focus.z, focus.x); // matches latLonToVec3's convention (checked below)
    const lat0 = Math.floor((fLat - radius) / G), lat1 = Math.ceil((fLat + radius) / G);
    let count = 0;
    const cell = new THREE.Vector3();
    for (let i = lat0; i <= lat1 && count < this.capacity; i++) {
      const latc = (i + 0.5) * G;
      if (Math.abs(latc) > 1.45) continue;
      const cos = Math.cos(latc);
      const nLon = Math.max(1, Math.round((2 * Math.PI * cos) / G)); // cells around this latitude ring
      const span = Math.min(Math.PI, radius / Math.max(0.05, cos));
      const j0 = Math.floor(((fLon - span + Math.PI) / (2 * Math.PI)) * nLon);
      const j1 = Math.ceil(((fLon + span + Math.PI) / (2 * Math.PI)) * nLon);
      for (let jj = j0; jj <= j1 && count < this.capacity; jj++) {
        const j = ((jj % nLon) + nLon) % nLon;
        const r0 = hash(i, j, 1);
        const lonc = ((j + 0.25 + r0 * 0.5) / nLon) * 2 * Math.PI - Math.PI;
        const latj = latc + (hash(i, j, 2) - 0.5) * G * 0.5;
        const latD = latj * DEG, lonD = lonc * DEG;
        cell.copy(latLonToVec3(latD, lonD)).normalize();
        if (cell.angleTo(focus) > radius) continue;
        if (!this.isLand(latD, lonD)) continue;
        const d = this.density(cell, latD);
        if (d < 0 || hash(i, j, 3) > d) continue;
        // a plain box: footprint inside the cell, taller near cities
        // houses in the countryside, bigger blocks towards a city
        const size = 0.18 + d * 0.32;
        const w = G * size * (0.8 + hash(i, j, 4) * 0.5), dep = G * size * (0.8 + hash(i, j, 5) * 0.5);
        // low, and sinking into the ground towards the edge of the generated patch so it has no visible rim
        const edge = 1 - THREE.MathUtils.smoothstep(cell.angleTo(focus), radius * 0.55, radius);
        const h = G * (0.03 + hash(i, j, 6) * 0.06) * (1 + d * 1.6) * rise * edge;
        const east = new THREE.Vector3(0, 1, 0).cross(cell).normalize();
        const north = new THREE.Vector3().crossVectors(cell, east);
        this.m.makeBasis(east, north, cell);
        this.q.setFromRotationMatrix(this.m);
        this.p.copy(cell).multiplyScalar(1.0001);
        this.s.set(w, dep, Math.max(1e-5, h));
        this.m.compose(this.p, this.q, this.s);
        this.mesh.setMatrixAt(count, this.m);
        const g = 0.75 + hash(i, j, 7) * 0.25; // greys only: placeholders, not places yet
        this.mesh.setColorAt(count, this.col.setRGB(g, g, g * 1.03));
        count++;
      }
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
