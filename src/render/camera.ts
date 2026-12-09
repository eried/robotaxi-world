// Orbit camera around the globe with eased fly-to, inertia and a close-up tilt.
import * as THREE from 'three';
import { latLonToVec3 } from './geo';

export const MIN_DIST = 1.012;
export const MAX_DIST = 4.2;

export class GlobeCamera {
  camera: THREE.PerspectiveCamera;
  lat = 20; lon = -40; dist = 3.2;
  private vLat = 0; private vLon = 0;
  private fly: null | { from: [number, number, number]; to: [number, number, number]; t: number; dur: number } = null;
  private look = new THREE.Vector3();
  private offset = { x: 0, y: 0 };
  private curOffset = { x: 0, y: 0 };
  focus = new THREE.Vector3(); // surface point under the camera

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(36, aspect, 0.005, 400);
  }

  /** Shift the globe so it is centred in the free area beside a panel (in fractions of the view). */
  setViewShift(x: number, y: number) { this.offset = { x, y }; }

  drag(dxPx: number, dyPx: number, viewH: number) {
    this.fly = null;
    const k = ((this.dist - 1) / viewH) * 75;
    this.lon -= dxPx * k;
    this.lat = THREE.MathUtils.clamp(this.lat + dyPx * k, -80, 80);
    this.vLon = -dxPx * k * 30;
    this.vLat = dyPx * k * 30;
  }

  release() { /* inertia continues from the last drag velocity */ }

  zoom(factor: number) {
    this.fly = null;
    this.dist = THREE.MathUtils.clamp(1 + (this.dist - 1) * factor, MIN_DIST, MAX_DIST);
  }

  flyTo(lat: number, lon: number, dist = this.dist, dur = 1.6) {
    let dLon = lon - this.lon;
    dLon = ((((dLon + 180) % 360) + 360) % 360) - 180;
    this.fly = { from: [this.lat, this.lon, this.dist], to: [lat, this.lon + dLon, dist], t: 0, dur };
    this.vLat = this.vLon = 0;
  }

  get flying() { return !!this.fly; }

  update(dt: number) {
    if (this.fly) {
      this.fly.t += dt / this.fly.dur;
      const t = Math.min(1, this.fly.t);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // easeInOutCubic
      const [a, b, c] = this.fly.from, [x, y, z] = this.fly.to;
      // arc out a little while travelling far
      const hop = Math.sin(Math.PI * e) * Math.min(0.8, Math.abs(y - b) / 120 + Math.abs(x - a) / 120) * (c + z) * 0.25;
      this.lat = a + (x - a) * e;
      this.lon = b + (y - b) * e;
      this.dist = c + (z - c) * e + hop;
      if (t >= 1) this.fly = null;
    } else {
      const damp = Math.exp(-dt * 4);
      this.lon += this.vLon * dt; this.lat = THREE.MathUtils.clamp(this.lat + this.vLat * dt, -80, 80);
      this.vLon *= damp; this.vLat *= damp;
    }
    // close-up tilt: look ahead of the surface point for a horizon view
    const close = 1 - THREE.MathUtils.smoothstep(this.dist, 1.08, 1.6);
    // oblique street-level view: offset the camera ~1.8 heights behind the focus point
    const tilt = close * THREE.MathUtils.radToDeg((this.dist - 1) * 1.8);
    latLonToVec3(this.lat - tilt, this.lon, this.dist, this.camera.position);
    latLonToVec3(this.lat, this.lon, 1, this.focus);
    this.look.copy(this.focus).multiplyScalar(close);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    // smooth view offset (keeps globe beside UI panels)
    const k = 1 - Math.exp(-dt * 5);
    this.curOffset.x += (this.offset.x - this.curOffset.x) * k;
    this.curOffset.y += (this.offset.y - this.curOffset.y) * k;
  }

  applyViewOffset(w: number, h: number) {
    if (Math.abs(this.curOffset.x) < 1e-4 && Math.abs(this.curOffset.y) < 1e-4) this.camera.clearViewOffset();
    else this.camera.setViewOffset(w, h, -this.curOffset.x * w, -this.curOffset.y * h, w, h);
  }
}
