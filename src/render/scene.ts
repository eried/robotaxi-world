// Owns the WebGL renderer, post-processing and every 3D layer.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import type { Quality } from '../core/quality';
import { buildEarthTextures } from './earth';
import { createGlobe, type Globe } from './globe';
import { Markers } from './markers';
import { Sparks } from './particles';
import { CityGround } from './ground';
import { Hinterland, landLookup } from './hinterland';
import { TiltShift } from './tiltshift';
import { GlobeCamera } from './camera';
import { variantFile, loadModel, type FlatModel } from './models';
import { BoardView, TILE } from './board';
import { CityCamera, type Insets } from './cityCamera';
import { CITIES, VEHICLES, type VehicleType } from '../game/world';

export interface SceneApi {
  camera: GlobeCamera;
  markers: Markers;
  sparks: Sparks;
  globe: Globe;
  renderer: THREE.WebGLRenderer;
  models: Record<VehicleType, FlatModel>;
  envMap: THREE.Texture | null;
  /** City index under a screen point, or -1. */
  pick(x: number, y: number, radiusPx?: number): number;
  /** Screen position of a city, or null when it is behind the globe. */
  project(i: number): { x: number; y: number } | null;
  frame(dt: number, time: number): void;
  resize(): void;
  setQuality(q: Quality): void;
  /** Shows a city board on the globe and switches to its diorama camera. */
  enterCity(view: BoardView, cityId: string): CityCamera;
  exitCity(): void;
  /** HUD insets in CSS px so the board fits the free part of the screen. */
  setCityInsets(i: Insets): void;
  readonly city: { view: BoardView; camera: CityCamera } | null;
  readonly canvas: HTMLCanvasElement;
}

const TILE_W = TILE;

export async function createScene(
  canvas: HTMLCanvasElement,
  q: Quality,
  progress: (p: number, label: string) => void,
): Promise<SceneApi> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
  renderer.setPixelRatio(q.pixelRatio);
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = q.shadowSize > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x04070f, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03050c);

  progress(0.15, 'Mapping the coastlines…');
  const tex = await buildEarthTextures('./assets/data/land-50m.json', q.textureSize, renderer.capabilities.getMaxAnisotropy());

  progress(0.45, 'Lighting the studio…');
  let envMap: THREE.Texture | null = null;
  try {
    const hdr = await new HDRLoader().loadAsync('./assets/hdri/studio_small_09_1k.hdr');
    const pmrem = new THREE.PMREMGenerator(renderer);
    envMap = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    pmrem.dispose();
    scene.environment = envMap;
    scene.environmentIntensity = 0.9;
  } catch (e) {
    console.warn('HDR environment unavailable', e);
  }

  progress(0.6, 'Building the fleet…');
  const models = Object.fromEntries(
    await Promise.all(VEHICLES.map(async (v) => [v, await loadModel(variantFile(v))] as const)),
  ) as Record<VehicleType, FlatModel>;

  progress(0.8, 'Spinning up the globe…');
  const globe = createGlobe(tex, q);
  scene.add(globe.group);
  const markers = new Markers();
  scene.add(markers.group);
  const isLand = landLookup(tex.mask.image as HTMLCanvasElement);
  const ground = new CityGround(q.tier === 'phone' ? 512 : 1024, q.tier === 'desktop' ? 3 : 2, isLand);
  scene.add(ground.group);
  // grey placeholder settlement on all unclaimed land, generated near the camera from a hash (nothing stored)
  const hinter = new Hinterland(isLand, q.tier === 'desktop' ? 7000 : q.tier === 'car' ? 4500 : 2500);
  scene.add(hinter.mesh);
  const sparks = new Sparks(q.tier === 'desktop' ? 1600 : 800, q.pixelRatio);
  scene.add(sparks.points);

  const cam = new GlobeCamera(canvas.clientWidth / Math.max(1, canvas.clientHeight));

  // ---------- post-processing ----------
  let composer: EffectComposer;
  let renderPass: RenderPass;
  let city: { view: BoardView; camera: CityCamera; id: string } | null = null;
  let insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  function frameCity() {
    if (!city) return;
    const v = city.view;
    city.camera.frame(v.center, v.normal, v.north, v.width * TILE_W, v.height * TILE_W, canvas.clientWidth, canvas.clientHeight, insets);
  }
  let bloom: UnrealBloomPass;
  let fxaa: FXAAPass | null = null;
  const lens = new TiltShift();
  function buildComposer(qq: Quality) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const rt = new THREE.WebGLRenderTarget(w * qq.pixelRatio, h * qq.pixelRatio, { type: THREE.HalfFloatType, samples: qq.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(qq.pixelRatio);
    renderPass = new RenderPass(scene, city ? city.camera.camera : cam.camera);
    composer.addPass(renderPass);
    bloom = new UnrealBloomPass(new THREE.Vector2(w * qq.bloomScale, h * qq.bloomScale), city ? 0.12 : 0.7, 0.45, 0.9);
    composer.addPass(bloom);
    composer.addPass(lens.h);
    composer.addPass(lens.v);
    lens.setSize(w * qq.pixelRatio, h * qq.pixelRatio);
    composer.addPass(new OutputPass());
    fxaa = qq.msaa === 0 ? new FXAAPass() : null;
    if (fxaa) composer.addPass(fxaa);
    composer.setSize(w, h);
  }
  buildComposer(q);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmp = new THREE.Vector3();
  const camDir = new THREE.Vector3();

  function project(i: number) {
    const p = markers.positions[i];
    camDir.copy(cam.camera.position).normalize();
    // hidden behind the globe?
    tmp.copy(cam.camera.position).sub(p);
    const toCam = tmp.normalize();
    if (toCam.dot(p) < 0.02) return null;
    tmp.copy(p).project(cam.camera);
    if (tmp.z > 1) return null;
    return { x: (tmp.x * 0.5 + 0.5) * canvas.clientWidth, y: (-tmp.y * 0.5 + 0.5) * canvas.clientHeight };
  }

  let quality = q;
  const api: SceneApi = {
    camera: cam, markers, sparks, globe, renderer, models, envMap, canvas,
    get city() { return city; },
    enterCity(view, cityId) {
      if (city) api.exitCity();
      city = { view, camera: new CityCamera(), id: cityId };
      scene.add(view.group);
      hinter.setOwned([cityId]);
      markers.group.visible = false;
      renderPass.camera = city.camera.camera;
      lens.setBand(0.3, 0.3);
      // late afternoon light from the south-west, whatever the globe's clock says
      const east = new THREE.Vector3(0, 1, 0).cross(view.normal).normalize();
      globe.setCloseUp(view.normal.clone().multiplyScalar(0.75).addScaledVector(view.north, -0.45).addScaledVector(east, -0.35));
      bloom.strength = 0.12;
      frameCity();
      return city.camera;
    },
    exitCity() {
      if (!city) return;
      city.view.dispose();
      city = null;
      hinter.setOwned([]);
      markers.group.visible = true;
      renderPass.camera = cam.camera;
      lens.setBand(0.045, 0.26);
      globe.setCloseUp(null);
      bloom.strength = 0.7;
    },
    setCityInsets(i) { insets = i; frameCity(); },
    pick(x, y, radiusPx = 44) {
      let best = -1, bestD = radiusPx * radiusPx;
      for (let i = 0; i < CITIES.length; i++) {
        const s = project(i);
        if (!s) continue;
        const d = (s.x - x) ** 2 + (s.y - y) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best >= 0) return best;
      // fall back to the nearest city to the globe hit point when zoomed in close
      ndc.set((x / canvas.clientWidth) * 2 - 1, -(y / canvas.clientHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, cam.camera);
      const hit = raycaster.intersectObject(globe.earth, false)[0];
      if (!hit) return -1;
      let ang = 0.03;
      markers.positions.forEach((p, i) => { const a = p.angleTo(hit.point); if (a < ang) { ang = a; best = i; } });
      return best;
    },
    project,
    frame(dt, time) {
      cam.update(dt);
      cam.applyViewOffset(canvas.clientWidth, canvas.clientHeight);
      const view = city ? city.camera.camera : cam.camera;
      globe.update(dt, view, time);
      // shadows only matter close up; follow the focus point
      const close = cam.dist < 1.5;
      renderer.shadowMap.autoUpdate = close && quality.shadowSize > 0;
      globe.sun.castShadow = close && quality.shadowSize > 0;
      if (close) {
        globe.sun.target.position.copy(cam.focus);
        globe.sun.target.updateMatrixWorld();
        globe.sun.position.copy(cam.focus).addScaledVector(globe.sunDir, 1.2);
        const sc = globe.sun.shadow.camera as THREE.OrthographicCamera;
        const half = 0.004 + (cam.dist - 1) * 0.6;
        if (Math.abs(sc.right - half) > 1e-3) { sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.updateProjectionMatrix(); }
      }
      markers.update(dt, time, cam.dist);
      ground.setCameraDistance(cam.dist);
      hinter.update(cam.focus, cam.dist);
      // sparks are sized for orbit; scale them down near the ground
      sparks.setScale(THREE.MathUtils.clamp((cam.dist - 1) * 2.5, 0.05, 1));
      sparks.update(dt);
      if (city) lens.update(view, city.view.center, 1.0, canvas.clientHeight * quality.pixelRatio);
      else lens.update(cam.camera, cam.focus, cam.dist, canvas.clientHeight * quality.pixelRatio);
      composer.render(dt);
    },
    resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      lens.setSize(w * quality.pixelRatio, h * quality.pixelRatio);
      bloom.resolution.set(w * quality.bloomScale, h * quality.bloomScale);
      cam.camera.aspect = w / Math.max(1, h);
      // narrow portrait screens need a wider field of view to fit the globe
      cam.camera.fov = w / h < 0.8 ? 52 : 36;
      cam.camera.updateProjectionMatrix();
      frameCity();
    },
    setQuality(nq) {
      quality = nq;
      renderer.setPixelRatio(nq.pixelRatio);
      composer.dispose();
      buildComposer(nq);
      api.resize();
    },
  };
  api.resize();
  progress(0.95, 'Ready');
  return api;
}
