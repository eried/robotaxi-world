// Procedural rival cars, built from boxes so they read at diorama size. 1 unit long, facing +X.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RivalId } from '../game/turf/types';

function part(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y + h / 2, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

const wheels = (r: number) => [-0.3, 0.3].flatMap((x) => [-0.21, 0.21].map((z) => part(0.2, r, 0.07, x, 0, z, 0x111111)));

const BUILD: Record<RivalId, () => THREE.BufferGeometry[]> = {
  // a boxy old sedan: chrome bumpers, a checker stripe, the roof sign
  checker: () => [
    ...wheels(0.13),
    part(1, 0.2, 0.46, 0, 0.06, 0, 0xf2c230),
    part(0.52, 0.17, 0.42, -0.05, 0.26, 0, 0xf2c230),
    part(0.48, 0.12, 0.43, -0.05, 0.28, 0, 0x26313b),
    part(1.01, 0.04, 0.47, 0, 0.15, 0, 0x111111),
    ...[-0.4, -0.2, 0, 0.2, 0.4].map((x) => part(0.1, 0.04, 0.475, x, 0.15, 0, 0xf6f1df)),
    part(0.05, 0.07, 0.48, 0.52, 0.08, 0, 0xc8ccd0),
    part(0.05, 0.07, 0.48, -0.52, 0.08, 0, 0xc8ccd0),
    part(0.2, 0.09, 0.12, -0.05, 0.43, 0, 0xfff4b0),
  ],
  // low and black with an app-glow strip on the roof
  yoober: () => [
    ...wheels(0.11),
    part(1, 0.17, 0.44, 0, 0.05, 0, 0x24262c),
    part(0.6, 0.13, 0.4, -0.04, 0.22, 0, 0x1a2430),
    part(0.3, 0.03, 0.06, -0.04, 0.35, 0, 0xeaf6ff),
    part(0.04, 0.05, 0.4, 0.5, 0.1, 0, 0xffffff),
  ],
  // pink hatchback with a big moustache on the grille
  lyfd: () => [
    ...wheels(0.12),
    part(0.92, 0.2, 0.44, 0, 0.05, 0, 0xff4fa3),
    part(0.56, 0.17, 0.42, -0.08, 0.25, 0, 0xff4fa3),
    part(0.5, 0.12, 0.43, -0.08, 0.27, 0, 0x2a2333),
    part(0.08, 0.07, 0.16, 0.5, 0.1, -0.1, 0x2b1a12),
    part(0.08, 0.07, 0.16, 0.5, 0.1, 0.1, 0x2b1a12),
    part(0.07, 0.05, 0.08, 0.5, 0.07, -0.21, 0x2b1a12),
    part(0.07, 0.05, 0.08, 0.5, 0.07, 0.21, 0x2b1a12),
  ],
};

export function rivalGeometry(id: RivalId): THREE.BufferGeometry {
  const parts = BUILD[id]();
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  g.computeVertexNormals();
  return g;
}
