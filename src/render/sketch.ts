// Pencil-and-crayon helpers. Every wobble comes from a seeded hash, so a drawing holds still
// until its seed changes; changing the seed a few times a second gives the hand-drawn "boil".
export const INK = '#2b2a35';
/** Labels, numbers and anything the game itself says: rounded and tidy. */
export const UI = '"Fredoka Variable", "Fredoka", system-ui, sans-serif';
/** What people and cabs say: hand-lettered. */
export const HAND = '"Patrick Hand", "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", "Comic Neue", cursive';

export function hash(a: number, b = 0, c = 0): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const jit = (a: number, b = 0, c = 0) => hash(a, b, c) * 2 - 1;

/** A hand-drawn stroke: a slight bow, ends that overshoot a little. Adds to the current path. */
export function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, seed: number, amp = 1) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const over = Math.min(2.5, len * 0.05) * amp;
  const o0 = over * hash(seed, 4), o1 = over * hash(seed, 5);
  const a = jit(seed, 1) * amp * 0.8, b = jit(seed, 2) * amp * 0.8, bow = jit(seed, 3) * amp * Math.min(2.5, len * 0.025);
  const sx = x0 - ux * o0 + nx * a, sy = y0 - uy * o0 + ny * a;
  const ex = x1 + ux * o1 + nx * b, ey = y1 + uy * o1 + ny * b;
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo((sx + ex) / 2 + nx * bow, (sy + ey) / 2 + ny * bow, ex, ey);
}

/** Wobbly outline of a rectangle (four separate strokes, so corners cross like a sketch). */
export function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, amp = 1) {
  line(ctx, x, y, x + w, y, seed + 11, amp);
  line(ctx, x + w, y, x + w, y + h, seed + 23, amp);
  line(ctx, x + w, y + h, x, y + h, seed + 37, amp);
  line(ctx, x, y + h, x, y, seed + 53, amp);
}

/** A closed, slightly lumpy polygon for fills. */
export function blob(ctx: CanvasRenderingContext2D, pts: number[][], seed: number, amp = 1) {
  pts.forEach(([x, y], i) => {
    const px = x + jit(seed, i, 1) * amp, py = y + jit(seed, i, 2) * amp;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  });
  ctx.closePath();
}

export const box = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, amp = 1) =>
  blob(ctx, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], seed, amp);

/** A wobbly circle. */
export function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, seed: number, amp = 1) {
  const n = 9, pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + hash(seed, 9) * 0.6, rr = r * (1 + jit(seed, i, 3) * 0.07 * amp);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  ctx.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.closePath();
}

/** Crayon hatching inside a rectangle. */
export function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, gap: number, seed: number, color: string, width: number, slope = 1) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.beginPath();
  const span = w + h;
  for (let d = -h, k = 0; d < span; d += gap, k++) {
    const j = jit(seed, k) * gap * 0.25;
    line(ctx, x + d + j, y + h + 1, x + d + h * slope + j, y - 1, seed + k * 7, 0.6);
  }
  ctx.stroke();
  ctx.restore();
}

/** Paper grain: a tile of soft speckles and fibres, drawn once. */
export function grain(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const g = c.getContext('2d')!;
  const img = g.createImageData(192, 192);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = hash(i, 77) * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = hash(i, 91) < 0.5 ? 10 : 0;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(80,60,40,.06)'; g.lineWidth = 1;
  for (let k = 0; k < 40; k++) {
    const x = hash(k, 1) * 192, y = hash(k, 2) * 192, a = hash(k, 3) * Math.PI;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10); g.stroke();
  }
  return c;
}

/** A tile of crayon strokes in one colour, for filling owned land. */
export function crayon(color: string, wash: string, size = 28, slope = 1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = wash; g.fillRect(0, 0, size, size);
  g.strokeStyle = color; g.lineCap = 'round';
  for (let k = -2; k < 5; k++) {
    g.lineWidth = 2 + hash(k, 5) * 1.5;
    g.globalAlpha = 0.45 + hash(k, 6) * 0.35;
    const d = k * (size / 3) + jit(k, 7) * 2;
    g.beginPath();
    if (slope > 0) { g.moveTo(d, size); g.lineTo(d + size, 0); } else { g.moveTo(d, 0); g.lineTo(d + size, size); }
    g.stroke();
  }
  return c;
}
