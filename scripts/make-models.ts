// Generates the original vehicle models as GLB files in assets/models/.
// They are authored in code for this project (CC0). Replace any file with your own GLB of the same name.
// Usage: npm run models
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { writeFileSync, mkdirSync } from 'node:fs';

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

// ---------- Cybercab look-alike: low two-seat teardrop, fastback, light bars, covered wheels ----------
function makeCab(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'cab';
  // lower body (champagne gold), beltline rising gently towards the tail
  const body = new THREE.Shape();
  body.moveTo(-1.78, 0.26);
  body.lineTo(1.62, 0.26);
  body.quadraticCurveTo(1.9, 0.28, 1.9, 0.46);
  body.quadraticCurveTo(1.86, 0.62, 1.45, 0.68);
  body.lineTo(1.2, 0.72);
  body.lineTo(-1.5, 0.84);
  body.quadraticCurveTo(-1.82, 0.85, -1.84, 0.72);
  body.lineTo(-1.84, 0.44);
  body.quadraticCurveTo(-1.84, 0.27, -1.78, 0.26);
  root.add(extrude(body, 1.86, 0.1, M.gold));

  // one-piece dark canopy: steep screen, roof peak forward, long fastback to a sharp tail
  const canopy = new THREE.Shape();
  canopy.moveTo(1.28, 0.68);
  canopy.quadraticCurveTo(0.75, 1.1, 0.15, 1.17);
  canopy.quadraticCurveTo(-0.5, 1.18, -1.1, 1.0);
  canopy.quadraticCurveTo(-1.5, 0.9, -1.72, 0.8);
  canopy.lineTo(1.28, 0.68);
  root.add(extrude(canopy, 1.6, 0.12, M.glass));

  // full-width light bars front and rear, thin teal sill line
  root.add(box(0.05, 0.035, 1.72, M.head, 1.9, 0.56));
  root.add(box(0.05, 0.05, 1.74, M.tail, -1.86, 0.74));
  root.add(box(3.3, 0.03, 1.9, M.teal, -0.05, 0.36));
  // aero wheel covers: wheels sit inside the body sides
  for (const x of [1.18, -1.22]) for (const sd of [-1, 1]) {
    const w = wheel(0.34, 0.24);
    w.position.set(x, 0.34, sd * 0.84);
    root.add(w);
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 32), M.silver);
    cover.rotation.x = Math.PI / 2;
    cover.position.set(x, 0.34, sd * 0.97);
    root.add(cover);
  }
  return root;
}

// ---------- Robovan look-alike: long art-deco capsule, skirted wheels, wraparound glass band ----------
function makeVan(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'van';
  const body = new THREE.Shape();
  body.moveTo(-2.8, 0.16);
  body.lineTo(2.8, 0.16);
  body.quadraticCurveTo(3.25, 0.2, 3.25, 0.85);
  body.quadraticCurveTo(3.2, 1.7, 2.4, 1.9);
  body.quadraticCurveTo(0, 2.02, -2.4, 1.9);
  body.quadraticCurveTo(-3.2, 1.7, -3.25, 0.85);
  body.quadraticCurveTo(-3.25, 0.2, -2.8, 0.16);
  root.add(extrude(body, 2.2, 0.14, M.gold));

  // glass band following the capsule, slightly proud of the sides
  const band = new THREE.Shape();
  band.moveTo(-2.85, 1.0);
  band.lineTo(2.9, 1.0);
  band.quadraticCurveTo(3.18, 1.05, 3.12, 1.32);
  band.quadraticCurveTo(3.0, 1.62, 2.6, 1.66);
  band.lineTo(-2.6, 1.66);
  band.quadraticCurveTo(-3.0, 1.62, -3.12, 1.32);
  band.quadraticCurveTo(-3.18, 1.05, -2.85, 1.0);
  root.add(extrude(band, 2.26, 0.06, M.glass));

  // skirt and light lines
  root.add(box(5.9, 0.16, 2.24, M.trim, 0, 0.26));
  root.add(box(0.04, 0.04, 2.0, M.head, 3.27, 0.86));
  root.add(box(0.04, 0.05, 2.0, M.tail, -3.27, 0.86));
  root.add(box(5.6, 0.025, 2.28, M.teal, 0, 0.92));
  for (const x of [2.1, -2.1]) for (const sd of [-1, 1]) {
    const w = wheel(0.3, 0.22);
    w.position.set(x, 0.3, sd * 0.96);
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
