import * as THREE from 'three';

/** Lat/lon in degrees to a point on a sphere. Matches three.js SphereGeometry UVs (lon -180 at u=0). */
export function latLonToVec3(lat: number, lon: number, r = 1, out = new THREE.Vector3()): THREE.Vector3 {
  const phi = ((lon + 180) * Math.PI) / 180;
  const theta = ((90 - lat) * Math.PI) / 180;
  return out.set(-Math.sin(theta) * Math.cos(phi) * r, Math.cos(theta) * r, Math.sin(theta) * Math.sin(phi) * r);
}

export function vec3ToLatLon(v: THREE.Vector3): { lat: number; lon: number } {
  const n = v.clone().normalize();
  const lat = 90 - (Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)) * 180) / Math.PI;
  let lon = (Math.atan2(n.z, -n.x) * 180) / Math.PI - 180;
  if (lon < -180) lon += 360;
  return { lat, lon };
}

/** Points along a raised great-circle arc between two surface points. */
export function arcPoints(a: THREE.Vector3, b: THREE.Vector3, segments = 48, lift = 0.15): THREE.Vector3[] {
  const an = a.clone().normalize();
  const bn = b.clone().normalize();
  const angle = an.angleTo(bn);
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = new THREE.Vector3().copy(an).multiplyScalar(Math.sin((1 - t) * angle)).addScaledVector(bn, Math.sin(t * angle));
    p.divideScalar(Math.sin(angle) || 1).normalize();
    const h = 1.004 + Math.sin(Math.PI * t) * lift * angle;
    out.push(p.multiplyScalar(h));
  }
  return out;
}
