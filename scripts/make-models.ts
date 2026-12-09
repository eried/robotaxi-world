// Generates the original vehicle models as GLB files in assets/models/.
// They are authored in code for this project (CC0). Replace any file with your own GLB of the same name.
// Usage: npm run models
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Node has Blob but no FileReader; GLTFExporter needs readAsArrayBuffer / readAsDataURL.
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  onload: (() => void) | null = null;
  readAsArrayBuffer(b: Blob) {
    b.arrayBuffer().then((buf) => { this.result = buf; this.onload?.(); this.onloadend?.(); });
  }
  readAsDataURL(b: Blob) {
    b.arrayBuffer().then((buf) => {
      this.result = `data:${b.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
      this.onload?.(); this.onloadend?.();
    });
  }
}
(globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader;

// ---------- palette ----------
const M = {
  gold: new THREE.MeshStandardMaterial({ name: 'paint_gold', color: 0xe3a945, metalness: 0.8, roughness: 0.26 }),
  glass: new THREE.MeshStandardMaterial({ name: 'glass', color: 0x0a1330, metalness: 0.9, roughness: 0.06 }),
  trim: new THREE.MeshStandardMaterial({ name: 'trim', color: 0x15171d, metalness: 0.3, roughness: 0.55 }),
  tyre: new THREE.MeshStandardMaterial({ name: 'tyre', color: 0x111216, metalness: 0.0, roughness: 0.92 }),
  hub: new THREE.MeshStandardMaterial({ name: 'hub', color: 0xd7dbe4, metalness: 0.85, roughness: 0.3 }),
  white: new THREE.MeshStandardMaterial({ name: 'shell_white', color: 0xf1f3f7, metalness: 0.1, roughness: 0.35 }),
  gunmetal: new THREE.MeshStandardMaterial({ name: 'gunmetal', color: 0x2a2e38, metalness: 0.75, roughness: 0.35 }),
  silver: new THREE.MeshStandardMaterial({ name: 'silver', color: 0xc4cad6, metalness: 0.7, roughness: 0.32 }),
  head: new THREE.MeshStandardMaterial({ name: 'head_light', color: 0xffffff, emissive: 0xe9fbff, emissiveIntensity: 4 }),
  tail: new THREE.MeshStandardMaterial({ name: 'tail_light', color: 0x330008, emissive: 0xff2a50, emissiveIntensity: 3 }),
  teal: new THREE.MeshStandardMaterial({ name: 'accent_teal', color: 0x0d3b38, emissive: 0x3fd8c9, emissiveIntensity: 3 }),
};

function extrude(shape: THREE.Shape, width: number, bevel = 0.06, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 18,
  });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

function wheel(r: number, w: number): THREE.Group {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28), M.tyre);
  tyre.rotation.x = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, w + 0.02, 28), M.hub);
  hub.rotation.x = Math.PI / 2;
  g.add(tyre, hub);
  return g;
}

function addWheels(root: THREE.Object3D, xs: number[], z: number, r: number, w = 0.26) {
  for (const x of xs) for (const s of [-1, 1]) {
    const wh = wheel(r, w);
    wh.position.set(x, r, s * z);
    root.add(wh);
  }
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

// ---------- lofted hulls: smooth bodies swept through superellipse cross-sections ----------
interface Sec { w: number; yb: number; yt: number; n: number }
type SecFn = (x: number) => Sec;

/** Half-width of a section at height y (superellipse), 0 outside it. */
function zAt(s: Sec, y: number): number {
  const yc = (s.yb + s.yt) / 2, hh = (s.yt - s.yb) / 2;
  const t = Math.abs(y - yc) / Math.max(hh, 1e-6);
  if (t >= 1) return 0;
  return s.w * Math.pow(1 - Math.pow(t, s.n), 1 / s.n);
}

/** Sweep a section along x. f0..f1 picks a horizontal band of the section by height (-1 bottom .. 1 top);
 *  grow pushes the band outward so trim and light lines sit just proud of the paint. */
type Band = number | ((s: Sec) => number);
/** A band edge at a fixed height y instead of a fraction, so bands stay level as the section shrinks at the tips. */
const atY = (y: number): Band => (s) => Math.max(-1, Math.min(1, (y - (s.yb + s.yt) / 2) / Math.max(1e-6, (s.yt - s.yb) / 2)));

function loft(x0: number, x1: number, sec: SecFn, f0b: Band, f1b: Band, mat: THREE.Material, nx = 96, nt = 18, grow = 0): THREE.Mesh {
  const pos: number[] = [], idx: number[] = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const x = x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(Math.PI * u)); // denser at the ends
      const s = sec(x);
      const yc = (s.yb + s.yt) / 2, hh = (s.yt - s.yb) / 2;
      const f0 = typeof f0b === 'number' ? f0b : f0b(s), f1 = typeof f1b === 'number' ? f1b : f1b(s);
      const thOf = (f: number) => Math.sign(f) * Math.asin(Math.min(1, Math.pow(Math.abs(f), s.n / 2)));
      const th0 = thOf(f0), th1 = thOf(f1);
      for (let j = 0; j <= nt; j++) {
        const th = th0 + ((th1 - th0) * j) / nt;
        const c = Math.cos(th), sn = Math.sin(th);
        const cy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / s.n), cz = Math.pow(Math.abs(c), 2 / s.n);
        // offset along the section's outward direction (also at the tips, so bands never z-fight the paint)
        pos.push(x, yc + hh * cy + grow * cy, side * (s.w * cz + grow * cz));
      }
    }
    for (let i = 0; i < nx; i++) for (let j = 0; j < nt; j++) {
      const a = base + i * (nt + 1) + j, b2 = a + nt + 1;
      if (side < 0) idx.push(a, a + 1, b2, a + 1, b2 + 1, b2);
      else idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

/** Rounds the ends of a body: 0 at the tips, 1 once r away from them. */
function endRound(x: number, x0: number, x1: number, rFront: number, rBack: number): number {
  const d0 = (x - x0) / rBack, d1 = (x1 - x) / rFront;
  const k = (d: number) => (d >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - d) * (1 - d))));
  return Math.min(k(d0), k(d1));
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function aeroWheel(r: number, w: number, cover: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(r - w * 0.35, w * 0.42, 12, 36), M.tyre);
  tyre.scale.set(1, 1, 1.15);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, w * 0.8, 36), cover);
  disc.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.76, r * 0.035, 8, 40), M.silver);
  rim.position.z = w * 0.41;
  const rim2 = rim.clone();
  rim2.position.z = -w * 0.41;
  g.add(rim, rim2);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.16, w * 0.84, 20), M.trim);
  cap.rotation.x = Math.PI / 2;
  g.add(tyre, disc, cap);
  return g;
}

// ---------- Cybercab look-alike ----------
// Low two-seat coupe, teardrop in plan (tail narrower than the nose), one dark canopy that runs
// from a steep screen into a long fastback, full-width light bars, big aero-covered wheels.
interface CabOpts {
  half: number; roof: number; beltF: number; beltR: number; rearW: number; noseR: number; tailR: number;
  n: number; canopyN: number; screenX: number; wheelR: number; twoTone: boolean; spine: boolean; lightW: number;
}
const CAB: CabOpts = { half: 2.0, roof: 1.28, beltF: 0.88, beltR: 0.97, rearW: 0.88, noseR: 0.45, tailR: 0.24, n: 3.4, canopyN: 2.4, screenX: 1.05, wheelR: 0.37, twoTone: false, spine: false, lightW: 0.12 };

function makeCab(opts: Partial<CabOpts> = {}): THREE.Group {
  const o = { ...CAB, ...opts };
  const root = new THREE.Group();
  root.name = 'cab';
  const X0 = -o.half, X1 = o.half, k = o.half / 2; // k scales lengthwise features
  const WF = 1.22 * k, WR = -1.28 * k, WRAD = o.wheelR;
  const belt = (x: number) => lerp(o.beltR, o.beltF, smooth(X0 + 0.1, 1.0 * k, x)) - 0.16 * smooth(1.25 * k, X1, x);
  const body: SecFn = (x) => {
    const e = endRound(x, X0, X1, o.noseR, o.tailR);
    const w = lerp(o.rearW, 0.97, smooth(X0, -0.3 * k, x)) - 0.05 * smooth(1.3 * k, X1, x);
    const yb = 0.24 + 0.1 * smooth(X1 - 0.4, X1, x) + 0.18 * smooth(X0 + 0.4, X0, x);
    return { w: w * e, yb, yt: belt(x), n: o.n };
  };
  root.add(loft(X0, X1, body, -1, 1, M.gold, 72, 14));
  root.add(loft(X0, X1, body, -1, o.twoTone ? 0.05 : -0.55, M.trim, 72, o.twoTone ? 8 : 4, 0.004));

  const G0 = X0 + 0.03, G1 = o.screenX * k;
  const peak = -0.05 * k;
  const roof = (x: number) => (x > peak ? lerp(o.roof, belt(G1), smooth(peak, G1, x) ** 1.15) : lerp(belt(G0) + 0.05, o.roof, smooth(G0, peak, x) ** 0.7));
  const canopy: SecFn = (x) => {
    const b = belt(x) - 0.012;
    const h = Math.max(0.004, roof(x) - b);
    const e = endRound(x, G0, G1, 0.55, 0.12);
    return { w: Math.max(0.01, zAt(body(x), b - 0.035) - 0.015) * e, yb: b - h, yt: b + h, n: o.canopyN };
  };
  root.add(loft(G0, G1, canopy, 0, 1, M.glass, 64, 10));
  if (o.spine) root.add(loft(G0 + 0.4, G1 - 0.5, (x) => { const c = canopy(x); return { ...c, w: c.w * 0.3 }; }, 0.75, 1, M.gold, 48, 4, 0.006));

  root.add(loft(X1 - 0.38, X1, body, 0.5, 0.5 + o.lightW, M.head, 40, 3, 0.006));
  root.add(loft(X0, X0 + 0.22, body, 0.66, 0.84, M.tail, 40, 3, 0.006));

  for (const x of [WF, WR]) for (const sd of [-1, 1]) {
    const zs = zAt(body(x), WRAD + 0.15);
    const arch = new THREE.Mesh(new THREE.CircleGeometry(WRAD + 0.07, 32, 0, Math.PI), M.trim);
    arch.position.set(x, WRAD - 0.02, sd * (zs + 0.003));
    if (sd < 0) arch.rotation.y = Math.PI;
    root.add(arch);
    const w = aeroWheel(WRAD, 0.24, M.gunmetal);
    w.position.set(x, WRAD, sd * (zs - 0.04));
    root.add(w);
  }
  return root;
}

// ---------- Robovan look-alike ----------
// Long streamlined capsule with rounded ends, very low floor and hidden wheels, a dark glass band
// wrapping all the way round the upper body, and light lines wrapping round below it.
interface VanOpts { half: number; height: number; w: number; n: number; endR: number; slope: number; glass: [number, number]; twoTone: boolean }
const VAN: VanOpts = { half: 3.7, height: 2.0, w: 1.12, n: 4.5, endR: 0.9, slope: 0, glass: [0.18, 0.8], twoTone: false };

function makeVan(opts: Partial<VanOpts> = {}): THREE.Group {
  const o = { ...VAN, ...opts };
  const root = new THREE.Group();
  root.name = 'van';
  const X0 = -o.half, X1 = o.half;
  const body: SecFn = (x) => {
    const e = endRound(x, X0, X1, o.endR, o.endR);
    // optional streamliner ends: the roof sweeps down towards both tips
    const drop = o.slope * (1 - endRound(x, X0, X1, 1.6, 1.6));
    return { w: o.w * e, yb: 0.13, yt: o.height - drop, n: o.n };
  };
  root.add(loft(X0, X1, body, -1, 1, M.gold, 80, 14));
  root.add(loft(X0, X1, body, -1, o.twoTone ? -0.1 : -0.78, M.trim, 80, o.twoTone ? 8 : 4, 0.004));
  root.add(loft(X0, X1, body, o.glass[0], o.glass[1], M.glass, 80, 10, 0.004));
  root.add(loft(X0, X1, body, o.glass[0] - 0.1, o.glass[0] - 0.05, M.head, 80, 2, 0.006));
  root.add(loft(X0, X1, body, -0.6, -0.56, M.teal, 80, 2, 0.006));
  const wx = o.half - 1.15;
  for (const x of [wx, -wx]) for (const sd of [-1, 1]) {
    const w = aeroWheel(0.28, 0.2, M.trim);
    w.position.set(x, 0.28, sd * (o.w - 0.28));
    root.add(w);
  }
  return root;
}

// ---------- Robovan look-alike, streamliner profile ----------
// A long, low capsule whose roof sweeps down into a rounded bullet nose at both ends (nose tip at about
// 40% height), a tight curve underneath, hidden wheels, one dark glass band and a light line wrapping round.
interface RoboOpts { half: number; height: number; w: number; n: number; topR: number; botR: number; planR: number; tip: number; body: THREE.Material; lower: THREE.Material | null; glass: [number, number] }
// glass is given as absolute heights (bottom, top) in metres
const ROBO: RoboOpts = { half: 3.8, height: 2.05, w: 1.06, n: 3.2, topR: 1.9, botR: 0.55, planR: 1.25, tip: 0.82, body: M.gold, lower: null, glass: [1.0, 1.78] };

function makeRobovan(opts: Partial<RoboOpts> = {}): THREE.Group {
  const o = { ...ROBO, ...opts };
  const root = new THREE.Group();
  root.name = 'van';
  const X0 = -o.half, X1 = o.half, FLOOR = 0.14;
  // elliptical fall-off towards each tip: 0 at the tip, 1 once r away from it
  const ell = (x: number, r: number) => { const d = Math.min(x - X0, X1 - x) / r; return d >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - d) * (1 - d))); };
  const body: SecFn = (x) => ({
    w: o.w * ell(x, o.planR),
    yt: o.tip + (o.height - o.tip) * ell(x, o.topR),
    yb: o.tip - (o.tip - FLOOR) * ell(x, o.botR),
    n: o.n,
  });
  root.add(loft(X0, X1, body, -1, 1, o.body, 96, 16));
  root.add(loft(X0, X1, body, -1, atY(0.32), M.trim, 96, 4, 0.01));
  if (o.lower) root.add(loft(X0, X1, body, atY(0.32), atY(0.78), o.lower, 96, 8, 0.01));
  root.add(loft(X0, X1, body, atY(o.glass[0]), atY(o.glass[1]), M.glass, 96, 12, 0.005));
  root.add(loft(X0, X1, body, atY(o.glass[0] - 0.12), atY(o.glass[0] - 0.07), M.head, 96, 2, 0.007));
  // hidden wheels: only the bottoms show under the skirt
  const wx = o.half - 1.35;
  for (const x of [wx, -wx]) for (const sd of [-1, 1]) {
    const wh = aeroWheel(0.3, 0.2, M.trim);
    wh.position.set(x, 0.3, sd * (o.w - 0.34));
    root.add(wh);
  }
  return root;
}

// ---------- Electric semi look-alike: tall smooth cab with a wraparound glass face ----------
interface SemiOpts { trailer: THREE.Material | null; trailerLen: number; stripe: THREE.Material }
const SEMI: SemiOpts = { trailer: M.silver, trailerLen: 9.6, stripe: M.gold };

function makeSemiNew(opts: Partial<SemiOpts> = {}): THREE.Group {
  const o = { ...SEMI, ...opts };
  const root = new THREE.Group();
  root.name = 'semi';
  const C0 = 1.85, C1 = 5.3, ROOF = 3.62, NOSE = 1.25, R = 2.05; // front curve starts R before the nose
  const top = (x: number) => {
    if (x < C1 - R) return ROOF;
    const t = (x - (C1 - R)) / R; // 0 at the start of the curve, 1 at the nose
    return NOSE + (ROOF - NOSE) * Math.pow(Math.max(0, 1 - Math.pow(t, 2.3)), 1 / 2.3);
  };
  const cab: SecFn = (x) => ({ w: 1.26 * endRound(x, C0, C1, 0.3, 0.18), yb: 0.55, yt: top(x), n: 5.5 });
  root.add(loft(C0, C1, cab, -1, 1, M.gold, 80, 16));
  // big glass face: the windscreen over the front curve, wrapping into the side windows
  root.add(loft(C1 - R - 0.25, C1, cab, atY(1.95), atY(3.45), M.glass, 64, 12, 0.006));
  root.add(loft(C1 - 0.9, C1, cab, atY(1.12), atY(1.2), M.head, 32, 2, 0.016)); // level light bar across the nose
  root.add(loft(C0, C1, cab, -1, atY(0.95), M.trim, 80, 4, 0.014)); // side fairing skirt
  // trailer: a soft-edged box at the cab's roof height
  if (o.trailer) {
    const T1 = 1.7, T0 = T1 - o.trailerLen;
    const tr: SecFn = (x) => ({ w: 1.28 * endRound(x, T0, T1, 0.22, 0.22), yb: 0.95, yt: ROOF + 0.04, n: 9 });
    root.add(loft(T0, T1, tr, -1, 1, o.trailer, 40, 16));
    root.add(loft(T0, T1, tr, -0.6, -0.5, o.stripe, 40, 2, 0.006));
    root.add(loft(T0, T0 + 0.1, tr, -0.45, -0.3, M.tail, 6, 2, 0.008));
    root.add(box(o.trailerLen - 0.6, 0.3, 1.1, M.trim, (T0 + T1) / 2, 0.82));
    addWheels(root, [T0 + 1.9, T0 + 0.8], 1.08, 0.52, 0.36);
  } else {
    root.add(loft(C0 - 0.05, C0 + 0.1, cab, -0.4, -0.25, M.tail, 6, 2, 0.008));
  }
  root.add(box(C1 - C0 + 0.6, 0.3, 1.1, M.trim, (C0 + C1) / 2 - 0.3, 0.72));
  addWheels(root, [4.35, 2.55, 1.45], 1.1, 0.52, 0.36);
  return root;
}

// ---------- Electric semi tractor with trailer (original design) ----------
function makeSemi(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'semi';
  const cab = new THREE.Shape();
  cab.moveTo(2.2, 0.55);
  cab.lineTo(4.7, 0.55);
  cab.quadraticCurveTo(5.0, 0.6, 5.0, 1.2);
  cab.quadraticCurveTo(4.9, 2.6, 3.6, 3.25);
  cab.lineTo(2.3, 3.3);
  cab.lineTo(2.2, 0.55);
  root.add(extrude(cab, 2.5, 0.12, M.gold));

  const wind = new THREE.Shape();
  wind.moveTo(4.62, 1.85);
  wind.quadraticCurveTo(4.3, 2.75, 3.55, 3.08);
  wind.lineTo(3.3, 2.9);
  wind.lineTo(4.3, 1.85);
  wind.lineTo(4.62, 1.85);
  const w = extrude(wind, 2.56, 0.05, M.glass);
  root.add(w);

  root.add(box(9.4, 2.7, 2.55, M.silver, -2.8, 2.2));
  root.add(box(9.42, 0.18, 2.58, M.gold, -2.8, 1.25));
  root.add(box(9.44, 0.05, 2.6, M.teal, -2.8, 3.2));
  root.add(box(0.06, 0.08, 2.2, M.head, 5.02, 0.95));
  root.add(box(0.05, 0.2, 2.4, M.tail, -7.52, 1.1));
  root.add(box(10.5, 0.35, 1.2, M.trim, -1.6, 0.7));
  addWheels(root, [4.0, 2.7], 1.08, 0.52, 0.36);
  addWheels(root, [-5.6, -6.7], 1.08, 0.52, 0.36);
  return root;
}

// ---------- Generic humanoid service robot (original design) ----------
interface BotOpts { body: THREE.Material; joint: THREE.Material; accent: THREE.Material; slim: number; bulk: number; tall: number }
const BOT: BotOpts = { body: M.white, joint: M.trim, accent: M.teal, slim: 1, bulk: 1, tall: 1 };

function makeOptimus(opts: Partial<BotOpts> = {}): THREE.Group {
  const o = { ...BOT, ...opts };
  const root = new THREE.Group();
  root.name = 'optimus';
  const cap = (r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, rz = 0, rx = 0) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 20), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    root.add(m);
    return m;
  };
  // head with visor
  const head = cap(0.12, 0.08, o.body, 0, 1.62, 0);
  head.scale.set(1.0, 1.0, 0.95);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 16, -Math.PI / 2.2, Math.PI / 1.1, Math.PI * 0.32, Math.PI * 0.3), M.glass);
  visor.position.set(0.012, 1.63, 0);
  root.add(visor);
  root.add(box(0.012, 0.015, 0.14, o.accent, 0.125, 1.6));
  cap(0.05, 0.08, o.joint, 0, 1.47, 0); // neck
  // torso
  const torso = cap(0.19, 0.28, o.body, 0, 1.18, 0);
  torso.scale.set(0.75 * o.bulk, 1.0, 1.25 * o.bulk);
  root.add(box(0.02, 0.22, 0.03, o.accent, 0.15, 1.2));
  const pelvis = cap(0.15, 0.06, o.joint, 0, 0.9, 0);
  pelvis.scale.set(0.8, 1, 1.15);
  // arms
  for (const s of [-1, 1]) {
    cap(0.075, 0.03, o.joint, 0, 1.36, s * 0.27); // shoulder
    cap(0.058 * o.slim, 0.22, o.body, 0, 1.18, s * 0.3 * o.bulk);
    cap(0.05 * o.slim, 0.2, o.body, 0.04, 0.9, s * 0.31 * o.bulk, 0.15);
    cap(0.045, 0.04, o.joint, 0.07, 0.72, s * 0.31); // hand
    // legs
    cap(0.085 * o.slim, 0.3, o.body, 0, 0.62, s * 0.11);
    cap(0.07 * o.slim, 0.3, o.body, 0, 0.26, s * 0.11);
    const foot = box(0.24, 0.06, 0.1, o.joint, 0.05, 0.03, s * 0.11);
    root.add(foot);
  }
  root.scale.setScalar(o.tall);
  return root;
}

// ---------- Humanoid look-alike: smooth helmet head with a flush black glass face, no nose ----------
interface HumOpts { body: THREE.Material; joint: THREE.Material; face: THREE.Material; slim: number; tall: number }
const HUM: HumOpts = { body: M.white, joint: M.trim, face: M.glass, slim: 1, tall: 1 };

function makeHumanoid(opts: Partial<HumOpts> = {}): THREE.Group {
  const o = { ...HUM, ...opts };
  const root = new THREE.Group();
  root.name = 'optimus';
  const ell = (sx: number, sy: number, sz: number, mat: THREE.Material, x: number, y: number, z = 0, seg = 28) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)), mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };
  const cap = (r: number, len: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r * o.slim, len, 8, 20), mat);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };
  // head: a rounded helmet, its front covered by a smooth glass face that follows the same curve
  ell(0.112, 0.128, 0.102, o.body, -0.006, 1.62);
  const face = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.2, Math.PI * 0.52), o.face);
  face.scale.set(0.116, 0.13, 0.104);
  face.position.set(-0.004, 1.62, 0);
  root.add(face);
  cap(0.045, 0.06, o.joint, 0, 1.47, 0); // neck
  // torso: a chest plate tapering into a dark waist, then the pelvis
  const chest = cap(0.15, 0.2, o.body, 0, 1.24, 0);
  chest.scale.set(0.72, 1, 1.15);
  ell(0.08, 0.09, 0.12, o.joint, 0, 1.03);
  ell(0.09, 0.07, 0.135, o.body, 0, 0.91);
  for (const s of [-1, 1]) {
    ell(0.058, 0.058, 0.058, o.joint, 0, 1.37, s * 0.215); // shoulder
    cap(0.047, 0.18, o.body, 0, 1.2, s * 0.245); // upper arm
    ell(0.042, 0.042, 0.042, o.joint, 0, 1.065, s * 0.245); // elbow
    cap(0.042, 0.16, o.body, 0.01, 0.93, s * 0.245); // forearm
    ell(0.036, 0.055, 0.03, o.joint, 0.015, 0.79, s * 0.245); // hand
    ell(0.06, 0.06, 0.06, o.joint, 0, 0.83, s * 0.095); // hip
    cap(0.07, 0.26, o.body, 0, 0.66, s * 0.095); // thigh
    ell(0.055, 0.055, 0.055, o.joint, 0.005, 0.475, s * 0.095); // knee
    cap(0.056, 0.27, o.body, 0, 0.28, s * 0.095); // shin
    root.add(box(0.21, 0.055, 0.085, o.joint, 0.04, 0.03, s * 0.095)); // foot
  }
  root.scale.setScalar(o.tall);
  return root;
}

async function exportGlb(obj: THREE.Object3D, file: string) {
  const exporter = new GLTFExporter();
  const scene = new THREE.Scene();
  scene.add(obj);
  const buf = (await exporter.parseAsync(scene, { binary: true })) as ArrayBuffer;
  writeFileSync(file, Buffer.from(buf));
  console.log(file, (buf.byteLength / 1024).toFixed(1) + ' KB');
}

// Variant 1 of each vehicle is the default file (assets/models/<type>.glb); 2–6 live in variants/.
// The last slot keeps the previous default so nothing is lost.
export const VARIANTS: Record<string, { name: string; make: () => THREE.Group }[]> = {
  cab: [
    { name: 'Original', make: () => makeCab() },
    { name: 'Low & long', make: () => makeCab({ half: 2.15, roof: 1.18, rearW: 0.84, noseR: 0.6, wheelR: 0.38 }) },
    { name: 'Crisp', make: () => makeCab({ n: 6, canopyN: 3.6, noseR: 0.3, tailR: 0.16, lightW: 0.16 }) },
    { name: 'Two-tone', make: () => makeCab({ twoTone: true, spine: true }) },
    { name: 'Bubble', make: () => makeCab({ half: 1.85, roof: 1.42, screenX: 1.25, n: 2.8, canopyN: 2.0, wheelR: 0.4 }) },
    { name: 'Wide stance', make: () => makeCab({ rearW: 0.95, n: 4, wheelR: 0.4, lightW: 0.14 }) },
  ],
  van: [
    { name: 'Streamliner', make: () => makeRobovan() },
    { name: 'Silver', make: () => makeRobovan({ body: M.silver }) },
    { name: 'Two-tone', make: () => makeRobovan({ lower: M.gunmetal }) },
    { name: 'Long & low', make: () => makeRobovan({ half: 4.2, height: 1.9, topR: 2.3 }) },
    { name: 'Panorama', make: () => makeRobovan({ glass: [0.85, 1.9] }) },
    { name: 'Previous', make: () => makeVan() },
  ],
  semi: [
    { name: 'Glass face', make: () => makeSemiNew() },
    { name: 'Gold trailer', make: () => makeSemiNew({ trailer: M.gold, stripe: M.trim }) },
    { name: 'Dark trailer', make: () => makeSemiNew({ trailer: M.gunmetal }) },
    { name: 'Short haul', make: () => makeSemiNew({ trailerLen: 6.6 }) },
    { name: 'Tractor only', make: () => makeSemiNew({ trailer: null }) },
    { name: 'Previous', make: () => makeSemi() },
  ],
  optimus: [
    { name: 'Glass face', make: () => makeHumanoid() },
    { name: 'Silver', make: () => makeHumanoid({ body: M.silver }) },
    { name: 'Midnight', make: () => makeHumanoid({ body: M.gunmetal, joint: M.trim }) },
    { name: 'Gold', make: () => makeHumanoid({ body: M.gold }) },
    { name: 'Slim', make: () => makeHumanoid({ slim: 0.85, tall: 1.05 }) },
    { name: 'Previous', make: () => makeOptimus() },
  ],
};

mkdirSync('assets/models/variants', { recursive: true });
for (const [type, list] of Object.entries(VARIANTS)) {
  for (let i = 0; i < list.length; i++) {
    await exportGlb(list[i].make(), i === 0 ? `assets/models/${type}.glb` : `assets/models/variants/${type}-${i + 1}.glb`);
  }
}
writeFileSync('assets/models/variants/index.json', JSON.stringify(Object.fromEntries(Object.entries(VARIANTS).map(([t, l]) => [t, l.map((v) => v.name)])), null, 2) + '\n');
