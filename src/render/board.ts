// City board: a flat-shaded miniature of the tile grid, plus zones, riders, pins, routes and cars.
// The view keeps no game logic: CityMode hands it a Display every frame.
// Built in tile units (1 tile = 1 unit) inside `group`, which sits on the globe scaled by TILE.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tile, neighbours, type Cell } from '../game/turf/grid';
import type { CityMap } from '../game/turf/recipe';
import type { CarKind, Company, RivalId } from '../game/turf/types';
import { BRAND } from '../game/turf/brand';
import type { FlatModel } from './models';
import { latLonToVec3 } from './geo';
import { rivalGeometry } from './rivalModels';

export const TILE = 0.002;

const C = {
  road: 0x2a2e36, curb: 0xa9a294, padFill: 0x1d4a4a, water: 0x2d5d7c, park: 0x5f8f4e, lot: 0x8d8574, tree: 0x3f6b3a, trunk: 0x5a4632,
  ochre: 0xb98232, red: 0x9c3d2b, white: 0xc9c1b1, roof: 0x5b3a2e, station: 0x40464f, opera: 0xd8d4cb,
  pad: 0xffffff, silver: 0xdfe5ec, charger: 0x3fb6a8, off: 0x59606b, gold: 0xf2bd56,
};

export interface DisplayCar { id: number; kind: CarKind; x: number; y: number; selected: boolean; battery: number; max: number }
export interface DisplayRival { id: number; company: RivalId; x: number; y: number }
export interface DisplayRider { id: number; x: number; y: number; group: boolean; hue: number; patience: number; maxPatience: number; aboard: boolean; dest: Cell; targetedBy: RivalId | null }
export interface DisplayRoute { cells: Cell[]; color: number; dashed: boolean; width: number }
export interface Display {
  cars: DisplayCar[];
  rivals: DisplayRival[];
  riders: DisplayRider[];
  routes: DisplayRoute[];
  owners: (Company | null)[];
  chargersOn: boolean[];
  cursor: Cell;
}

const hash = (n: number) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y + h / 2, z);
  return paint(g, color);
}

function roof(x: number, y: number, z: number, w: number, color: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(w * 0.72, w * 0.45, 4, 1).toNonIndexed();
  g.rotateY(Math.PI / 4);
  g.translate(x, y + w * 0.225, z);
  return paint(g, color);
}

const UP = new THREE.Vector3(0, 1, 0);
const MAX_RIDERS = 64, MAX_CARS = 8, MAX_RIVALS = 8, MAX_SEGS = 1200;

export class BoardView {
  readonly group = new THREE.Group();
  private local = new THREE.Group(); // tile units, origin at the board's north-west corner
  private statics: THREE.Mesh;
  private zoneTint: THREE.InstancedMesh;
  private chargers: THREE.InstancedMesh;
  private riders: THREE.InstancedMesh;
  private rings: THREE.InstancedMesh;
  private pins: THREE.InstancedMesh;
  private pinPoles: THREE.InstancedMesh;
  private targets: THREE.InstancedMesh;
  private segs: THREE.InstancedMesh;
  private batteries: THREE.InstancedMesh;
  private carMeshes: Record<CarKind, THREE.InstancedMesh[]> = { cab: [], van: [] };
  private carScale: Record<CarKind, number> = { cab: 1, van: 1 };
  private rivalMeshes = {} as Record<RivalId, THREE.InstancedMesh>;
  private cursor: THREE.LineLoop;
  private select: THREE.LineLoop;
  private heading = new Map<number, number>();
  private last = new Map<number, [number, number]>();
  private ownMats: THREE.Material[] = [];
  private curbSide = new Map<Cell, [number, number]>();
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

  constructor(private map: CityMap, models: Record<CarKind, FlatModel>, lat: number, lon: number) {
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

    const flat = () => new THREE.MeshBasicMaterial({ color: 0xffffff });
    const tintMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false });
    this.zoneTint = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), tintMat, map.zones.length);
    this.chargers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.55, 0.24).translate(0, 0.275, 0), new THREE.MeshStandardMaterial({ roughness: 0.6 }), map.zones.length);
    this.riders = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.62, 0.28).translate(0, 0.31, 0), new THREE.MeshStandardMaterial({ roughness: 0.7, emissive: 0x222222 }), MAX_RIDERS);
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.26, 0.4, 24).rotateX(-Math.PI / 2), flat(), MAX_RIDERS);
    this.pins = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.24).translate(0, 0.95, 0), new THREE.MeshStandardMaterial({ roughness: 0.5 }), MAX_RIDERS);
    this.pinPoles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.8, 0.06).translate(0, 0.4, 0), flat(), MAX_RIDERS);
    this.targets = new THREE.InstancedMesh(new THREE.RingGeometry(0.44, 0.56, 4).rotateX(-Math.PI / 2).rotateY(Math.PI / 4), flat(), MAX_RIVALS);
    this.segs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.04, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_SEGS);
    this.batteries = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.08).translate(0.5, 0, 0), flat(), MAX_CARS);
    for (const im of [this.zoneTint, this.chargers, this.riders, this.rings, this.pins, this.pinPoles, this.targets, this.segs, this.batteries]) {
      im.count = 0; im.frustumCulled = false; this.local.add(im);
    }
    this.riders.castShadow = this.chargers.castShadow = this.pins.castShadow = true;

    // zone borders: rectangle outlines a little above the street
    const pts: THREE.Vector3[] = [];
    for (const z of map.zones) {
      const [x0, y0, x1, y1] = z.rect;
      const a = [x0 + 0.04, y0 + 0.04], b = [x1 + 0.96, y1 + 0.96];
      const corners = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
      for (let i = 0; i < 4; i++) {
        const p = corners[i], q = corners[(i + 1) % 4];
        pts.push(new THREE.Vector3(p[0], 0.09, p[1]), new THREE.Vector3(q[0], 0.09, q[1]));
      }
    }
    const borders = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28 }));
    this.local.add(borders);

    // your cars: the real models with a white body so the instance colour paints them
    for (const kind of ['cab', 'van'] as CarKind[]) {
      const model = models[kind];
      this.carScale[kind] = (kind === 'van' ? 0.92 : 0.8) / Math.max(0.01, model.length);
      for (const part of model.parts) {
        let pm = part.material;
        const std = part.material as THREE.MeshStandardMaterial;
        if (std.color) {
          const hsl = { h: 0, s: 0, l: 0 };
          std.color.getHSL(hsl);
          if (hsl.l > 0.35) { const m2 = std.clone(); m2.color.set(0xffffff); m2.map = null; pm = m2; this.ownMats.push(m2); }
        }
        const im = new THREE.InstancedMesh(part.geometry, pm, MAX_CARS);
        im.count = 0; im.frustumCulled = false; im.castShadow = true;
        this.local.add(im);
        this.carMeshes[kind].push(im);
      }
    }
    const rivalMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.1 });
    for (const id of ['checker', 'lyfd', 'yoober'] as RivalId[]) {
      const im = new THREE.InstancedMesh(rivalGeometry(id), rivalMat, MAX_RIVALS);
      im.count = 0; im.frustumCulled = false; im.castShadow = true;
      this.local.add(im);
      this.rivalMeshes[id] = im;
    }

    const sq = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 0, -0.5), new THREE.Vector3(0.5, 0, 0.5), new THREE.Vector3(-0.5, 0, 0.5)]);
    this.cursor = new THREE.LineLoop(sq, new THREE.LineBasicMaterial({ color: 0xffffff }));
    this.cursor.visible = false;
    this.local.add(this.cursor);
    this.select = new THREE.LineLoop(sq.clone().scale(0.96, 1, 0.96), new THREE.LineBasicMaterial({ color: C.gold }));
    this.select.visible = false;
    this.local.add(this.select);
  }

  /** Forget car headings: ids start again at 1 after a restart. */
  resetMotion() { this.heading.clear(); this.last.clear(); }

  get width() { return this.map.w; }
  get height() { return this.map.h; }

  private buildStatics(): THREE.BufferGeometry {
    const { map } = this;
    const geos: THREE.BufferGeometry[] = [];
    const pads = new Set(map.zones.map((z) => z.pad));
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
      geos.push(box(1, 0.06, 1, x, 0, z, t === Tile.Lot ? C.lot : pads.has(c) ? C.padFill : C.curb));
      if (t === Tile.Lot || pads.has(c)) continue;
      const h = marks.get(c);
      if (h === 'station') { geos.push(box(0.9, 0.55, 0.9, x, 0.06, z, C.station), box(0.95, 0.08, 0.95, x, 0.61, z, C.white)); continue; }
      if (h === 'harbour') { geos.push(box(0.8, 0.45, 0.8, x, 0.06, z, C.red), roof(x, 0.51, z, 0.8, C.roof)); continue; }
      const floors = 1 + Math.floor(r * 3);
      const color = [C.ochre, C.red, C.white][Math.floor(hash(c + 99) * 3)];
      const hgt = 0.3 * floors;
      geos.push(box(0.78, hgt, 0.78, x, 0.06, z, color));
      if (hash(c + 7) < 0.55) geos.push(roof(x, 0.06 + hgt, z, 0.78, C.roof));
    }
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

  private cx(c: Cell) { return (c % this.map.w) + 0.5; }
  private cz(c: Cell) { return Math.floor(c / this.map.w) + 0.5; }

  /** Where a waiting rider stands: on the curb, nudged toward the sidewalk. */
  riderSpot(c: Cell): { x: number; y: number } {
    const [sx, sz] = this.curbSide.get(c) ?? [0, 0];
    return { x: this.cx(c) + sx * 0.36, y: this.cz(c) + sz * 0.36 };
  }

  private placeCar(meshes: THREE.InstancedMesh[], i: number, id: number, x: number, y: number, scale: number) {
    const prev = this.last.get(id);
    let yaw = this.heading.get(id) ?? 0;
    if (prev && Math.abs(x - prev[0]) + Math.abs(y - prev[1]) > 1e-3) { yaw = Math.atan2(-(y - prev[1]), x - prev[0]); this.heading.set(id, yaw); }
    this.last.set(id, [x, y]);
    // drive on the right: nudge off the lane centre
    const ox = Math.sin(yaw) * 0.15, oz = Math.cos(yaw) * 0.15;
    this.q.setFromAxisAngle(UP, yaw);
    this.s.setScalar(scale);
    this.m.compose(this.v.set(x + 0.5 + ox, 0.02, y + 0.5 + oz), this.q, this.s);
    for (const im of meshes) im.setMatrixAt(i, this.m);
  }

  private done(ims: THREE.InstancedMesh[], n: number) {
    for (const im of ims) { im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  }

  render(d: Display, time: number) {
    // zones: owner tint
    let zi = 0;
    this.map.zones.forEach((z, i) => {
      const o = d.owners[i];
      if (!o) return;
      const [x0, y0, x1, y1] = z.rect;
      this.m.compose(this.v.set((x0 + x1 + 1) / 2, 0.03, (y0 + y1 + 1) / 2), this.q.identity(), this.s.set(x1 - x0 + 1, 1, y1 - y0 + 1));
      this.zoneTint.setMatrixAt(zi, this.m);
      this.zoneTint.setColorAt(zi, this.col.set(BRAND[o].color));
      zi++;
    });
    this.done([this.zoneTint], zi);

    // chargers: lit where you can fill up
    this.map.zones.forEach((z, i) => {
      this.m.compose(this.v.set(this.cx(z.pad), 0.06, this.cz(z.pad)), this.q.identity(), this.s.set(1, d.chargersOn[i] ? 1 : 0.6, 1));
      this.chargers.setMatrixAt(i, this.m);
      this.chargers.setColorAt(i, this.col.set(d.chargersOn[i] ? C.charger : C.off));
    });
    this.done([this.chargers], this.map.zones.length);

    // your cars and their battery bars
    const counts: Record<CarKind, number> = { cab: 0, van: 0 };
    let b = 0;
    this.select.visible = false;
    for (const c of d.cars) {
      const i = counts[c.kind]++;
      this.placeCar(this.carMeshes[c.kind], i, c.id, c.x, c.y, this.carScale[c.kind]);
      this.col.set(c.kind === 'van' ? 0xeef2f6 : C.silver);
      for (const im of this.carMeshes[c.kind]) im.setColorAt(i, this.col);
      if (c.selected) { this.select.visible = true; this.select.position.set(c.x + 0.5, 0.06, c.y + 0.5); this.select.scale.setScalar(1 + 0.06 * Math.sin(time * 6)); }
      const frac = c.battery / c.max;
      this.m.compose(this.v.set(c.x + 0.2, 0.72, c.y + 0.5), this.q.identity(), this.s.set(Math.max(0.02, frac * 0.6), 1, 1));
      this.batteries.setMatrixAt(b, this.m);
      this.batteries.setColorAt(b, this.col.set(frac > 0.5 ? 0x55c37a : frac > 0.25 ? 0xe0b33a : 0xff3b30));
      b++;
    }
    this.done(this.carMeshes.cab, counts.cab);
    this.done(this.carMeshes.van, counts.van);
    this.done([this.batteries], b);

    // rival cars
    const rc: Record<RivalId, number> = { checker: 0, lyfd: 0, yoober: 0 };
    for (const r of d.rivals) this.placeCar([this.rivalMeshes[r.company]], rc[r.company]++, r.id, r.x, r.y, 0.74);
    for (const id of Object.keys(rc) as RivalId[]) this.done([this.rivalMeshes[id]], rc[id]);

    // riders, patience rings, drop-off pins, rival target marks
    let k = 0, p = 0, t = 0;
    for (const r of d.riders) {
      if (!r.aboard && k < MAX_RIDERS) {
        const big = r.group ? 1.5 : 1;
        this.m.compose(this.v.set(r.x, 0.04, r.y), this.q.identity(), this.s.set(big, 1, big));
        this.riders.setMatrixAt(k, this.m);
        this.riders.setColorAt(k, this.col.set(r.hue));
        const f = r.patience / r.maxPatience;
        const pulse = f <= 0.34 ? 1 + 0.15 * Math.sin(time * 10) : 1;
        this.m.compose(this.v.set(r.x, 0.07, r.y), this.q.identity(), this.s.set(big * pulse, 1, big * pulse));
        this.rings.setMatrixAt(k, this.m);
        this.rings.setColorAt(k, this.col.set(f > 0.67 ? 0x55c37a : f > 0.34 ? 0xe0b33a : 0xff3b30));
        k++;
        if (r.targetedBy && t < MAX_RIVALS) {
          this.m.compose(this.v.set(r.x, 0.08, r.y), this.q.setFromAxisAngle(UP, time * 1.5), this.s.set(big, 1, big));
          this.targets.setMatrixAt(t, this.m);
          this.targets.setColorAt(t, this.col.set(BRAND[r.targetedBy].color));
          t++;
        }
      }
      if (p < MAX_RIDERS) {
        const bob = r.aboard ? 0.08 * Math.sin(time * 4 + r.id) : 0;
        this.m.compose(this.v.set(this.cx(r.dest), 0.02 + bob, this.cz(r.dest)), this.q.setFromAxisAngle(UP, time + r.id), this.s.set(1, 1, 1));
        this.pins.setMatrixAt(p, this.m);
        this.pins.setColorAt(p, this.col.set(r.hue));
        this.m.compose(this.v.set(this.cx(r.dest), 0.02, this.cz(r.dest)), this.q.identity(), this.s.set(1, 1, 1));
        this.pinPoles.setMatrixAt(p, this.m);
        this.pinPoles.setColorAt(p, this.col.set(r.hue));
        p++;
      }
    }
    this.done([this.riders, this.rings], k);
    this.done([this.pins, this.pinPoles], p);
    this.done([this.targets], t);

    // routes: solid ribbons for yours, dashes for rival intents
    let sgi = 0;
    for (const rt of d.routes) {
      for (let i = 1; i < rt.cells.length && sgi < MAX_SEGS; i++) {
        const a = rt.cells[i - 1], c = rt.cells[i];
        const ax = this.cx(a), az = this.cz(a), bx = this.cx(c), bz = this.cz(c);
        const horiz = Math.abs(bx - ax) > 0;
        const len = rt.dashed ? 0.45 : 1 + rt.width;
        const lift = rt.dashed ? 0.05 : 0.055;
        this.m.compose(this.v.set((ax + bx) / 2, lift, (az + bz) / 2), this.q.identity(), this.s.set(horiz ? len : rt.width, 1, horiz ? rt.width : len));
        this.segs.setMatrixAt(sgi, this.m);
        this.segs.setColorAt(sgi, this.col.set(rt.color));
        sgi++;
      }
    }
    this.done([this.segs], sgi);

    this.cursor.visible = d.cursor >= 0;
    if (d.cursor >= 0) this.cursor.position.set(this.cx(d.cursor), 0.1, this.cz(d.cursor));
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

  /** Screen position (CSS px) of a board point in tile coordinates. */
  screenOf(x: number, y: number, camera: THREE.Camera, viewW: number, viewH: number, lift = 0): { x: number; y: number } {
    const p = this.local.localToWorld(this.v.set(x, lift, y)).project(camera);
    return { x: (p.x * 0.5 + 0.5) * viewW, y: (-p.y * 0.5 + 0.5) * viewH };
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.ownMats) m.dispose();
    const shared = new Set([...this.carMeshes.cab, ...this.carMeshes.van]);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !shared.has(m as THREE.InstancedMesh)) m.geometry.dispose();
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
    });
  }
}
