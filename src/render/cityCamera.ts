// Fixed diorama camera for a city board: looks north and down at a fixed pitch, narrow FOV.
import * as THREE from 'three';

export const CITY_FOV = 20;
export const CITY_PITCH = 50;
export const CITY_MARGIN = 0.06;

/** Distance (in board units) that fits a boardW x boardH board seen at `pitchDeg` into the view. */
export function fitDistance(boardW: number, boardH: number, aspect: number, fovDeg: number, pitchDeg: number, margin: number): number {
  const tv = Math.tan(THREE.MathUtils.degToRad(fovDeg / 2));
  const th = tv * aspect;
  const p = THREE.MathUtils.degToRad(pitchDeg);
  const dh = (boardH * Math.sin(p) * (1 + margin)) / (2 * tv);
  const dw = (boardW * (1 + margin)) / (2 * th);
  return Math.max(dh, dw);
}

export interface Insets { top: number; right: number; bottom: number; left: number }

export class CityCamera {
  readonly camera = new THREE.PerspectiveCamera(CITY_FOV, 1, 0.00005, 10);
  readonly center = new THREE.Vector3();

  /** Frames the board in the part of the view not covered by HUD insets (CSS px). */
  frame(center: THREE.Vector3, up: THREE.Vector3, north: THREE.Vector3, boardW: number, boardH: number, viewW: number, viewH: number, inset: Insets) {
    this.center.copy(center);
    const iw = Math.max(1, viewW - inset.left - inset.right), ih = Math.max(1, viewH - inset.top - inset.bottom);
    // vertical FOV subtended by the inner rect
    const tv = Math.tan(THREE.MathUtils.degToRad(CITY_FOV / 2)) * (ih / viewH);
    const innerFov = THREE.MathUtils.radToDeg(2 * Math.atan(tv));
    const d = fitDistance(boardW, boardH, iw / ih, innerFov, CITY_PITCH, CITY_MARGIN);
    const p = THREE.MathUtils.degToRad(CITY_PITCH);
    const cam = this.camera;
    cam.position.copy(center).addScaledVector(up, d * Math.sin(p)).addScaledVector(north, -d * Math.cos(p));
    cam.up.copy(up);
    cam.lookAt(center);
    cam.aspect = viewW / viewH;
    cam.fov = CITY_FOV;
    // move the principal point to the middle of the inner rect
    const dx = inset.left + iw / 2 - viewW / 2, dy = inset.top + ih / 2 - viewH / 2;
    cam.setViewOffset(viewW, viewH, -dx, -dy, viewW, viewH);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
