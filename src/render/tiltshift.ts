// Tilt-shift lens: a sharp horizontal band through the focused city, deep blur above and below.
// Two separable gaussian passes whose radius grows with the distance from the band.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    dir: { value: new THREE.Vector2(1, 0) },
    res: { value: new THREE.Vector2(1920, 1080) },
    focusY: { value: 0.5 },
    band: { value: 0.045 },
    ramp: { value: 0.26 },
    radius: { value: 0 }, // blur spacing in pixels per tap at full strength
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 dir, res;
    uniform float focusY, band, ramp, radius;
    varying vec2 vUv;
    void main() {
      // the far side (top) blurs a little sooner than the near side, like a real tilted lens
      float d = vUv.y > focusY ? (vUv.y - focusY) * 1.25 : focusY - vUv.y;
      float k = radius * smoothstep(band, band + ramp, d);
      vec4 c = texture2D(tDiffuse, vUv);
      if (k < 0.05) { gl_FragColor = c; return; }
      vec2 st = dir * k / res;
      vec4 acc = c;
      float ws = 1.0;
      for (int i = 1; i <= 7; i++) {
        float fi = float(i);
        float w = exp(-fi * fi / 18.0);
        acc += (texture2D(tDiffuse, vUv + st * fi) + texture2D(tDiffuse, vUv - st * fi)) * w;
        ws += 2.0 * w;
      }
      gl_FragColor = acc / ws;
    }`,
};

export class TiltShift {
  readonly h = new ShaderPass(TiltShiftShader);
  readonly v = new ShaderPass(TiltShiftShader);
  private tmp = new THREE.Vector3();

  constructor() {
    this.v.uniforms.dir.value = new THREE.Vector2(0, 1);
    this.h.uniforms.dir.value = new THREE.Vector2(1, 0);
  }

  setSize(w: number, h: number) {
    for (const p of [this.h, this.v]) p.uniforms.res.value.set(w, h);
  }

  /** Width of the sharp band and the ramp into blur, as screen fractions. */
  setBand(band: number, ramp: number) {
    for (const p of [this.h, this.v]) { p.uniforms.band.value = band; p.uniforms.ramp.value = ramp; }
  }

  /** Strength follows the zoom: nothing from orbit, full lens at diorama distance. */
  update(camera: THREE.Camera, focus: THREE.Vector3, dist: number, heightPx: number) {
    const k = 1 - THREE.MathUtils.smoothstep(dist, 1.18, 1.42);
    const on = k > 0.01;
    this.h.enabled = this.v.enabled = on;
    if (!on) return;
    const y = this.tmp.copy(focus).project(camera).y * 0.5 + 0.5;
    const r = k * 3.6 * (heightPx / 1080);
    for (const p of [this.h, this.v]) {
      p.uniforms.focusY.value = THREE.MathUtils.clamp(y, 0.15, 0.85);
      p.uniforms.radius.value = r;
    }
  }
}
