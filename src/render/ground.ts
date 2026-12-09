// Street-level city ground: a procedural road grid decal under each owned city.
// Vehicles drive loops that follow this grid (see fleet.ts).
import * as THREE from 'three';
import { CITY_BY_ID } from '../game/world';
import { latLonToVec3 } from './geo';

/** World-space radius of a city decal and the spacing of its road grid. */
export const CITY_RADIUS = 0.03;
export const BLOCK = CITY_RADIUS / 7;

function cityTexture(size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const cells = 14; // 2 * CITY_RADIUS / BLOCK
  const cell = size / cells;
  x.fillStyle = '#0b1226';
  x.fillRect(0, 0, size, size);
  // blocks with lit windows / parks
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    const pad = cell * 0.14;
    const bx = i * cell + pad, by = j * cell + pad, bw = cell - pad * 2;
    const park = rnd() < 0.12;
    x.fillStyle = park ? '#16382f' : ['#1a2448', '#1d2a55', '#16203f', '#222f5c'][Math.floor(rnd() * 4)];
    x.beginPath();
    x.roundRect(bx, by, bw, bw, cell * 0.08);
    x.fill();
    if (!park) {
      // rooftops: small inner squares with warm windows
      const n = 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const w = bw * (0.22 + rnd() * 0.25);
        const px = bx + rnd() * (bw - w), py = by + rnd() * (bw - w);
        x.fillStyle = rnd() < 0.5 ? '#2a3a72' : '#31407a';
        x.fillRect(px, py, w, w);
        if (rnd() < 0.6) { x.fillStyle = 'rgba(255,205,120,0.55)'; x.fillRect(px + w * 0.3, py + w * 0.3, w * 0.12, w * 0.12); }
      }
    } else {
      x.fillStyle = 'rgba(63,216,201,0.12)';
      x.beginPath(); x.arc(bx + bw / 2, by + bw / 2, bw * 0.3, 0, Math.PI * 2); x.fill();
    }
  }
  // roads: soft teal glow lines with lane dashes
  x.lineCap = 'round';
  for (let i = 0; i <= cells; i++) {
    const p = i * cell;
    for (const [w, col] of [[cell * 0.2, 'rgba(10,16,34,1)'], [cell * 0.05, 'rgba(63,216,201,0.18)']] as const) {
      x.strokeStyle = col; x.lineWidth = w;
      x.beginPath(); x.moveTo(p, 0); x.lineTo(p, size); x.moveTo(0, p); x.lineTo(size, p); x.stroke();
    }
  }
  x.setLineDash([cell * 0.08, cell * 0.1]);
  x.strokeStyle = 'rgba(242,189,86,0.35)';
  x.lineWidth = cell * 0.015;
  for (let i = 0; i <= cells; i++) {
    const p = i * cell;
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, size); x.moveTo(0, p); x.lineTo(size, p); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Tangent frame shared by the ground decal and fleet loops so cars sit on roads. */
export function cityFrame(id: string) {
  const c = CITY_BY_ID[id];
  const n = latLonToVec3(c.lat, c.lon).normalize();
  const e1 = new THREE.Vector3(0, 1, 0).cross(n).normalize();
  const e2 = new THREE.Vector3().crossVectors(n, e1).normalize();
  return { n, e1, e2 };
}

export class CityGround {
  group = new THREE.Group();
  private mat: THREE.MeshStandardMaterial;
  private meshes = new Map<string, THREE.Mesh>();
  private geo = new THREE.CircleGeometry(CITY_RADIUS, 64);

  constructor(textureSize = 1024) {
    const tex = cityTexture(textureSize);
    const alpha = document.createElement('canvas');
    alpha.width = alpha.height = 256;
    const a = alpha.getContext('2d')!;
    const g = a.createRadialGradient(128, 128, 60, 128, 128, 128);
    g.addColorStop(0, '#fff');
    g.addColorStop(1, '#000');
    a.fillStyle = g;
    a.fillRect(0, 0, 256, 256);
    this.mat = new THREE.MeshStandardMaterial({
      map: tex, alphaMap: new THREE.CanvasTexture(alpha), transparent: true, roughness: 0.85, metalness: 0,
      emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, depthWrite: false, envMapIntensity: 0.2,
      polygonOffset: true, polygonOffsetFactor: -2,
    });
  }

  sync(ids: string[]) {
    for (const id of ids) {
      if (this.meshes.has(id)) continue;
      const { n, e1, e2 } = cityFrame(id);
      const m = new THREE.Mesh(this.geo, this.mat);
      m.matrixAutoUpdate = false;
      const basis = new THREE.Matrix4().makeBasis(e1, e2, n);
      basis.setPosition(n.clone().multiplyScalar(1.0001));
      m.matrix.copy(basis);
      m.receiveShadow = true;
      m.renderOrder = 1;
      this.meshes.set(id, m);
      this.group.add(m);
    }
    for (const [id, m] of this.meshes) if (!ids.includes(id)) { this.group.remove(m); this.meshes.delete(id); }
  }

  /** Fade in only when the camera is close enough to see streets. */
  setCameraDistance(d: number) {
    const k = 1 - THREE.MathUtils.smoothstep(d, 1.15, 1.6);
    this.mat.opacity = k;
    this.group.visible = k > 0.01;
  }
}
