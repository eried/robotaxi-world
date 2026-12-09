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
function loft(x0: number, x1: number, sec: SecFn, f0: number, f1: number, mat: THREE.Material, nx = 96, nt = 18, grow = 0): THREE.Mesh {
  const pos: number[] = [], idx: number[] = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const x = x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(Math.PI * u)); // denser at the ends
      const s = sec(x);
      const yc = (s.yb + s.yt) / 2, hh = (s.yt - s.yb) / 2;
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
function makeCab(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'cab';
  const X0 = -2.0, X1 = 2.0;
  const WF = 1.22, WR = -1.28, WRAD = 0.37;
  const belt = (x: number) => lerp(0.97, 0.88, smooth(-1.9, 1.0, x)) - 0.16 * smooth(1.25, 2.0, x); // hood drops to the nose
  const body: SecFn = (x) => {
    const e = endRound(x, X0, X1, 0.45, 0.24);
    const w = lerp(0.88, 0.97, smooth(-2.0, -0.3, x)) - 0.05 * smooth(1.3, 2.0, x); // teardrop plan
    const yb = 0.24 + 0.1 * smooth(1.6, 2.0, x) + 0.18 * smooth(-1.6, -2.0, x);
    return { w: w * e, yb, yt: belt(x), n: 3.4 };
  };
  root.add(loft(X0, X1, body, -1, 1, M.gold, 72, 14));
  // dark lower band along the sills and bumpers
  root.add(loft(X0, X1, body, -1, -0.55, M.trim, 72, 4, 0.004));

  // canopy: a dome on the beltline from the screen base (x=1.05) to the tail
  const G0 = -1.97, G1 = 1.05;
  const roof = (x: number) => (x > -0.05 ? lerp(1.28, belt(G1), smooth(-0.05, G1, x) ** 1.15) : lerp(belt(G0) + 0.05, 1.28, smooth(G0, -0.05, x) ** 0.7));
  const canopy: SecFn = (x) => {
    const b = belt(x) - 0.012;
    const h = Math.max(0.004, roof(x) - b);
    // the screen base curves back at its corners instead of ending in a straight lip
    const e = endRound(x, G0, G1, 0.55, 0.12);
    // sit inside the body's real width just under the beltline (its section is already rounding in)
    return { w: Math.max(0.01, zAt(body(x), b - 0.035) - 0.015) * e, yb: b - h, yt: b + h, n: 2.4 };
  };
  root.add(loft(G0, G1, canopy, 0, 1, M.glass, 64, 10));

  // full-width light bars across the nose and the tail, as slices of the hull surface
  root.add(loft(1.62, X1, body, 0.5, 0.62, M.head, 40, 3, 0.006));
  root.add(loft(X0, -1.78, body, 0.66, 0.84, M.tail, 40, 3, 0.006));

  for (const x of [WF, WR]) for (const sd of [-1, 1]) {
    // dark arch behind the wheel, then the wheel set slightly proud of the flank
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
function makeVan(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'van';
  const X0 = -3.7, X1 = 3.7;
  const body: SecFn = (x) => {
    const e = endRound(x, X0, X1, 0.9, 0.9); // capsule ends in plan; bands stay level all the way round
    return { w: 1.12 * e, yb: 0.13, yt: 2.0, n: 4.5 };
  };
  root.add(loft(X0, X1, body, -1, 1, M.gold, 80, 14));
  root.add(loft(X0, X1, body, -1, -0.78, M.trim, 80, 4, 0.004)); // skirt
  root.add(loft(X0, X1, body, 0.18, 0.8, M.glass, 80, 10, 0.004)); // wraparound glass band
  root.add(loft(X0, X1, body, 0.08, 0.13, M.head, 80, 2, 0.006)); // light line under the glass
  root.add(loft(X0, X1, body, -0.6, -0.56, M.teal, 80, 2, 0.006)); // low accent line
  for (const x of [2.55, -2.55]) for (const sd of [-1, 1]) {
    const w = aeroWheel(0.28, 0.2, M.trim);
    w.position.set(x, 0.28, sd * 0.84);
    root.add(w);
  }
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
function makeOptimus(): THREE.Group {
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
  const head = cap(0.12, 0.08, M.white, 0, 1.62, 0);
  head.scale.set(1.0, 1.0, 0.95);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 16, -Math.PI / 2.2, Math.PI / 1.1, Math.PI * 0.32, Math.PI * 0.3), M.glass);
  visor.position.set(0.012, 1.63, 0);
  root.add(visor);
  root.add(box(0.012, 0.015, 0.14, M.teal, 0.125, 1.6));
  cap(0.05, 0.08, M.trim, 0, 1.47, 0); // neck
  // torso
  const torso = cap(0.19, 0.28, M.white, 0, 1.18, 0);
  torso.scale.set(0.75, 1.0, 1.25);
  root.add(box(0.02, 0.22, 0.03, M.teal, 0.15, 1.2));
  const pelvis = cap(0.15, 0.06, M.trim, 0, 0.9, 0);
  pelvis.scale.set(0.8, 1, 1.15);
  // arms
  for (const s of [-1, 1]) {
    cap(0.075, 0.03, M.trim, 0, 1.36, s * 0.27); // shoulder
    cap(0.058, 0.22, M.white, 0, 1.18, s * 0.3);
    cap(0.05, 0.2, M.white, 0.04, 0.9, s * 0.31, 0.15);
    cap(0.045, 0.04, M.trim, 0.07, 0.72, s * 0.31); // hand
    // legs
    cap(0.085, 0.3, M.white, 0, 0.62, s * 0.11);
    cap(0.07, 0.3, M.white, 0, 0.26, s * 0.11);
    const foot = box(0.24, 0.06, 0.1, M.trim, 0.05, 0.03, s * 0.11);
    root.add(foot);
  }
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

mkdirSync('assets/models', { recursive: true });
await exportGlb(makeCab(), 'assets/models/cab.glb');
await exportGlb(makeVan(), 'assets/models/van.glb');
await exportGlb(makeSemi(), 'assets/models/semi.glb');
await exportGlb(makeOptimus(), 'assets/models/optimus.glb');
