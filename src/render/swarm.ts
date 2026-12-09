// Orbit-level fleet: one glowing dot per vehicle circling its city, sized to stay
// readable from space. New purchases arrive with a flash so you see what you bought.
import * as THREE from 'three';
import type { Fleet } from '../game/rules';
import { VEHICLES, type VehicleType } from '../game/world';
import { cityFrame } from './ground';

const MAX_PER_TYPE = 40;
const TAIL = 6; // points per vehicle: head plus fading tail
const COLORS: Record<VehicleType, THREE.Color> = {
  cab: new THREE.Color('#ffc75a'),
  van: new THREE.Color('#fff0c0'),
  semi: new THREE.Color('#ff9f3a'),
  optimus: new THREE.Color('#5fe8d8'),
};
/** Each type drives its own lane ring, as a multiple of the owned marker radius. */
const LANE: Record<VehicleType, [number, number]> = { cab: [2.0, 2.6], van: [2.6, 3.2], semi: [3.2, 3.8], optimus: [1.0, 1.25] };
const SIZE: Record<VehicleType, number> = { cab: 1, van: 1.25, semi: 1.5, optimus: 0.9 };

export class FleetSwarm {
  readonly points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private uniforms = {
    time: { value: 0 }, zoom: { value: 1 }, fade: { value: 1 },
    pixel: { value: Math.min(window.devicePixelRatio, 2) },
  };
  private births = new Map<string, number>();
  private clock = 0;
  private primed = false; // the first sync (loading a save) should not flash

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aN; attribute vec3 aE1; attribute vec3 aE2; attribute vec4 aOrbit; attribute vec3 aColor; attribute float aBirth; attribute float aTail;
        #define TAIL_N 6
        uniform float time; uniform float zoom; uniform float pixel;
        varying vec3 vColor; varying float vFlash; varying float vTail;
        void main() {
          // aOrbit: radius (in marker units), angular speed, phase, size
          float a = aOrbit.z + time * aOrbit.y - sign(aOrbit.y) * aTail * 0.07;
          vTail = 1.0 - aTail / float(TAIL_N);
          float r = aOrbit.x * 0.012 * zoom;
          vec3 p = normalize(aN + (aE1 * cos(a) + aE2 * sin(a) * 0.85) * r) * 1.0015;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          // hide dots on the far side of the globe
          vec3 nView = normalize(normalMatrix * aN);
          float facing = step(0.0, dot(nView, normalize(-mv.xyz)) + 0.05);
          float age = time - aBirth;
          vFlash = aBirth > 0.0 ? exp(-age * 2.2) * step(0.0, age) : 0.0;
          vColor = aColor;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = facing * pixel * (4.6 * aOrbit.w * (0.35 + 0.65 * vTail) + (aTail < 0.5 ? vFlash * 18.0 : 0.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform float fade; varying vec3 vColor; varying float vFlash; varying float vTail;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          float core = smoothstep(1.0, 0.0, d);
          float a = (core * core * vTail * vTail + vFlash * smoothstep(1.0, 0.6, d) * 0.6) * fade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(vColor, vec3(1.0), vFlash * 0.7) * (1.2 + vFlash * 2.0), a);
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  sync(cities: Record<string, Fleet>, now = this.clock) {
    const n: number[] = [], e1: number[] = [], e2: number[] = [], orbit: number[] = [], color: number[] = [], birth: number[] = [], tail: number[] = [];
    const seen = new Set<string>();
    for (const [id, fleet] of Object.entries(cities)) {
      const f = cityFrame(id);
      for (const t of VEHICLES) {
        const count = Math.min(fleet[t], MAX_PER_TYPE);
        for (let i = 0; i < count; i++) {
          const key = `${id}/${t}/${i}`;
          seen.add(key);
          if (!this.births.has(key)) this.births.set(key, this.primed ? now : -1);
          // golden-angle spacing so dots spread evenly as the fleet grows
          const g = i * 2.39996 + id.charCodeAt(0);
          const [r0, r1] = LANE[t];
          const r = r0 + (r1 - r0) * ((i * 0.618034) % 1);
          const speed = (t === 'optimus' ? 0.18 : t === 'semi' ? 0.32 : 0.45) * (i % 2 ? 1 : -1) / Math.sqrt(r);
          const tails = t === 'optimus' ? 1 : TAIL;
          for (let j = 0; j < tails; j++) {
            n.push(f.n.x, f.n.y, f.n.z); e1.push(f.e1.x, f.e1.y, f.e1.z); e2.push(f.e2.x, f.e2.y, f.e2.z);
            orbit.push(r, speed, g, SIZE[t]);
            color.push(COLORS[t].r, COLORS[t].g, COLORS[t].b);
            birth.push(this.births.get(key)!);
            tail.push(j);
          }
        }
      }
    }
    for (const k of this.births.keys()) if (!seen.has(k)) this.births.delete(k);
    this.primed = true;
    const g = this.geo;
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n.length), 3));
    g.setAttribute('aN', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('aE1', new THREE.Float32BufferAttribute(e1, 3));
    g.setAttribute('aE2', new THREE.Float32BufferAttribute(e2, 3));
    g.setAttribute('aOrbit', new THREE.Float32BufferAttribute(orbit, 4));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(color, 3));
    g.setAttribute('aBirth', new THREE.Float32BufferAttribute(birth, 1));
    g.setAttribute('aTail', new THREE.Float32BufferAttribute(tail, 1));
    g.setDrawRange(0, n.length / 3);
  }

  update(time: number, camDist: number) {
    this.clock = time;
    this.uniforms.time.value = time;
    this.uniforms.zoom.value = Math.max(0.06, (camDist - 1) * 1.15);
    // street view shows the real vehicles instead
    this.uniforms.fade.value = THREE.MathUtils.smoothstep(camDist, 1.08, 1.3);
    this.points.visible = this.uniforms.fade.value > 0.01;
  }
}
