import * as THREE from 'three';
import type { EarthTextures } from './earth';
import type { Quality } from '../core/quality';

export const PALETTE = {
  navy: new THREE.Color('#070b1a'),
  gold: new THREE.Color('#f2bd56'),
  goldHot: new THREE.Color('#ffd98a'),
  teal: new THREE.Color('#3fd8c9'),
  atmosphere: new THREE.Color('#4fb6ff'),
};

export interface Globe {
  group: THREE.Group;
  earth: THREE.Mesh;
  clouds: THREE.Mesh;
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  update(dt: number, camera: THREE.Camera, time: number): void;
  /** City close-up: hide the shells between camera and ground, and hold the sun at a fixed direction. */
  setCloseUp(sun: THREE.Vector3 | null): void;
}

export function createGlobe(tex: EarthTextures, q: Quality): Globe {
  const group = new THREE.Group();
  const seg = q.sphereSegments;
  const sunDir = new THREE.Vector3(1, 0.25, 0.4).normalize();
  const sunDirView = { value: new THREE.Vector3() };

  // ---------- earth ----------
  const mat = new THREE.MeshStandardMaterial({ map: tex.day, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.0 });
  const uniforms = {
    nightMap: { value: tex.night },
    maskMap: { value: tex.mask },
    reliefMap: { value: tex.relief },
    ruggedMap: { value: tex.rugged },
    sunDirView,
    nightBoost: { value: 2.4 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D nightMap; uniform sampler2D maskMap; uniform vec3 sunDirView; uniform float nightBoost;
        uniform sampler2D reliefMap; uniform sampler2D ruggedMap;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // terrain: real mountain ranges from Natural Earth relief, rock on rugged ground, snow on the highest
          float lm = texture2D(maskMap, vMapUv).r;
          float rel = texture2D(reliefMap, vMapUv).r / 0.808;
          float rug = texture2D(ruggedMap, vMapUv).r;
          vec3 c = diffuseColor.rgb;
          vec3 rock = vec3(0.16, 0.13, 0.10) * (0.8 + 2.0 * c.g);
          c = mix(c, rock, smoothstep(0.2, 0.85, rug) * 0.6);
          float snow = smoothstep(0.62, 1.0, rug) * smoothstep(0.9, 1.08, rel);
          c = mix(c, vec3(0.62, 0.66, 0.72), snow * 0.7);
          float shade = clamp(pow(max(rel, 0.0), 1.7), 0.3, 1.45);
          c *= mix(1.0, shade, 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, c, lm);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        float landMask = texture2D(maskMap, vMapUv).r;
        roughnessFactor = mix(0.55, 0.95, landMask);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float sunDot = dot(normalize(vNormal), sunDirView);
        float nightAmt = smoothstep(0.12, -0.28, sunDot);
        vec3 lights = texture2D(nightMap, vMapUv).rgb;
        totalEmissiveRadiance += lights * lights * nightAmt * nightBoost;
        // soft twilight band on the terminator
        float dk = sunDot * 6.0; float dusk = exp(-dk * dk);
        totalEmissiveRadiance += vec3(0.9, 0.42, 0.18) * dusk * 0.05;
        // keep the night side a readable deep navy, not black
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.09, 0.13, 0.26) * nightAmt;`,
      );
  };
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg / 2), mat);
  earth.receiveShadow = true;
  earth.name = 'earth';
  group.add(earth);

  // ---------- clouds ----------
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, alphaMap: tex.clouds, transparent: true, opacity: 0.7, depthWrite: false, roughness: 1, metalness: 0, envMapIntensity: 0,
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(1.012, seg, seg / 2), cloudMat);
  clouds.renderOrder = 2;
  group.add(clouds);

  // ---------- atmosphere ----------
  const atmoUniforms = { sunDir: { value: sunDir }, color: { value: PALETTE.atmosphere }, rim: { value: PALETTE.teal } };
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(1.085, 96, 48),
    new THREE.ShaderMaterial({
      uniforms: atmoUniforms,
      vertexShader: `
        varying vec3 vNv; varying vec3 vN;
        void main(){ vN = normalize(mat3(modelMatrix) * normal); vNv = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 sunDir; uniform vec3 color; uniform vec3 rim; varying vec3 vNv; varying vec3 vN;
        void main(){
          // back-face shell: glow is strongest just outside the limb and fades into space
          float i = pow(max(0.0, 0.72 - dot(vNv, vec3(0.0, 0.0, 1.0))), 3.0) * 0.55;
          float day = smoothstep(-0.5, 0.6, dot(vN, sunDir));
          vec3 c = mix(rim * 0.6, color, day);
          float a = i * (0.25 + 0.9 * day);
          gl_FragColor = vec4(c * a * 1.3, a);
        }`,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  atmo.renderOrder = 3;
  group.add(atmo);

  // inner fresnel haze on the globe surface
  const haze = new THREE.Mesh(
    new THREE.SphereGeometry(1.017, 96, 48),
    new THREE.ShaderMaterial({
      uniforms: atmoUniforms,
      vertexShader: `
        varying vec3 vN; varying vec3 vW;
        void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform vec3 sunDir; uniform vec3 color; uniform vec3 rim; varying vec3 vN; varying vec3 vW;
        void main(){
          vec3 V = normalize(cameraPosition - vW);
          float f = pow(1.0 - clamp(dot(V, vN), 0.0, 1.0), 3.0);
          float day = smoothstep(-0.3, 0.5, dot(vN, sunDir));
          vec3 c = mix(rim * 0.35, color, day);
          gl_FragColor = vec4(c * f * (0.15 + 0.45 * day), f);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  haze.renderOrder = 3;
  group.add(haze);

  // ---------- stars ----------
  const starGeo = new THREE.BufferGeometry();
  const n = q.stars;
  const pos = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const tint = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 30;
    const s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r], i * 3);
    size[i] = Math.pow(Math.random(), 6) * 3.2 + 0.7;
    tint[i] = Math.random();
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  starGeo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
  const starUniforms = { time: { value: 0 }, pr: { value: q.pixelRatio } };
  const stars = new THREE.Points(
    starGeo,
    new THREE.ShaderMaterial({
      uniforms: starUniforms,
      vertexShader: `
        attribute float aSize; attribute float aTint; uniform float time; uniform float pr; varying float vT; varying float vA;
        void main(){ vT = aTint; vA = 0.55 + 0.45 * sin(time * (0.6 + aTint * 1.7) + aTint * 40.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * pr; }`,
      fragmentShader: `
        varying float vT; varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard;
          vec3 c = mix(vec3(0.75,0.85,1.0), vec3(1.0,0.88,0.7), vT);
          gl_FragColor = vec4(c * vA * (1.0 - r * 4.0) * 0.9, 1.0); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  stars.renderOrder = -1;
  group.add(stars);

  // ---------- light ----------
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.castShadow = q.shadowSize > 0;
  sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.0005;
  sun.shadow.radius = 4;
  const sc = sun.shadow.camera as THREE.OrthographicCamera;
  sc.near = 0.01; sc.far = 4;
  group.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0x3a5a9a, 0x070b1a, 0.35);
  group.add(hemi);

  const tmp = new THREE.Vector3();
  let fixedSun: THREE.Vector3 | null = null;
  return {
    group, earth, clouds, sun, sunDir,
    setCloseUp(dir) {
      fixedSun = dir ? dir.clone().normalize() : null;
      clouds.visible = haze.visible = !dir;
    },
    update(dt, camera, time) {
      // animated day/night line: the sun circles the globe once every 4 minutes
      const a = time * ((Math.PI * 2) / 240) + 0.6;
      if (fixedSun) sunDir.copy(fixedSun);
      else sunDir.set(Math.cos(a), 0.28, Math.sin(a)).normalize();
      sunDirView.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
      clouds.rotation.y += dt * 0.006;
      starUniforms.time.value = time;
      tmp.copy(sunDir);
      // shadow target is set by the scene (follows focus); place the light along the sun direction from it
      sun.position.copy(sun.target.position).addScaledVector(tmp, 2);
    },
  };
}
