// Gold payout sparks: a fixed pool of additive points.
import * as THREE from 'three';

export class Sparks {
  points: THREE.Points;
  private n: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private cursor = 0;
  private uniforms = { pr: { value: 1 }, scale: { value: 1 } };

  constructor(count: number, pixelRatio: number) {
    this.n = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.max = new Float32Array(count).fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms.pr.value = pixelRatio;
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `
          attribute float aLife; uniform float pr; uniform float scale; varying float vL;
          void main(){ vL = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
            gl_PointSize = aLife <= 0.0 ? 0.0 : min(10.0 * pr, pr * scale * (2.0 + 7.0 * aLife) / max(0.2, -mv.z)); }`,
        fragmentShader: `
          varying float vL;
          void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard;
            float a = (1.0 - r * 4.0) * clamp(vL * 1.5, 0.0, 1.0);
            vec3 c = mix(vec3(1.0,0.62,0.2), vec3(1.0,0.92,0.65), vL);
            gl_FragColor = vec4(c * a * 2.5, a); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }

  /** Burst of sparks rising from a surface point. */
  burst(at: THREE.Vector3, count: number, power = 1) {
    const n = at.clone().normalize();
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.n;
      const r = 0.004;
      this.pos[i * 3] = at.x + (Math.random() - 0.5) * r;
      this.pos[i * 3 + 1] = at.y + (Math.random() - 0.5) * r;
      this.pos[i * 3 + 2] = at.z + (Math.random() - 0.5) * r;
      const up = (0.02 + Math.random() * 0.03) * power;
      const side = 0.012 * power;
      this.vel[i * 3] = n.x * up + (Math.random() - 0.5) * side;
      this.vel[i * 3 + 1] = n.y * up + (Math.random() - 0.5) * side;
      this.vel[i * 3 + 2] = n.z * up + (Math.random() - 0.5) * side;
      this.max[i] = 0.9 + Math.random() * 0.7;
      this.life[i] = 1;
    }
  }

  setScale(s: number) { this.uniforms.scale.value = s; }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt / this.max[i];
      const d = Math.exp(-dt * 1.8);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] *= d; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLife.needsUpdate = true;
  }
}
