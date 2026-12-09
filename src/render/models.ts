import { load } from '../core/storage';
import { MODELS_KEY } from '../config';
// Loads vehicle models from assets/models/<name>.glb and flattens them for instancing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface ModelPart { geometry: THREE.BufferGeometry; material: THREE.Material }
export interface FlatModel { name: string; parts: ModelPart[]; length: number; height: number; scene: THREE.Object3D }

const loader = new GLTFLoader();

/** Resolves a vehicle to its chosen variant file: ?cab=3 in the URL wins, then the gallery choice. */
export function variantFile(type: string): string {
  let n = Number(new URLSearchParams(location.search).get(type));
  if (!n) n = (load<Record<string, number>>(MODELS_KEY) ?? {})[type] ?? 1;
  return n > 1 && n <= 6 ? `variants/${type}-${n}` : type;
}

export async function loadModel(name: string, base = './assets/models/'): Promise<FlatModel> {
  const gltf = await loader.loadAsync(`${base}${name}.glb`);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const byMat = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    const key = mat.name || mat.uuid;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    // keep only attributes shared by all parts
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const ng = g.index ? g.toNonIndexed() : g;
    if (!byMat.has(key)) byMat.set(key, { mat, geos: [] });
    byMat.get(key)!.geos.push(ng);
  });
  const parts: ModelPart[] = [];
  for (const { mat, geos } of byMat.values()) {
    const merged = mergeGeometries(geos, false);
    if (merged) parts.push({ geometry: merged, material: mat });
  }
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  return { name, parts, length: Math.max(size.x, size.z), height: size.y, scene: root };
}
