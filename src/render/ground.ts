// Street-level city ground: a procedural road grid decal under each owned city.
// Vehicles drive loops that follow this grid (see fleet.ts).
import * as THREE from 'three';
import { CITY_BY_ID } from '../game/world';
import { latLonToVec3, vec3ToLatLon } from './geo';

/** World-space radius of a city decal and the spacing of its road grid. */
export const CITY_RADIUS = 0.03;
export const BLOCK = CITY_RADIUS / 7;

const CELLS = 14; // 2 * CITY_RADIUS / BLOCK

/** Which blocks are parks; shared by the ground texture and the buildings so towers never stand in a park. */
const PARKS: boolean[][] = (() => {
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: CELLS }, () => Array.from({ length: CELLS }, () => rnd() < 0.12));
})();

function cityTexture(size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const cells = CELLS;
  const cell = size / cells;
  x.fillStyle = '#0b1226';
  x.fillRect(0, 0, size, size);
  // blocks with lit windows / parks
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    const pad = cell * 0.14;
    const bx = i * cell + pad, by = j * cell + pad, bw = cell - pad * 2;
    const park = PARKS[i][j];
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

/** Facade texture: rows of windows, some lit warm, some teal, most dark. */
function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000';
  x.fillRect(0, 0, 64, 256);
  let seed = 77;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let r = 0; r < 16; r++) for (let k = 0; k < 4; k++) {
    const v = rnd();
    x.fillStyle = v < 0.34 ? '#ffcf86' : v < 0.42 ? '#5fe8d8' : v < 0.6 ? '#2a3360' : '#0d1124';
    x.fillRect(4 + k * 15, 5 + r * 16, 10, 7);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** One city's skyline as a single instanced mesh in the city's tangent frame (z = up). */
function buildSkyline(id: string, perBlock: number, facade: THREE.Material, roof: THREE.Material, isLand?: (lat: number, lon: number) => boolean): THREE.InstancedMesh {
  const { n: up, e1, e2 } = cityFrame(id);
  const probe = new THREE.Vector3();
  let seed = 1;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
  // faces: +x, -x, +y, -y (facades), +z (roof), -z (hidden base)
  const mats = [facade, facade, facade, facade, roof, roof];
  const spots: THREE.Matrix4[] = [];
  const inner = BLOCK * 0.66; // block width inside the road and pavement
  const peak = 0.4 + rnd() * 0.8; // some cities are tall, some low-rise
  for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) {
    if (PARKS[i][j]) continue;
    const cx = -CITY_RADIUS + (i + 0.5) * BLOCK, cy = -CITY_RADIUS + (j + 0.5) * BLOCK;
    const d = Math.hypot(cx, cy) / CITY_RADIUS;
    if (d > 0.86) continue;
    if (isLand) {
      // no towers in the bay: skip blocks whose centre is over water
      probe.copy(up).addScaledVector(e1, cx).addScaledVector(e2, cy);
      const ll = vec3ToLatLon(probe);
      if (!isLand(ll.lat, ll.lon)) continue;
    }
    const n = 1 + Math.floor(rnd() * perBlock);
    const split = n > 1;
    for (let k = 0; k < n; k++) {
      const w = split ? inner * (0.38 + rnd() * 0.1) : inner * (0.6 + rnd() * 0.35);
      const dpt = split ? inner * (0.38 + rnd() * 0.1) : inner * (0.6 + rnd() * 0.35);
      const ox = split ? (k % 2 ? 1 : -1) * inner * 0.25 : 0;
      const oy = split ? (k < 2 ? 1 : -1) * inner * 0.25 : 0;
      // a downtown core of towers, mid-rise around it, low blocks at the edge (cars stay visible)
      const downtown = Math.pow(Math.max(0, 1 - d / 0.55), 2.2);
      const tower = rnd() < 0.18 + downtown * 0.5;
      const h = BLOCK * (0.1 + rnd() * 0.18 + (tower ? downtown * 1.9 * peak * (0.5 + rnd()) + 0.15 : 0));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(cx + ox, cy + oy, 0), new THREE.Quaternion(), new THREE.Vector3(w, dpt, h));
      spots.push(m);
    }
  }
  const mesh = new THREE.InstancedMesh(geo, mats, spots.length);
  const tint = new THREE.Color();
  const tints = [0xffffff, 0xc9d4ff, 0xd8ccff, 0xbfe9ff, 0xffe6c4];
  spots.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, tint.setHex(tints[Math.floor(rnd() * tints.length)])); });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export class CityGround {
  group = new THREE.Group();
  private mat: THREE.MeshStandardMaterial;
  private meshes = new Map<string, THREE.Mesh>();
  private geo = new THREE.CircleGeometry(CITY_RADIUS, 64);
  private skylines = new Map<string, THREE.Group>();
  private facade: THREE.MeshStandardMaterial;
  private roof: THREE.MeshStandardMaterial;
  private rise = 0;

  constructor(textureSize = 1024, private perBlock = 3, private isLand?: (lat: number, lon: number) => boolean) {
    const win = windowTexture();
    this.facade = new THREE.MeshStandardMaterial({ color: 0x1a2350, roughness: 0.45, metalness: 0.5, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.75, map: win, envMapIntensity: 0.6 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0x3a4680, roughness: 0.7, metalness: 0.2 });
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

  private cityMats: THREE.MeshStandardMaterial[] = [];

  /** Per-city decal material whose alpha also follows the coastline, so roads stop at the water. */
  private coastMaterial(id: string): THREE.MeshStandardMaterial {
    const S = 96;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d')!;
    const img = x.createImageData(S, S);
    const { n, e1, e2 } = cityFrame(id);
    const p = new THREE.Vector3();
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      // canvas row 0 is the top of the texture (v = 1); circle UVs map u,v to e1,e2 across the radius
      const lx = ((px + 0.5) / S) * 2 - 1, ly = 1 - ((py + 0.5) / S) * 2;
      const r = Math.hypot(lx, ly);
      const radial = 1 - THREE.MathUtils.smoothstep(r, 0.47, 1);
      p.copy(n).addScaledVector(e1, lx * CITY_RADIUS).addScaledVector(e2, ly * CITY_RADIUS);
      const ll = vec3ToLatLon(p);
      const v = Math.round(255 * radial * (this.isLand!(ll.lat, ll.lon) ? 1 : 0.06));
      const k = (py * S + px) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
      img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const mat = this.mat.clone();
    mat.alphaMap = new THREE.CanvasTexture(c);
    this.cityMats.push(mat);
    return mat;
  }

  sync(ids: string[]) {
    for (const id of ids) {
      if (this.meshes.has(id)) continue;
      const { n, e1, e2 } = cityFrame(id);
      const m = new THREE.Mesh(this.geo, this.isLand ? this.coastMaterial(id) : this.mat);
      m.matrixAutoUpdate = false;
      const basis = new THREE.Matrix4().makeBasis(e1, e2, n);
      basis.setPosition(n.clone().multiplyScalar(1.0001));
      m.matrix.copy(basis);
      m.receiveShadow = true;
      m.renderOrder = 1;
      this.meshes.set(id, m);
      this.group.add(m);
      // skyline: a frame group (city tangent space) whose child scales along z as the camera comes down
      const frame = new THREE.Group();
      frame.matrixAutoUpdate = false;
      frame.matrix.copy(basis);
      const sky = buildSkyline(id, this.perBlock, this.facade, this.roof, this.isLand);
      sky.scale.z = this.rise;
      frame.add(sky);
      this.skylines.set(id, frame);
      this.group.add(frame);
    }
    for (const [id, m] of this.meshes) if (!ids.includes(id)) {
      this.group.remove(m);
      this.meshes.delete(id);
      if (m.material !== this.mat) {
        const mm = m.material as THREE.MeshStandardMaterial;
        mm.alphaMap?.dispose();
        mm.dispose();
        this.cityMats = this.cityMats.filter((x) => x !== mm);
      }
      const f = this.skylines.get(id);
      if (f) { this.group.remove(f); this.skylines.delete(id); }
    }
  }

  /** Fade in only when the camera is close enough to see streets. */
  setCameraDistance(d: number) {
    const k = 1 - THREE.MathUtils.smoothstep(d, 1.15, 1.6);
    this.mat.opacity = k;
    for (const m of this.cityMats) m.opacity = k;
    this.group.visible = k > 0.01;
    // buildings grow out of the ground in the last part of the zoom
    const rise = 1 - THREE.MathUtils.smoothstep(d, 1.1, 1.4);
    if (Math.abs(rise - this.rise) > 1e-3) {
      this.rise = rise;
      for (const f of this.skylines.values()) {
        const sky = f.children[0];
        sky.scale.z = Math.max(1e-3, rise);
        sky.visible = rise > 0.01;
      }
    }
  }
}
