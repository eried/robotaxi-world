// City markers (rings + light beams) and corridor arcs.
import * as THREE from 'three';
import { CITIES, CORRIDORS, CITY_BY_ID } from '../game/world';
import { arcPoints, latLonToVec3 } from './geo';

const GOLD = new THREE.Color('#ffc65a');
const TEAL = new THREE.Color('#3fd8c9');
const DIM = new THREE.Color('#2a7f8a');

export class Markers {
  group = new THREE.Group();
  positions: THREE.Vector3[] = CITIES.map((c) => latLonToVec3(c.lat, c.lon, 1));
  private rings: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private ringUniforms = { time: { value: 0 } };
  private arcNear = { value: 1 };
  private select: THREE.Mesh;
  private hover: THREE.Mesh;
  private owned = new Set<string>();
  private beamHeights = new Float32Array(CITIES.length);
  private beamTarget = new Float32Array(CITIES.length);
  private arcs: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; cities: string[] }[] = [];
  private tmp = new THREE.Object3D();
  private selected = -1;
  private hovered = -1;
  private pulse = 0;
  private zoomScale = 1;

  constructor() {
    // ground rings: a soft disc with a bright edge, drawn in the tangent plane
    const ringGeo = new THREE.CircleGeometry(1, 48);
    const ringMat = new THREE.ShaderMaterial({
      uniforms: this.ringUniforms,
      vertexShader: `
        varying vec2 vUv; varying vec3 vColor;
        void main(){ vUv = uv; vColor = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float time; varying vec2 vUv; varying vec3 vColor;
        void main(){ float r = length(vUv - 0.5) * 2.0;
          float edge = smoothstep(0.78, 0.9, r) * smoothstep(1.0, 0.92, r);
          float core = smoothstep(0.35, 0.0, r);
          float a = edge * 0.9 + core * 0.8;
          gl_FragColor = vec4(vColor * a * 1.6, a); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rings = new THREE.InstancedMesh(ringGeo, ringMat, CITIES.length);
    this.rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CITIES.length * 3), 3);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 4;

    // vertical light beams (crossed quads with a vertical fade)
    const q1 = new THREE.PlaneGeometry(1, 1, 1, 1).translate(0, 0.5, 0);
    const q2 = q1.clone().rotateY(Math.PI / 2);
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...q1.attributes.position.array, ...q2.attributes.position.array]), 3));
    beamGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([...q1.attributes.uv.array, ...q2.attributes.uv.array]), 2));
    beamGeo.setIndex([...(q1.index!.array as unknown as number[]), ...Array.from(q2.index!.array).map((i) => i + 4)]);
    const beamMat = new THREE.ShaderMaterial({
      uniforms: this.ringUniforms,
      vertexShader: `
        varying vec2 vUv; varying vec3 vColor;
        void main(){ vUv = uv; vColor = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float time; varying vec2 vUv; varying vec3 vColor;
        void main(){ float x = clamp(abs(vUv.x - 0.5) * 2.0, 0.0, 1.0); float a = pow(1.0 - x, 3.0) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6);
          a *= 0.8 + 0.2 * sin(time * 2.0 + vUv.y * 10.0);
          gl_FragColor = vec4(vColor * a * 2.0, a); }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.beams = new THREE.InstancedMesh(beamGeo, beamMat, CITIES.length);
    this.beams.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CITIES.length * 3), 3);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 5;

    const selGeo = new THREE.RingGeometry(0.86, 1, 64);
    this.select = new THREE.Mesh(selGeo, new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.hover = new THREE.Mesh(selGeo, new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.select.visible = this.hover.visible = false;
    this.select.renderOrder = this.hover.renderOrder = 6;

    this.group.add(this.rings, this.beams, this.select, this.hover);
    this.buildArcs();
    this.refresh();
  }

  private orient(obj: THREE.Object3D, p: THREE.Vector3, lift: number, scale: number, sy = scale) {
    obj.position.copy(p).multiplyScalar(1 + lift);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.clone().normalize());
    obj.scale.set(scale, scale, sy);
  }

  private buildArcs() {
    for (const c of CORRIDORS) {
      for (let i = 0; i < c.cities.length - 1; i++) {
        const a = CITY_BY_ID[c.cities[i]], b = CITY_BY_ID[c.cities[i + 1]];
        const pts = arcPoints(latLonToVec3(a.lat, a.lon), latLonToVec3(b.lat, b.lon), 64, 0.12);
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, 96, 0.0022, 6, false);
        const mat = new THREE.ShaderMaterial({
          uniforms: { time: this.ringUniforms.time, near: this.arcNear, state: { value: 0 }, color: { value: TEAL.clone() } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `
            uniform float time; uniform float near; uniform float state; uniform vec3 color; varying vec2 vUv;
            void main(){
              float ends = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
              float dash = step(0.5, fract(vUv.x * 40.0 - time * 0.6));
              float flow = pow(clamp(fract(vUv.x * 3.0 - time * 0.35), 0.0, 1.0), 6.0);
              float a = state < 1.5 ? (0.18 + 0.25 * dash) * state : 0.45 + flow * 1.6;
              a *= ends * near;
              gl_FragColor = vec4(color * a * 1.4, a);
            }`,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 4;
        mesh.visible = false;
        this.group.add(mesh);
        this.arcs.push({ mesh, mat, cities: [a.id, b.id] });
      }
    }
  }

  setOwned(owned: Set<string>, fleetSize: Record<string, number>) {
    this.owned = owned;
    CITIES.forEach((c, i) => {
      const n = fleetSize[c.id] ?? 0;
      this.beamTarget[i] = owned.has(c.id) ? 0.05 + Math.min(0.14, Math.log10(1 + n) * 0.06) : 0.0;
    });
    for (const arc of this.arcs) {
      const k = arc.cities.filter((id) => owned.has(id)).length;
      const corridorDone = CORRIDORS.some((c) => c.cities.includes(arc.cities[0]) && c.cities.includes(arc.cities[1]) && c.cities.every((id) => owned.has(id)));
      arc.mesh.visible = k > 0;
      arc.mat.uniforms.state.value = corridorDone ? 2 : k === 2 ? 1 : 0.6;
      (arc.mat.uniforms.color.value as THREE.Color).copy(corridorDone ? GOLD : DIM);
    }
    this.refresh();
  }

  setSelected(i: number) { this.selected = i; this.pulse = 0; }
  setHovered(i: number) { this.hovered = i; }

  private refresh() {
    CITIES.forEach((c, i) => {
      const own = this.owned.has(c.id);
      this.orient(this.tmp, this.positions[i], 0.0012, (own ? 0.012 : 0.008) * this.zoomScale);
      this.tmp.updateMatrix();
      this.rings.setMatrixAt(i, this.tmp.matrix);
      this.rings.setColorAt(i, own ? GOLD : TEAL);
    });
    this.rings.instanceMatrix.needsUpdate = true;
    this.rings.instanceColor!.needsUpdate = true;
  }

  update(dt: number, time: number, camDist: number) {
    this.ringUniforms.time.value = time;
    // keep markers a readable size on screen at any zoom
    const zs = Math.max(0.06, (camDist - 1) * 1.15);
    if (Math.abs(zs - this.zoomScale) > 0.005) { this.zoomScale = zs; this.refresh(); }
    // corridor arcs are a map overlay: fade them out at street level
    this.arcNear.value = THREE.MathUtils.smoothstep(camDist, 1.06, 1.3);
    this.pulse += dt;
    CITIES.forEach((c, i) => {
      this.beamHeights[i] += (this.beamTarget[i] - this.beamHeights[i]) * Math.min(1, dt * 3);
      const h = this.beamHeights[i];
      const p = this.positions[i];
      this.tmp.position.copy(p);
      this.tmp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p);
      const bw = 0.006 * this.zoomScale;
      this.tmp.scale.set(h > 0.002 ? bw : 0, Math.max(h, 1e-5) * Math.max(0.6, this.zoomScale * 0.8), h > 0.002 ? bw : 0);
      this.tmp.updateMatrix();
      this.beams.setMatrixAt(i, this.tmp.matrix);
      this.beams.setColorAt(i, this.owned.has(c.id) ? GOLD : TEAL);
    });
    this.beams.instanceMatrix.needsUpdate = true;
    this.beams.instanceColor!.needsUpdate = true;

    if (this.selected >= 0) {
      const s = (0.02 + 0.004 * Math.sin(time * 3)) * this.zoomScale;
      this.orient(this.select, this.positions[this.selected], 0.0015, s);
      this.select.visible = true;
      (this.select.material as THREE.MeshBasicMaterial).opacity = Math.min(1, this.pulse * 3);
    } else this.select.visible = false;
    if (this.hovered >= 0 && this.hovered !== this.selected) {
      this.orient(this.hover, this.positions[this.hovered], 0.0015, 0.016 * this.zoomScale);
      this.hover.visible = true;
    } else this.hover.visible = false;
  }
}
