// The cast: every car, the riders, and each city's landmark, drawn as doodles.
import type { Kind } from '../sim/sim';
import { blob, box, circle, hash, INK, jit, line } from './sketch';

type Ctx = CanvasRenderingContext2D;
const lw = (cs: number) => Math.max(1.6, cs * 0.075);

function wheels(c: Ctx, L: number, W: number, seed: number, three = false) {
  c.fillStyle = INK;
  const w = L * 0.2, h = W * 0.16;
  const spots = three ? [[L * 0.32, 0], [-L * 0.3, -W * 0.5], [-L * 0.3, W * 0.5]] : [[L * 0.28, -W * 0.5], [L * 0.28, W * 0.5], [-L * 0.28, -W * 0.5], [-L * 0.28, W * 0.5]];
  for (const [x, y] of spots) { c.beginPath(); box(c, x - w / 2, y - h / 2, w, h, seed + x, 0.4); c.fill(); }
}

function outline(c: Ctx, cs: number) { c.lineWidth = lw(cs); c.strokeStyle = INK; c.stroke(); }

/** Draws a car centred on (0,0) facing +x. len is the car length in pixels. */
export function car(c: Ctx, kind: Kind | 'cab' | 'roadster', cs: number, seed: number, opts: { limp?: boolean; light?: boolean } = {}) {
  const L = cs * 1.12, W = cs * 0.66;
  switch (kind) {
    case 'cab': {
      // Cybercab: a low two-seat wedge, almost all glass on top, a light bar front and back
      wheels(c, L, W * 0.98, seed);
      c.beginPath();
      blob(c, [[-L * 0.5, -W * 0.44], [L * 0.2, -W * 0.5], [L * 0.5, -W * 0.3], [L * 0.52, W * 0.3], [L * 0.2, W * 0.5], [-L * 0.5, W * 0.44]], seed, 0.6);
      c.fillStyle = opts.limp ? '#c4b694' : '#ecd18c'; c.fill(); outline(c, cs);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); box(c, -L * 0.42, -W * 0.4, L * 0.5, W * 0.1, seed + 8, 0.3); c.fill();
      c.beginPath();
      blob(c, [[-L * 0.3, -W * 0.33], [L * 0.16, -W * 0.36], [L * 0.32, -W * 0.2], [L * 0.32, W * 0.2], [L * 0.16, W * 0.36], [-L * 0.3, W * 0.33]], seed + 3, 0.5);
      c.fillStyle = '#3a4256'; c.fill();
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = Math.max(1, cs * 0.04);
      c.beginPath(); line(c, L * 0.02, -W * 0.22, L * 0.2, -W * 0.1, seed + 5, 0.4); c.stroke();
      c.strokeStyle = opts.light ? '#7ff0e4' : '#cdeee9'; c.lineWidth = Math.max(1.5, cs * 0.06);
      c.beginPath(); line(c, L * 0.5, -W * 0.24, L * 0.5, W * 0.24, seed + 6, 0.3); c.stroke();
      c.strokeStyle = '#e25a5a';
      c.beginPath(); line(c, -L * 0.49, -W * 0.34, -L * 0.49, W * 0.34, seed + 7, 0.3); c.stroke();
      return;
    }
    case 'roadster': {
      // the silver bonus car: long nose, short glass bubble set well back, two seats
      wheels(c, L * 1.05, W * 0.95, seed);
      c.beginPath();
      blob(c, [[-L * 0.55, -W * 0.36], [-L * 0.2, -W * 0.48], [L * 0.3, -W * 0.42], [L * 0.6, -W * 0.14], [L * 0.6, W * 0.14], [L * 0.3, W * 0.42], [-L * 0.2, W * 0.48], [-L * 0.55, W * 0.36]], seed, 0.6);
      c.fillStyle = opts.limp ? '#a9adb5' : '#d4d8de'; c.fill(); outline(c, cs);
      c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = Math.max(1, cs * 0.04);
      c.beginPath(); line(c, L * 0.05, -W * 0.3, L * 0.45, -W * 0.12, seed + 4, 0.3); c.stroke();
      c.beginPath();
      blob(c, [[-L * 0.38, -W * 0.28], [-L * 0.02, -W * 0.32], [L * 0.08, 0], [-L * 0.02, W * 0.32], [-L * 0.38, W * 0.28]], seed + 3, 0.4);
      c.fillStyle = '#2b3346'; c.fill();
      c.fillStyle = '#e25a5a';
      for (const y of [-W * 0.3, W * 0.3]) c.fillRect(-L * 0.56, y - W * 0.06, L * 0.05, W * 0.12);
      return;
    }
    case 'yellow': {
      wheels(c, L, W, seed);
      c.beginPath(); box(c, -L * 0.52, -W * 0.48, L * 1.04, W * 0.96, seed, 0.7);
      c.fillStyle = '#f6c42c'; c.fill(); outline(c, cs);
      c.fillStyle = INK;
      for (let k = 0; k < 7; k++) {
        c.fillRect(-L * 0.42 + k * L * 0.12, -W * 0.48, L * 0.06, W * 0.1);
        c.fillRect(-L * 0.36 + k * L * 0.12, W * 0.38, L * 0.06, W * 0.1);
      }
      c.fillStyle = '#9fd7f0';
      c.beginPath(); box(c, L * 0.14, -W * 0.32, L * 0.16, W * 0.64, seed + 2, 0.4); c.fill(); outline(c, cs * 0.6);
      c.beginPath(); box(c, -L * 0.36, -W * 0.3, L * 0.1, W * 0.6, seed + 3, 0.4); c.fill(); outline(c, cs * 0.6);
      c.fillStyle = '#fffdf2';
      c.beginPath(); box(c, -L * 0.14, -W * 0.2, L * 0.2, W * 0.4, seed + 4, 0.4); c.fill(); outline(c, cs * 0.6);
      return;
    }
    case 'black': {
      wheels(c, L, W, seed);
      c.beginPath();
      blob(c, [[-L * 0.5, -W * 0.4], [-L * 0.4, -W * 0.5], [L * 0.38, -W * 0.5], [L * 0.52, -W * 0.3], [L * 0.52, W * 0.3], [L * 0.38, W * 0.5], [-L * 0.4, W * 0.5], [-L * 0.5, W * 0.4]], seed, 0.6);
      c.fillStyle = '#2e2f38'; c.fill(); outline(c, cs);
      c.fillStyle = '#4b4d5a';
      c.beginPath(); box(c, -L * 0.34, -W * 0.36, L * 0.56, W * 0.72, seed + 1, 0.4); c.fill();
      c.fillStyle = '#ffb53b';
      c.beginPath(); box(c, -L * 0.1, -W * 0.14, L * 0.16, W * 0.28, seed + 2, 0.3); c.fill(); outline(c, cs * 0.5);
      c.strokeStyle = '#c9ccd6'; c.lineWidth = Math.max(1.5, cs * 0.06);
      c.beginPath(); line(c, L * 0.5, -W * 0.2, L * 0.5, W * 0.2, seed + 3, 0.3); c.stroke();
      return;
    }
    case 'tuktuk': {
      wheels(c, L, W, seed, true);
      c.beginPath();
      blob(c, [[-L * 0.5, -W * 0.5], [L * 0.05, -W * 0.5], [L * 0.45, -W * 0.18], [L * 0.45, W * 0.18], [L * 0.05, W * 0.5], [-L * 0.5, W * 0.5]], seed, 0.7);
      c.fillStyle = '#2f7de1'; c.fill(); outline(c, cs);
      for (let k = 0; k < 4; k++) {
        c.fillStyle = k % 2 ? '#f2f2f2' : '#e8443a';
        c.beginPath(); box(c, -L * 0.46 + k * L * 0.12, -W * 0.44, L * 0.12, W * 0.88, seed + k, 0.3); c.fill();
      }
      c.beginPath(); box(c, -L * 0.46, -W * 0.44, L * 0.48, W * 0.88, seed + 9, 0.4); outline(c, cs * 0.6);
      c.fillStyle = '#ffd23f';
      for (const y of [-W * 0.5, W * 0.5]) { c.beginPath(); circle(c, -L * 0.2, y, cs * 0.06, seed + y, 0.5); c.fill(); }
      return;
    }
    case 'beetle': {
      wheels(c, L * 0.9, W, seed);
      c.beginPath(); circle(c, 0, 0, 1, seed, 0); // reset
      c.beginPath();
      c.ellipse(jit(seed, 1) * 0.5, jit(seed, 2) * 0.5, L * 0.5, W * 0.48, 0, 0, Math.PI * 2);
      c.fillStyle = '#4cae4f'; c.fill(); outline(c, cs);
      c.fillStyle = '#f4f1e6';
      c.beginPath(); c.ellipse(-L * 0.05, 0, L * 0.26, W * 0.33, 0, 0, Math.PI * 2); c.fill(); outline(c, cs * 0.6);
      c.fillStyle = '#9fd7f0';
      c.beginPath(); c.ellipse(L * 0.2, 0, L * 0.07, W * 0.25, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff6a8';
      for (const y of [-W * 0.3, W * 0.3]) { c.beginPath(); c.arc(L * 0.44, y, cs * 0.05, 0, 7); c.fill(); }
      return;
    }
    case 'tram': {
      // a long blue city tram, white band, pantograph on the roof
      const T = L * 1.7;
      c.beginPath(); box(c, -T * 0.5, -W * 0.5, T, W, seed, 0.6);
      c.fillStyle = '#3d6fa8'; c.fill(); outline(c, cs);
      c.fillStyle = '#eef2f4';
      c.beginPath(); box(c, -T * 0.46, -W * 0.16, T * 0.92, W * 0.32, seed + 1, 0.3); c.fill();
      c.strokeStyle = 'rgba(43,42,53,.45)'; c.lineWidth = 1;
      c.beginPath(); for (let k = 1; k < 5; k++) line(c, -T * 0.5 + k * T * 0.2, -W * 0.46, -T * 0.5 + k * T * 0.2, W * 0.46, seed + k, 0.3); c.stroke();
      c.strokeStyle = INK; c.lineWidth = Math.max(1.2, cs * 0.05);
      c.beginPath(); line(c, -T * 0.1, -W * 0.3, T * 0.08, W * 0.3, seed + 7, 0.3); line(c, -T * 0.1, W * 0.3, T * 0.08, -W * 0.3, seed + 8, 0.3); c.stroke();
      c.fillStyle = '#fff6a8';
      for (const y of [-W * 0.28, W * 0.28]) { c.beginPath(); c.arc(T * 0.47, y, cs * 0.05, 0, 7); c.fill(); }
      return;
    }
    case 'sedan': {
      wheels(c, L, W, seed);
      c.beginPath(); box(c, -L * 0.52, -W * 0.46, L * 1.04, W * 0.92, seed, 0.6);
      c.fillStyle = '#26365f'; c.fill(); outline(c, cs);
      c.fillStyle = '#f7f3e8';
      c.beginPath(); box(c, -L * 0.3, -W * 0.34, L * 0.48, W * 0.68, seed + 1, 0.4); c.fill();
      c.strokeStyle = 'rgba(38,54,95,.4)'; c.lineWidth = 1;
      c.beginPath(); for (let k = 0; k < 4; k++) line(c, -L * 0.26 + k * L * 0.12, -W * 0.3, -L * 0.26 + k * L * 0.12, W * 0.3, seed + k, 0.3); c.stroke();
      c.fillStyle = '#ff8a3d';
      c.beginPath(); box(c, -L * 0.08, -W * 0.12, L * 0.14, W * 0.24, seed + 2, 0.3); c.fill(); outline(c, cs * 0.5);
      return;
    }
  }
}

const SKIN = ['#ffd9b3', '#f1c08f', '#d79f6e', '#a8714a', '#7a4f33'];
const SHIRT = ['#ff6f91', '#4fc3f7', '#9575cd', '#ffb300', '#66bb6a', '#ff7043', '#26a69a', '#ec407a'];
const HAIR = ['#3b2a1e', '#1f1f24', '#b5651d', '#e0b04c', '#8d8d8d', '#6b3fa0'];

/** A rider seen from above and a little in front. wave 0..1 lifts the arm. */
export function rider(c: Ctx, id: number, x: number, y: number, s: number, wave: number, seed: number) {
  c.fillStyle = 'rgba(43,42,53,.18)';
  c.beginPath(); c.ellipse(x, y + s * 0.42, s * 0.34, s * 0.12, 0, 0, 7); c.fill();
  c.lineWidth = Math.max(1.4, s * 0.09); c.strokeStyle = INK; c.lineCap = 'round';
  // legs
  c.beginPath(); line(c, x - s * 0.1, y + s * 0.15, x - s * 0.12, y + s * 0.4, seed + 1, 0.4); line(c, x + s * 0.1, y + s * 0.15, x + s * 0.12, y + s * 0.4, seed + 2, 0.4); c.stroke();
  // arm: up and waving when calling, down otherwise
  const ax = x + s * 0.2, ay = y - s * 0.12;
  const up = -Math.PI / 2 - 0.5 + Math.sin(wave * Math.PI * 4) * 0.35 * wave;
  const ang = wave > 0.02 ? up : Math.PI / 2.4;
  c.beginPath(); line(c, ax, ay, ax + Math.cos(ang) * s * 0.42, ay + Math.sin(ang) * s * 0.42, seed + 3, 0.3); c.stroke();
  c.beginPath(); line(c, x - s * 0.2, y - s * 0.12, x - s * 0.34, y + s * 0.12, seed + 4, 0.3); c.stroke();
  // body
  c.beginPath(); blob(c, [[x - s * 0.22, y - s * 0.22], [x + s * 0.22, y - s * 0.22], [x + s * 0.26, y + s * 0.18], [x - s * 0.26, y + s * 0.18]], seed + 5, 0.5);
  c.fillStyle = SHIRT[id % SHIRT.length]; c.fill(); c.stroke();
  // head and hair
  c.beginPath(); circle(c, x, y - s * 0.42, s * 0.2, seed + 6, 0.6);
  c.fillStyle = SKIN[(id * 7) % SKIN.length]; c.fill(); c.stroke();
  c.fillStyle = HAIR[(id * 3) % HAIR.length];
  c.beginPath(); c.ellipse(x, y - s * 0.55, s * 0.19, s * 0.09, 0, Math.PI, 0); c.fill();
  // a hat on some
  if (id % 5 === 2) { c.fillStyle = '#d64545'; c.beginPath(); box(c, x - s * 0.18, y - s * 0.68, s * 0.36, s * 0.1, seed + 7, 0.3); c.fill(); }
}

/** City landmarks, drawn into their block rectangle. */
export function landmark(c: Ctx, city: string, x: number, y: number, w: number, h: number, cs: number, seed: number) {
  const cx = x + w / 2, cy = y + h / 2;
  c.lineWidth = lw(cs); c.strokeStyle = INK;
  switch (city) {
    case 'ny': {
      // a stepped tower with a spire, seen from above
      for (let k = 0; k < 4; k++) {
        const ww = w * (0.9 - k * 0.2), hh = h * (0.9 - k * 0.2);
        c.beginPath(); box(c, cx - ww / 2, cy - hh / 2, ww, hh, seed + k, 0.8);
        c.fillStyle = ['#d9cdb4', '#e6dcc4', '#f0e8d4', '#fbf6e8'][k]; c.fill(); c.stroke();
      }
      c.beginPath(); circle(c, cx, cy, cs * 0.18, seed + 9, 0.5); c.fillStyle = '#9aa3b5'; c.fill(); c.stroke();
      return;
    }
    case 'bangkok': {
      c.beginPath(); box(c, x + 2, y + 2, w - 4, h - 4, seed, 0.8); c.fillStyle = '#e9e1cc'; c.fill(); c.stroke();
      for (let k = 0; k < 3; k++) {
        const ww = w * (0.8 - k * 0.22), hh = h * (0.7 - k * 0.2);
        c.beginPath(); blob(c, [[cx, cy - hh / 2 - cs * 0.3], [cx + ww / 2, cy + hh / 2], [cx - ww / 2, cy + hh / 2]], seed + k, 0.7);
        c.fillStyle = ['#d8452f', '#2e8b57', '#f2b72b'][k]; c.fill(); c.stroke();
      }
      c.beginPath(); circle(c, cx, cy - h * 0.2, cs * 0.16, seed + 4, 0.4); c.fillStyle = '#ffd54a'; c.fill(); c.stroke();
      return;
    }
    case 'london': {
      c.beginPath(); box(c, x + 3, y + 3, w - 6, h - 6, seed, 0.8); c.fillStyle = '#d7c79f'; c.fill(); c.stroke();
      const r = Math.min(w, h) * 0.3;
      c.beginPath(); circle(c, cx, cy, r, seed + 1, 0.4); c.fillStyle = '#fbf5e3'; c.fill(); c.stroke();
      c.beginPath(); line(c, cx, cy, cx, cy - r * 0.75, seed + 2, 0.3); line(c, cx, cy, cx + r * 0.55, cy + r * 0.1, seed + 3, 0.3); c.stroke();
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; c.fillStyle = INK; c.fillRect(cx + Math.cos(a) * r * 0.85 - 1, cy + Math.sin(a) * r * 0.85 - 1, 2, 2); }
      return;
    }
    case 'mexico': {
      c.beginPath(); circle(c, cx, cy, Math.min(w, h) * 0.48, seed, 0.6); c.fillStyle = '#e8b08a'; c.fill(); c.stroke();
      c.beginPath(); circle(c, cx, cy, Math.min(w, h) * 0.34, seed + 1, 0.6); c.fillStyle = '#6cc3e8'; c.fill(); c.stroke();
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + hash(seed, k); c.beginPath(); c.arc(cx + Math.cos(a) * cs * 0.3, cy + Math.sin(a) * cs * 0.3, cs * 0.07, 0, 7); c.fill(); }
      c.beginPath(); circle(c, cx, cy, cs * 0.14, seed + 2, 0.4); c.fillStyle = '#d0d4dc'; c.fill(); c.stroke();
      return;
    }
    case 'oslo': {
      // a white roof that slopes down into the water, in long marble planes
      c.beginPath(); box(c, x + 2, y + 2, w - 4, h - 4, seed, 0.6); c.fillStyle = '#f4f5f2'; c.fill(); c.stroke();
      c.strokeStyle = 'rgba(43,42,53,.55)'; c.lineWidth = Math.max(1, cs * 0.04);
      c.beginPath();
      for (let k = 1; k < 7; k++) line(c, x + (w * k) / 7, y + 4, x + (w * k) / 7 - w * 0.12, y + h - 4, seed + k, 0.3);
      c.stroke();
      c.fillStyle = '#9fb4c2';
      c.beginPath(); box(c, x + w * 0.62, y + h * 0.12, w * 0.26, h * 0.34, seed + 9, 0.4); c.fill(); c.stroke();
      return;
    }
    case 'tokyo': {
      c.beginPath(); box(c, x + 2, y + 2, w - 4, h - 4, seed, 0.6); c.fillStyle = '#e9e2d0'; c.fill(); c.stroke();
      c.fillStyle = '#d93a2b';
      c.beginPath(); box(c, x + w * 0.1, cy - h * 0.32, w * 0.8, h * 0.14, seed + 1, 0.5); c.fill(); c.stroke();
      c.beginPath(); box(c, x + w * 0.16, cy - h * 0.06, w * 0.68, h * 0.1, seed + 2, 0.5); c.fill(); c.stroke();
      for (const px of [x + w * 0.26, x + w * 0.66]) { c.beginPath(); box(c, px, cy - h * 0.32, w * 0.08, h * 0.7, seed + px, 0.4); c.fill(); c.stroke(); }
      return;
    }
  }
}

/** Little roof doodles that say which city this is. */
export function roofProp(c: Ctx, city: string, x: number, y: number, cs: number, seed: number) {
  c.lineWidth = Math.max(1.2, cs * 0.06); c.strokeStyle = INK;
  switch (city) {
    case 'ny': // water tower
      c.fillStyle = 'rgba(43,42,53,.25)'; c.beginPath(); c.ellipse(x + cs * 0.1, y + cs * 0.12, cs * 0.3, cs * 0.26, 0, 0, 7); c.fill();
      c.beginPath(); circle(c, x, y, cs * 0.3, seed, 0.6); c.fillStyle = '#b07a4e'; c.fill(); c.stroke();
      c.beginPath(); circle(c, x - cs * 0.04, y - cs * 0.04, cs * 0.17, seed + 1, 0.6); c.fillStyle = '#8a5a38'; c.fill(); c.stroke();
      c.fillStyle = INK; c.beginPath(); c.arc(x - cs * 0.06, y - cs * 0.06, cs * 0.04, 0, 7); c.fill();
      return;
    case 'london': // chimney pots
      for (let k = 0; k < 3; k++) { c.beginPath(); box(c, x - cs * 0.3 + k * cs * 0.22, y - cs * 0.1, cs * 0.16, cs * 0.2, seed + k, 0.3); c.fillStyle = '#b5543c'; c.fill(); c.stroke(); }
      return;
    case 'bangkok': // potted plants
      c.beginPath(); box(c, x - cs * 0.14, y, cs * 0.28, cs * 0.22, seed, 0.3); c.fillStyle = '#c8673d'; c.fill(); c.stroke();
      c.fillStyle = '#5bb35b';
      for (let k = 0; k < 3; k++) { c.beginPath(); blob(c, [[x, y + cs * 0.02], [x + (k - 1) * cs * 0.3, y - cs * 0.3 + Math.abs(k - 1) * cs * 0.1], [x + (k - 1) * cs * 0.12, y - cs * 0.1]], seed + k, 0.4); c.fill(); c.stroke(); }
      return;
    case 'mexico': { // a washing line
      c.beginPath(); line(c, x - cs * 0.5, y, x + cs * 0.5, y, seed, 0.5); c.stroke();
      const cols = ['#ff6f91', '#ffd23f', '#4fc3f7', '#66bb6a'];
      for (let k = 0; k < 4; k++) { c.fillStyle = cols[k]; c.fillRect(x - cs * 0.42 + k * cs * 0.24, y, cs * 0.14, cs * 0.18); }
      return;
    }
    case 'oslo': // a chimney with snow on top
      c.beginPath(); box(c, x - cs * 0.12, y - cs * 0.12, cs * 0.24, cs * 0.24, seed, 0.3); c.fillStyle = '#a24a3c'; c.fill(); c.stroke();
      c.beginPath(); blob(c, [[x - cs * 0.2, y - cs * 0.1], [x, y - cs * 0.24], [x + cs * 0.22, y - cs * 0.08], [x, y - cs * 0.02]], seed + 1, 0.4);
      c.fillStyle = '#ffffff'; c.fill(); c.stroke();
      return;
    case 'tokyo': // air conditioner and a little neon sign
      c.beginPath(); box(c, x - cs * 0.25, y - cs * 0.15, cs * 0.3, cs * 0.3, seed, 0.4); c.fillStyle = '#e4e6ea'; c.fill(); c.stroke();
      c.beginPath(); circle(c, x - cs * 0.1, y, cs * 0.09, seed + 1, 0.4); c.stroke();
      c.fillStyle = hash(seed, 3) < 0.5 ? '#ff5fa2' : '#3fd4e0';
      c.beginPath(); box(c, x + cs * 0.12, y - cs * 0.12, cs * 0.16, cs * 0.28, seed + 2, 0.3); c.fill(); c.stroke();
      return;
  }
}
