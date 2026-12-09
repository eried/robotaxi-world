// Renders small vehicle portraits once, using the main renderer while the loading screen covers it.
import * as THREE from 'three';
import type { FlatModel } from './models';

export function renderThumbs(renderer: THREE.WebGLRenderer, models: Record<string, FlatModel>, env: THREE.Texture | null, size = 112): Record<string, string> {
  const out: Record<string, string> = {};
  const scene = new THREE.Scene();
  scene.environment = env;
  const key = new THREE.DirectionalLight(0xfff1dc, 2.5);
  key.position.set(3, 5, 4);
  const rim = new THREE.DirectionalLight(0x3fd8c9, 2.0);
  rim.position.set(-4, 2, -3);
  scene.add(key, rim, new THREE.AmbientLight(0x3a5a9a, 0.6));
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevRatio = renderer.getPixelRatio();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);
  const c2 = document.createElement('canvas');
  c2.width = c2.height = size;
  const ctx = c2.getContext('2d')!;
  for (const [name, m] of Object.entries(models)) {
    const obj = m.scene.clone();
    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    obj.position.sub(center);
    scene.add(obj);
    const d = r / Math.sin((cam.fov * Math.PI) / 360) * 0.95;
    cam.position.set(d * 0.72, d * 0.38, d * 0.6);
    cam.lookAt(0, 0, 0);
    renderer.render(scene, cam);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(renderer.domElement, 0, renderer.domElement.height - size, size, size, 0, 0, size, size);
    out[name] = c2.toDataURL('image/png');
    scene.remove(obj);
  }
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  renderer.setClearColor(prevClear, prevAlpha);
  return out;
}
