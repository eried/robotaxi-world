// Draws the fleet: instanced vehicles driving loops around each owned city, with light trails.
import * as THREE from 'three';
import type { FlatModel } from './models';
import { BLOCK, cityFrame } from './ground';
import { vec3ToLatLon } from './geo';
import type { VehicleType } from '../game/world';
import type { Fleet } from '../game/rules';

interface Slot {
  type: VehicleType;
  city: string;
  n: THREE.Vector3; // city normal
  e1: THREE.Vector3; // tangent axes (grid x / y)
  e2: THREE.Vector3;
  x0: number; y0: number; x1: number; y1: number; // loop rectangle in local units
  speed: number; // loops per second (sign = direction)
  seed: number;
}

const TYPES: VehicleType[] = ['cab', 'van', 'semi', 'optimus'];
// true-to-life proportions: about 1.6e-4 world units per metre (optimus enlarged so it reads)
const SCALE: Record<VehicleType, number> = { cab: 0.00029, van: 0.00026, semi: 0.00024, optimus: 0.00045 };
const TRAIL_COLOR: Record<VehicleType, THREE.Color> = {
  cab: new THREE.Color('#ffc65a'),
  van: new THREE.Color('#58f0e0'),
  semi: new THREE.Color('#ffe3b0'),
  optimus: new THREE.Color('#58f0e0'),
};
const SEGMENTS = 120;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class FleetView {
  group = new THREE.Group();
  private meshes: Record<VehicleType, THREE.InstancedMesh[]> = { cab: [], van: [], semi: [], optimus: [] };
  private slots: Slot[] = [];
  private sig = '';
  private trail: THREE.Mesh;
  private trailUniforms = { time: { value: 0 }, fade: { value: 1 }, widthScale: { value: 1 } };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private f = new THREE.Vector3();
  private r = new THREE.Vector3();
  private basis = new THREE.Matrix4();

  constructor(models: Record<VehicleType, FlatModel>, private maxPerCity: number, private isLand?: (lat: number, lon: number) => boolean) {
    const cap = 40 * maxPerCity;
    for (const t of TYPES) {
      for (const part of models[t].parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, cap);
        im.count = 0;
        im.castShadow = true;
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.meshes[t].push(im);
        this.group.add(im);
      }
    }
    this.trail = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        uniforms: this.trailUniforms,
        vertexShader: `
          attribute float aU; attribute float aSeed; attribute float aSpeed; attribute vec3 aColor; attribute float aSide; attribute vec3 aSideDir;
          uniform float time; uniform float widthScale; varying float vA; varying vec3 vC; varying float vSide;
          void main(){
            float head = fract(time * aSpeed + aSeed);
            float d = fract(head - aU + 1.0);
            vA = smoothstep(0.32, 0.0, d) * smoothstep(0.0, 0.012, d);
            vC = aColor; vSide = aSide;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position + aSideDir * aSide * widthScale, 1.0);
          }`,
        fragmentShader: `
          uniform float fade; varying float vA; varying vec3 vC; varying float vSide;
          void main(){ float core = 1.0 - abs(vSide); float a = vA * core * fade; gl_FragColor = vec4(vC * a * 2.2, a); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 1;
    this.group.add(this.trail);
  }

  /** Rebuild slots when the fleet composition changes. */
  sync(cities: Record<string, Fleet>) {
    const sig = Object.entries(cities)
      .map(([id, f]) => `${id}:${this.visible(f).join(',')}`)
      .join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.slots = [];
    for (const [id, fleet] of Object.entries(cities)) {
      const { n, e1, e2 } = cityFrame(id);
      let h = hashString(id);
      const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0), (h & 0xffff) / 0xffff);
      const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
      const counts = this.visible(fleet);
      TYPES.forEach((t, ti) => {
        for (let i = 0; i < counts[ti]; i++) {
          let x0: number, y0: number, w: number, hh: number;
          if (t === 'optimus') {
            // robots stroll around a block near the depot, on the pavement
            const bx = ri(-1, 0), by = ri(-1, 0);
            const inset = 0.16;
            x0 = bx + inset; y0 = by + inset; w = 1 - inset * 2; hh = 1 - inset * 2;
          } else {
            // pick a loop whose corners are all on land (a few tries, then accept the last one)
            const p = new THREE.Vector3();
            const dry = (bx: number, by: number) => {
              if (!this.isLand) return true;
              p.copy(n).addScaledVector(e1, bx * BLOCK).addScaledVector(e2, by * BLOCK);
              const ll = vec3ToLatLon(p);
              return this.isLand(ll.lat, ll.lon);
            };
            let tries = 0;
            do {
              w = t === 'semi' ? ri(3, 4) : ri(1, 3);
              hh = t === 'semi' ? ri(2, 3) : ri(1, 2);
              x0 = ri(-4, 4 - w); y0 = ri(-4, 4 - hh);
            } while (++tries < 8 && !(dry(x0, y0) && dry(x0 + w, y0) && dry(x0, y0 + hh) && dry(x0 + w, y0 + hh)));
          }
          // drive on the right: shift the loop a little inside its block edge lines
          const lane = t === 'optimus' ? 0 : 0.045;
          this.slots.push({
            type: t, city: id, n, e1, e2,
            x0: (x0 + lane) * BLOCK, y0: (y0 + lane) * BLOCK, x1: (x0 + w - lane) * BLOCK, y1: (y0 + hh - lane) * BLOCK,
            speed: (t === 'optimus' ? 0.012 : (t === 'semi' ? 0.02 : 0.03) + rnd() * 0.025) * (rnd() < 0.5 ? 1 : -1),
            seed: rnd(),
          });
        }
      });
    }
    this.buildTrails();
  }

  private visible(f: Fleet): number[] {
    const raw = TYPES.map((t) => f[t]);
    const total = raw.reduce((a, b) => a + b, 0);
    const cap = this.maxPerCity;
    if (total <= cap) return raw;
    // keep at least one of each owned type, distribute the rest proportionally
    const out: number[] = raw.map((x) => (x > 0 ? 1 : 0));
    let left = cap - out.reduce((a, b) => a + b, 0);
    const weights = raw.map((x) => Math.max(0, x - 1));
    const wsum = weights.reduce((a, b) => a + b, 0) || 1;
    weights.forEach((w, i) => {
      const k = Math.min(left, Math.floor((w / wsum) * (cap - 4 + 0.999)));
      out[i] += Math.max(0, k);
      left -= Math.max(0, k);
    });
    return out;
  }

  private pointAt(s: Slot, u: number, out: THREE.Vector3, tangent?: THREE.Vector3) {
    const w = s.x1 - s.x0, h = s.y1 - s.y0, per = 2 * (w + h);
    let d = (((u % 1) + 1) % 1) * per;
    let x: number, y: number, tx: number, ty: number;
    if (d < w) { x = s.x0 + d; y = s.y0; tx = 1; ty = 0; }
    else if ((d -= w) < h) { x = s.x1; y = s.y0 + d; tx = 0; ty = 1; }
    else if ((d -= h) < w) { x = s.x1 - d; y = s.y1; tx = -1; ty = 0; }
    else { d -= w; x = s.x0; y = s.y1 - d; tx = 0; ty = -1; }
    out.copy(s.n).addScaledVector(s.e1, x).addScaledVector(s.e2, y).normalize();
    if (tangent) tangent.copy(s.e1).multiplyScalar(tx).addScaledVector(s.e2, ty).normalize();
    return out;
  }

  private buildTrails() {
    const trailSlots = this.slots.filter((s) => s.type !== 'optimus');
    const verts = trailSlots.length * (SEGMENTS + 1) * 2;
    const pos = new Float32Array(verts * 3);
    const aU = new Float32Array(verts);
    const aSeed = new Float32Array(verts);
    const aSpeed = new Float32Array(verts);
    const aSide = new Float32Array(verts);
    const aColor = new Float32Array(verts * 3);
    const aSideDir = new Float32Array(verts * 3);
    const idx: number[] = [];
    const p = new THREE.Vector3(), tg = new THREE.Vector3(), side = new THREE.Vector3();
    let v = 0;
    for (const s of trailSlots) {
      const w = s.type === 'semi' ? 0.00016 : 0.00011;
      const base = v;
      for (let i = 0; i <= SEGMENTS; i++) {
        const u = i / SEGMENTS;
        this.pointAt(s, u, p, tg);
        side.crossVectors(p, tg).normalize().multiplyScalar(w);
        const r = 1.00012;
        for (const sd of [-1, 1]) {
          pos.set([p.x * r, p.y * r, p.z * r], v * 3);
          aSideDir.set([side.x, side.y, side.z], v * 3);
          aU[v] = s.speed > 0 ? u : 1 - u;
          aSeed[v] = s.speed > 0 ? s.seed : 1 - s.seed;
          aSpeed[v] = Math.abs(s.speed);
          aSide[v] = sd;
          aColor.set([TRAIL_COLOR[s.type].r, TRAIL_COLOR[s.type].g, TRAIL_COLOR[s.type].b], v * 3);
          v++;
        }
        if (i < SEGMENTS) {
          const a = base + i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aU', new THREE.BufferAttribute(aU, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    g.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
    g.setAttribute('aSideDir', new THREE.BufferAttribute(aSideDir, 3));
    g.setIndex(idx);
    this.trail.geometry.dispose();
    this.trail.geometry = g;
  }

  update(time: number) {
    this.trailUniforms.time.value = time;
    const counters: Record<VehicleType, number> = { cab: 0, van: 0, semi: 0, optimus: 0 };
    for (const s of this.slots) {
      const u = (((time * s.speed + s.seed) % 1) + 1) % 1;
      this.pointAt(s, u, this.p, this.f);
      if (s.speed < 0) this.f.negate();
      const up = this.p; // unit normal at the surface point
      this.r.crossVectors(this.f, up).normalize();
      // model forward is +X, up is +Y, side is +Z
      this.basis.makeBasis(this.f, up, this.r);
      this.q.setFromRotationMatrix(this.basis);
      const sc = SCALE[s.type];
      this.s.set(sc, sc, sc);
      this.m.compose(this.p.clone().multiplyScalar(1.00011), this.q, this.s);
      const i = counters[s.type]++;
      for (const im of this.meshes[s.type]) im.setMatrixAt(i, this.m);
    }
    for (const t of TYPES) for (const im of this.meshes[t]) {
      im.count = counters[t];
      im.instanceMatrix.needsUpdate = true;
    }
  }

  setTrailFade(v: number) {
    this.trailUniforms.fade.value = v;
  }

  /** Trails widen with distance so the fleet still glows from orbit. */
  setCameraDistance(d: number) {
    this.trailUniforms.widthScale.value = Math.max(1, (d - 1) * 30);
  }
}
