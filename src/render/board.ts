// City board: a flat-shaded miniature of the tile grid, plus instanced riders, cabs and rivals.
// Everything dynamic is drawn from match state in sync(); the view keeps no motion of its own.
// Built in tile units (1 tile = 1 unit) inside `group`, which sits on the globe scaled by TILE.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tile, neighbours, type Cell } from '../game/td/grid';
import type { CityMap } from '../game/td/recipe';
import type { MatchState, RivalId } from '../game/td/types';
import type { FlatModel } from './models';
import { latLonToVec3 } from './geo';
import { riderSpot } from '../city/pick';

export const TILE = 0.002;

const C = {
  road: 0x2a2e36, curb: 0xa9a294, padFill: 0x1d4a4a, water: 0x2d5d7c, park: 0x5f8f4e, lot: 0x8d8574, tree: 0x3f6b3a, trunk: 0x5a4632,
  ochre: 0xb98232, red: 0x9c3d2b, white: 0xc9c1b1, roof: 0x5b3a2e, station: 0x40464f, opera: 0xd8d4cb,
  pad: 0xffffff, silver: 0xdfe5ec, charger: 0x3fb6a8, ring: 0x3fb6a8, gold: 0xf2bd56,
};
export const RIVAL_COLORS: Record<RivalId, number> = { oldYellow: 0xffe14d, kerbside: 0x8b5cf6 };

const hash = (n: number) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y + h / 2, z);
  return paint(g, color);
}

function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function roof(x: number, y: number, z: number, w: number, color: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(w * 0.72, w * 0.45, 4, 1).toNonIndexed();
  g.rotateY(Math.PI / 4);
  g.translate(x, y + w * 0.225, z);
  return paint(g, color);
}

const MAX_RIDERS = 160, MAX_CABS = 16, MAX_RIVALS = 16, MAX_CHARGERS = 16;

export class BoardView {
  readonly group = new THREE.Group();
  private local = new THREE.Group(); // tile units, origin at the board's north-west corner
  private statics: THREE.Mesh;
  private riders: THREE.InstancedMesh;
  private rings: THREE.InstancedMesh;
  private chargers: THREE.InstancedMesh;
  private coverage: THREE.InstancedMesh;
  private batteries: THREE.InstancedMesh;
  private cabMeshes: THREE.InstancedMesh[] = [];
  private rivalMeshes: THREE.InstancedMesh[] = [];
  private lines: THREE.LineSegments;
  private cursor: THREE.LineLoop;
  private hero: THREE.LineLoop;
  private preview: THREE.Mesh;
  private heading = new Map<number, number>();
  private ownMats: THREE.Material[] = [];
  private curbSide = new Map<Cell, [number, number]>();
  private carScale: number;
  readonly normal = new THREE.Vector3();
  readonly north = new THREE.Vector3();
  readonly center = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane();

  constructor(private map: CityMap, cab: FlatModel, lat: number, lon: number) {
    // place in the city's tangent frame: local X east, Y up, Z south
    const n = latLonToVec3(lat, lon).normalize();
    const east = new THREE.Vector3(0, 1, 0).cross(n).normalize();
    const north = new THREE.Vector3().crossVectors(n, east).normalize();
    const south = north.clone().negate();
    this.normal.copy(n);
    this.north.copy(north);
    this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, n, south));
    this.group.position.copy(n).multiplyScalar(1.0003);
    this.group.scale.setScalar(TILE);
    this.center.copy(this.group.position);
    this.local.position.set(-map.w / 2, 0, -map.h / 2);
    this.group.add(this.local);
    this.group.updateMatrixWorld(true);

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0 });
    this.statics = new THREE.Mesh(this.buildStatics(), mat);
    this.statics.castShadow = this.statics.receiveShadow = true;
    this.local.add(this.statics);

    for (let c = 0; c < map.w * map.h; c++) {
      if (map.tiles[c] !== Tile.Road) continue;
      const side = neighbours(map, c).find((x) => map.tiles[x] !== Tile.Road && map.tiles[x] !== Tile.Water);
      if (side !== undefined) this.curbSide.set(c, [(side % map.w) - (c % map.w), Math.floor(side / map.w) - Math.floor(c / map.w)]);
    }

    const flat = new THREE.MeshBasicMaterial({ vertexColors: false, color: 0xffffff });
    this.riders = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.46, 0.2).translate(0, 0.23, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), MAX_RIDERS);
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.2, 0.3, 20).rotateX(-Math.PI / 2), flat.clone(), MAX_RIDERS);
    this.chargers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.5, 0.22).translate(0, 0.25, 0), new THREE.MeshStandardMaterial({ color: C.charger, roughness: 0.6 }), MAX_CHARGERS);
    const covMat = new THREE.MeshBasicMaterial({ color: C.ring, transparent: true, opacity: 0.1, depthWrite: false });
    this.coverage = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 4), covMat, MAX_CHARGERS);
    this.batteries = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.08).translate(0.5, 0, 0), flat.clone(), MAX_CABS);
    for (const im of [this.riders, this.rings, this.chargers, this.coverage, this.batteries]) { im.count = 0; im.frustumCulled = false; this.local.add(im); }
    this.riders.castShadow = this.chargers.castShadow = true;

    this.carScale = 0.78 / Math.max(0.01, cab.length);
    for (const part of cab.parts) {
      // bright body parts get a white copy so the instance colour sets the paint; dark glass stays dark
      let mat = part.material;
      const std = part.material as THREE.MeshStandardMaterial;
      if (std.color) {
        const hsl = { h: 0, s: 0, l: 0 };
        std.color.getHSL(hsl);
        if (hsl.l > 0.35) { const m2 = std.clone(); m2.color.set(0xffffff); m2.map = null; mat = m2; this.ownMats.push(m2); }
      }
      const a = new THREE.InstancedMesh(part.geometry, mat, MAX_CABS);
      const b = new THREE.InstancedMesh(part.geometry, mat, MAX_RIVALS);
      for (const im of [a, b]) { im.count = 0; im.frustumCulled = false; im.castShadow = true; this.local.add(im); }
      this.cabMeshes.push(a); this.rivalMeshes.push(b);
    }

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_RIVALS * 6), 3));
    lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_RIVALS * 6), 3));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 }));
    this.lines.frustumCulled = false;
    this.local.add(this.lines);

    const sq = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 0, -0.5), new THREE.Vector3(0.5, 0, 0.5), new THREE.Vector3(-0.5, 0, 0.5)]);
    this.cursor = new THREE.LineLoop(sq, new THREE.LineBasicMaterial({ color: C.gold }));
    this.cursor.visible = false;
    this.local.add(this.cursor);
    this.hero = new THREE.LineLoop(sq.clone().scale(0.9, 1, 0.9), new THREE.LineBasicMaterial({ color: 0xf2bd56 }));
    this.local.add(this.hero);
    this.preview = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 4), new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: 0.12, depthWrite: false }));
    this.preview.visible = false;
    this.local.add(this.preview);
  }

  get width() { return this.map.w; }
  get height() { return this.map.h; }

  private buildStatics(): THREE.BufferGeometry {
    const { map } = this;
    const geos: THREE.BufferGeometry[] = [];
    const pads = new Set(map.pads);
    const hot = new Map(map.hotspots.map((h) => [h.cell, h.id]));
    const marks = new Map(map.landmarks.map((l) => [l.cell, l.id]));
    for (let c = 0; c < map.w * map.h; c++) {
      const x = (c % map.w) + 0.5, z = Math.floor(c / map.w) + 0.5;
      const t = map.tiles[c];
      const r = hash(c);
      if (t === Tile.Road) { geos.push(box(1, 0.02, 1, x, 0, z, C.road)); continue; }
      if (t === Tile.Water) {
        geos.push(box(1, 0.01, 1, x, -0.06, z, C.water));
        if (marks.get(c) === 'opera') {
          // sloped white roof rising out of the fjord
          const g = new THREE.BoxGeometry(0.95, 0.08, 1.4).toNonIndexed();
          g.rotateX(-0.32); g.translate(x, 0.18, z + 0.1);
          geos.push(paint(g, C.opera), box(0.5, 0.4, 0.4, x, 0, z - 0.2, C.opera));
        }
        continue;
      }
      if (t === Tile.Park) {
        geos.push(box(1, 0.05, 1, x, 0, z, C.park));
        for (let i = 0; i < 3; i++) {
          const tx = x - 0.3 + hash(c * 7 + i) * 0.6, tz = z - 0.3 + hash(c * 13 + i) * 0.6;
          geos.push(box(0.06, 0.18, 0.06, tx, 0.05, tz, C.trunk));
          const cone = new THREE.ConeGeometry(0.16, 0.36, 5).toNonIndexed();
          cone.translate(tx, 0.41, tz);
          geos.push(paint(cone, C.tree));
        }
        continue;
      }
      // blocks and lots: a light sidewalk slab
      geos.push(box(1, 0.06, 1, x, 0, z, t === Tile.Lot ? C.lot : pads.has(c) ? C.padFill : C.curb));
      if (t === Tile.Lot || pads.has(c)) continue;
      const h = hot.get(c);
      if (h === 'station') { geos.push(box(0.9, 0.55, 0.9, x, 0.06, z, C.station), box(0.95, 0.08, 0.95, x, 0.61, z, C.white)); continue; }
      if (h === 'harbour') { geos.push(box(0.8, 0.45, 0.8, x, 0.06, z, C.red), roof(x, 0.51, z, 0.8, C.roof)); continue; }
      const floors = 1 + Math.floor(r * 3);
      const color = [C.ochre, C.red, C.white][Math.floor(hash(c + 99) * 3)];
      const hgt = 0.3 * floors;
      geos.push(box(0.78, hgt, 0.78, x, 0.06, z, color));
      if (hash(c + 7) < 0.55) geos.push(roof(x, 0.06 + hgt, z, 0.78, C.roof));
    }
    // pad outlines: four thin white bars per pad
    for (const p of pads) {
      const x = (p % map.w) + 0.5, z = Math.floor(p / map.w) + 0.5;
      geos.push(box(0.84, 0.03, 0.08, x, 0.06, z - 0.38, C.pad), box(0.84, 0.03, 0.08, x, 0.06, z + 0.38, C.pad),
        box(0.08, 0.03, 0.84, x - 0.38, 0.06, z, C.pad), box(0.08, 0.03, 0.84, x + 0.38, 0.06, z, C.pad));
    }
    const merged = mergeGeometries(geos, false)!;
    for (const g of geos) g.dispose();
    merged.computeVertexNormals();
    return merged;
  }

  private cellCenter(c: Cell): [number, number] { return [(c % this.map.w) + 0.5, Math.floor(c / this.map.w) + 0.5]; }

  private placeCar(meshes: THREE.InstancedMesh[], i: number, id: number, x0: number, y0: number, x1: number, y1: number, alpha: number) {
    const x = x0 + (x1 - x0) * alpha + 0.5, z = y0 + (y1 - y0) * alpha + 0.5;
    const dx = x1 - x0, dz = y1 - y0;
    let yaw = this.heading.get(id) ?? 0;
    if (Math.abs(dx) + Math.abs(dz) > 1e-4) { yaw = Math.atan2(-dz, dx); this.heading.set(id, yaw); }
    // drive on the right: nudge off the lane centre
    const ox = Math.sin(yaw) * 0.16, oz = Math.cos(yaw) * 0.16;
    this.q.setFromAxisAngle(this.v.set(0, 1, 0), yaw);
    this.s.setScalar(this.carScale);
    this.m.compose(this.v.set(x + ox, 0.02, z + oz), this.q, this.s);
    for (const im of meshes) im.setMatrixAt(i, this.m);
  }

  sync(prev: MatchState, next: MatchState, alpha: number, time: number) {
    const prevCab = new Map(prev.cabs.map((c) => [c.id, c]));
    // cabs
    let i = 0;
    for (const c of next.cabs) {
      if (i >= MAX_CABS) break;
      const p = prevCab.get(c.id) ?? c;
      this.placeCar(this.cabMeshes, i, c.id, p.x, p.y, c.x, c.y, alpha);
      this.col.set(c.gold ? C.gold : c.mode === 'stalled' ? 0x555555 : C.silver);
      if (c.gold) this.hero.position.set(p.x + (c.x - p.x) * alpha + 0.5, 0.05, p.y + (c.y - p.y) * alpha + 0.5);
      for (const im of this.cabMeshes) im.setColorAt(i, this.col);
      // battery bar over each cab (gold cab has none)
      const bx = p.x + (c.x - p.x) * alpha + 0.2, bz = p.y + (c.y - p.y) * alpha + 0.5;
      const frac = c.gold ? 0 : c.battery / 100;
      const blink = c.battery < 20 && Math.sin(time * 12) > 0;
      this.m.compose(this.v.set(bx, 0.62, bz), this.q.identity(), this.s.set(Math.max(0.02, frac * 0.6), 1, 1));
      this.batteries.setMatrixAt(i, this.m);
      this.batteries.setColorAt(i, this.col.set(c.gold ? 0x000000 : frac > 0.5 ? 0x55c37a : frac > 0.2 ? 0xe0b33a : blink ? 0xff3b30 : 0x7a1f1a));
      i++;
    }
    for (const im of this.cabMeshes) { im.count = i; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    this.batteries.count = i;
    this.batteries.instanceMatrix.needsUpdate = true;
    if (this.batteries.instanceColor) this.batteries.instanceColor.needsUpdate = true;

    // rivals and their target lines
    const prevRival = new Map(prev.rivals.map((r) => [r.id, r]));
    const lp = this.lines.geometry.attributes.position as THREE.BufferAttribute;
    const lc = this.lines.geometry.attributes.color as THREE.BufferAttribute;
    let j = 0, l = 0;
    for (const r of next.rivals) {
      if (j >= MAX_RIVALS) break;
      const p = prevRival.get(r.id) ?? r;
      this.placeCar(this.rivalMeshes, j, r.id, p.x, p.y, r.x, r.y, alpha);
      this.col.set(RIVAL_COLORS[r.company]);
      for (const im of this.rivalMeshes) im.setColorAt(j, this.col);
      if (r.mode === 'toRider') {
        const [tx, tz] = this.cellCenter(r.target);
        const ax = p.x + (r.x - p.x) * alpha + 0.5, az = p.y + (r.y - p.y) * alpha + 0.5;
        lp.setXYZ(l * 2, ax, 0.08, az); lp.setXYZ(l * 2 + 1, tx, 0.08, tz);
        lc.setXYZ(l * 2, this.col.r, this.col.g, this.col.b); lc.setXYZ(l * 2 + 1, this.col.r, this.col.g, this.col.b);
        l++;
      }
      j++;
    }
    for (const im of this.rivalMeshes) { im.count = j; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    lp.needsUpdate = lc.needsUpdate = true;
    this.lines.geometry.setDrawRange(0, l * 2);

    // waiting riders on the curb, nudged toward the sidewalk, spread when several share a curb
    let k = 0;
    const perCurb = new Map<Cell, number>();
    for (const r of next.riders) {
      if (r.state !== 'waiting' || k >= MAX_RIDERS) continue;
      const n = perCurb.get(r.curb) ?? 0;
      perCurb.set(r.curb, n + 1);
      const [cx, cz] = this.cellCenter(r.curb);
      const [sx, sz] = this.curbSide.get(r.curb) ?? [0, 0];
      const spread = (n % 4 - 1.5) * 0.18;
      const x = cx + sx * 0.4 + (sz !== 0 ? spread : 0), z = cz + sz * 0.4 + (sx !== 0 ? spread : 0);
      const big = r.kind === 'group' ? 1.6 : 1;
      this.m.compose(this.v.set(x, 0.04, z), this.q.identity(), this.s.set(big, r.priority ? 1.25 : 1, big));
      this.riders.setMatrixAt(k, this.m);
      this.riders.setColorAt(k, this.col.set(r.priority ? C.gold : r.kind === 'group' ? 0xe08a3a : 0xf4f1ea));
      const f = r.patience / r.maxPatience;
      const pulse = f < 0.35 ? 1 + 0.12 * Math.sin(time * 10) : 1;
      this.m.compose(this.v.set(x, 0.07, z), this.q.identity(), this.s.set(big * pulse, 1, big * pulse));
      this.rings.setMatrixAt(k, this.m);
      this.rings.setColorAt(k, this.col.setRGB(1 - f * 0.75, 0.25 + f * 0.5, 0.25 + f * 0.4));
      k++;
    }
    this.riders.count = this.rings.count = k;
    for (const im of [this.riders, this.rings]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }

    // chargers (rise while building) and their coverage diamonds
    let q = 0;
    const ring = 2 * 3 + 1; // Manhattan radius 3 as a diamond: diagonal of 7 tiles
    for (const ch of next.chargers) {
      if (q >= MAX_CHARGERS) break;
      const [x, z] = this.cellCenter(this.map.pads[ch.pad]);
      const grow = ch.buildLeft > 0 ? Math.max(0.1, 1 - ch.buildLeft / 3) : 1;
      this.m.compose(this.v.set(x, 0.06, z), this.q.identity(), this.s.set(1, grow, 1));
      this.chargers.setMatrixAt(q, this.m);
      const d = ch.buildLeft > 0 ? 0 : ring / Math.SQRT2;
      this.m.compose(this.v.set(x, 0.035, z), this.q.identity(), this.s.set(d, 1, d));
      this.coverage.setMatrixAt(q, this.m);
      q++;
    }
    this.chargers.count = this.coverage.count = q;
    this.chargers.instanceMatrix.needsUpdate = this.coverage.instanceMatrix.needsUpdate = true;
  }

  /** Keyboard/gamepad cursor; -1 hides it. */
  setCursor(c: Cell) {
    this.cursor.visible = c >= 0;
    if (c >= 0) { const [x, z] = this.cellCenter(c); this.cursor.position.set(x, 0.1, z); }
  }

  /** Coverage preview for a pad being built; -1 hides it. */
  setPreview(pad: number, ring: number) {
    this.preview.visible = pad >= 0;
    if (pad < 0) return;
    const [x, z] = this.cellCenter(this.map.pads[pad]);
    const d = (2 * ring + 1) / Math.SQRT2;
    this.preview.position.set(x, 0.04, z);
    this.preview.scale.set(d, 1, d);
  }

  /** Board point under a screen position, in tile coordinates (x right/east, y down/south), or null. */
  pointAt(ndcX: number, ndcY: number, camera: THREE.Camera): { x: number; y: number } | null {
    this.ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    this.plane.setFromNormalAndCoplanarPoint(this.normal, this.center);
    const hit = this.ray.ray.intersectPlane(this.plane, this.v);
    if (!hit) return null;
    const p = this.local.worldToLocal(hit.clone());
    if (p.x < 0 || p.z < 0 || p.x >= this.map.w || p.z >= this.map.h) return null;
    return { x: p.x, y: p.z };
  }

  cellAt(ndcX: number, ndcY: number, camera: THREE.Camera): Cell {
    const p = this.pointAt(ndcX, ndcY, camera);
    return p ? Math.floor(p.y) * this.map.w + Math.floor(p.x) : -1;
  }

  /** Screen position (CSS px) of a board point in tile coordinates. */
  screenOf(x: number, y: number, camera: THREE.Camera, viewW: number, viewH: number, lift = 0): { x: number; y: number } {
    const p = this.local.localToWorld(this.v.set(x, lift, y)).project(camera);
    return { x: (p.x * 0.5 + 0.5) * viewW, y: (-p.y * 0.5 + 0.5) * viewH };
  }

  /** Where a waiting rider is drawn, in tile coordinates. */
  riderPoint(s: MatchState, id: number): { x: number; y: number } | null {
    const r = s.riders.find((x) => x.id === id && x.state === 'waiting');
    return r ? riderSpot(this.map, r.curb) : null;
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.ownMats) m.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !this.cabMeshes.includes(m as THREE.InstancedMesh) && !this.rivalMeshes.includes(m as THREE.InstancedMesh)) m.geometry.dispose();
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
    });
  }
}
