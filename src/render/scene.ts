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
import { FleetView } from './fleet';
import { Sparks } from './particles';
import { CityGround, cityFrame } from './ground';
import { Hinterland, landLookup } from './hinterland';
import { TiltShift } from './tiltshift';
import { FleetSwarm } from './swarm';
import { GlobeCamera } from './camera';
import { variantFile, loadModel, type FlatModel } from './models';
import { CITIES, VEHICLES, type VehicleType } from '../game/world';
import type { Fleet } from '../game/rules';

export interface SceneApi {
  camera: GlobeCamera;
  markers: Markers;
  sparks: Sparks;
  fleet: FleetView;
  globe: Globe;
  renderer: THREE.WebGLRenderer;
  models: Record<VehicleType, FlatModel>;
  envMap: THREE.Texture | null;
  /** City index under a screen point, or -1. */
  pick(x: number, y: number, radiusPx?: number): number;
  /** Screen position of a city, or null when it is behind the globe. */
  project(i: number): { x: number; y: number } | null;
  syncWorld(cities: Record<string, Fleet>): void;
  frame(dt: number, time: number): void;
  resize(): void;
  setQuality(q: Quality): void;
}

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
  const fleet = new FleetView(models, q.maxVehiclesPerCity, isLand);
  scene.add(fleet.group);
  const swarm = new FleetSwarm();
  // street-level vehicles are only built for cities near the camera focus
  let allCities: Record<string, Fleet> = {};
  let nearKey = '';
  scene.add(swarm.points);
  const sparks = new Sparks(q.tier === 'desktop' ? 1600 : 800, q.pixelRatio);
  scene.add(sparks.points);

  const cam = new GlobeCamera(canvas.clientWidth / Math.max(1, canvas.clientHeight));

  // ---------- post-processing ----------
  let composer: EffectComposer;
  let bloom: UnrealBloomPass;
  let fxaa: FXAAPass | null = null;
  const lens = new TiltShift();
  function buildComposer(qq: Quality) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const rt = new THREE.WebGLRenderTarget(w * qq.pixelRatio, h * qq.pixelRatio, { type: THREE.HalfFloatType, samples: qq.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(qq.pixelRatio);
    composer.addPass(new RenderPass(scene, cam.camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(w * qq.bloomScale, h * qq.bloomScale), 0.7, 0.45, 0.9);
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
    camera: cam, markers, sparks, fleet, globe, renderer, models, envMap,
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
    syncWorld(cities) {
      allCities = cities;
      nearKey = '';
      swarm.sync(cities);
      ground.sync(Object.keys(cities));
      hinter.setOwned(Object.keys(cities));
      const sizes: Record<string, number> = {};
      for (const [id, f] of Object.entries(cities)) sizes[id] = f.cab + f.van + f.semi + f.optimus;
      markers.setOwned(new Set(Object.keys(cities)), sizes);
    },
    frame(dt, time) {
      cam.update(dt);
      cam.applyViewOffset(canvas.clientWidth, canvas.clientHeight);
      globe.update(dt, cam.camera, time);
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
      fleet.update(time);
      const streets = cam.dist < 1.4;
      fleet.group.visible = streets;
      if (streets) {
        const near: Record<string, Fleet> = {};
        for (const id in allCities) if (cityFrame(id).n.dot(cam.focus) > 0.9985) near[id] = allCities[id];
        const key = Object.keys(near).map((id) => `${id}:${JSON.stringify(near[id])}`).join('|');
        if (key !== nearKey) { nearKey = key; fleet.sync(near); }
      }
      // street-level trails; from orbit the swarm dots take over
      fleet.setTrailFade(1 - THREE.MathUtils.smoothstep(cam.dist, 1.1, 1.35));
      swarm.update(time, cam.dist);
      fleet.setCameraDistance(cam.dist);
      ground.setCameraDistance(cam.dist);
      hinter.update(cam.focus, cam.dist);
      // sparks are sized for orbit; scale them down near the ground
      sparks.setScale(THREE.MathUtils.clamp((cam.dist - 1) * 2.5, 0.05, 1));
      sparks.update(dt);
      lens.update(cam.camera, cam.focus, cam.dist, canvas.clientHeight * quality.pixelRatio);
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
