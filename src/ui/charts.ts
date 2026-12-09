// Hand-drawn canvas charts in the game palette. No chart library.
import { fmt } from '../core/format';

export const CHART_COLORS = {
  gold: '#f2bd56',
  goldHot: '#ffd98a',
  teal: '#3fd8c9',
  tealDeep: '#1fb3a6',
  ink: '#a9b4d8',
  inkDim: 'rgba(169,180,216,0.35)',
  grid: 'rgba(143,240,230,0.07)',
  fleet: ['#f2bd56', '#3fd8c9', '#e9eef8', '#8f7cf7'],
};

function setup(cv: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

/** Monotone cubic (Fritsch–Carlson) path through points: smooth, no overshoot. */
function monotonePath(ctx: CanvasRenderingContext2D, xs: number[], ys: number[], move = true) {
  const n = xs.length;
  if (n === 0) return;
  if (move) ctx.moveTo(xs[0], ys[0]); else ctx.lineTo(xs[0], ys[0]);
  if (n === 1) return;
  const d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    ctx.bezierCurveTo(xs[i] + h, ys[i] + m[i] * h, xs[i + 1] - h, ys[i + 1] - m[i + 1] * h, xs[i + 1], ys[i + 1]);
  }
}

const fmtT = (s: number) => (s < 3600 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(1)}h`);

export interface LineOpts {
  color: string;
  log?: boolean;
  progress: number; // 0..1 draw-in
  yFormat?: (v: number) => string;
  label?: string;
}

/** Area line chart. series: [time, value][] */
export function drawLine(cv: HTMLCanvasElement, series: [number, number][], o: LineOpts) {
  const { ctx, w, h } = setup(cv);
  const pad = { l: 14, r: 56, t: 30, b: 26 };
  const fy = o.yFormat ?? fmt;
  if (o.label) {
    ctx.fillStyle = CHART_COLORS.ink;
    ctx.font = '600 12px var(--font, system-ui)';
    ctx.fillText(o.label.toUpperCase(), pad.l, 18);
  }
  if (series.length < 2) {
    ctx.fillStyle = CHART_COLORS.inkDim;
    ctx.font = '14px system-ui';
    ctx.fillText('Collecting data…', pad.l, h / 2);
    return;
  }
  const t0 = series[0][0], t1 = series[series.length - 1][0];
  const tv = (v: number) => (o.log ? Math.log10(Math.max(1, v)) : v);
  let vmin = o.log ? tv(Math.max(1, series[0][1])) : 0;
  let vmax = Math.max(...series.map((s) => tv(s[1])));
  if (vmax - vmin < 1e-6) vmax = vmin + 1;
  if (o.log) { vmin = Math.floor(vmin); vmax = Math.ceil(vmax); }
  const X = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (w - pad.l - pad.r);
  const Y = (v: number) => h - pad.b - ((tv(v) - vmin) / (vmax - vmin)) * (h - pad.t - pad.b);

  // grid + y labels
  ctx.strokeStyle = CHART_COLORS.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = CHART_COLORS.inkDim;
  ctx.font = '11px system-ui';
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const vv = vmin + ((vmax - vmin) * i) / ticks;
    const y = h - pad.b - ((vv - vmin) / (vmax - vmin)) * (h - pad.t - pad.b);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r + 6, y); ctx.stroke();
    ctx.fillText(fy(o.log ? Math.pow(10, vv) : vv), w - pad.r + 10, y + 4);
  }
  ctx.fillText(fmtT(t0), pad.l, h - 8);
  const endLabel = fmtT(t1);
  ctx.fillText(endLabel, w - pad.r - ctx.measureText(endLabel).width, h - 8);

  // draw-in clip
  const cut = pad.l + (w - pad.l - pad.r) * o.progress;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, cut + 2, h); ctx.clip();

  const xs = series.map((s) => X(s[0])), ys = series.map((s) => Y(s[1]));
  const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
  grad.addColorStop(0, hexA(o.color, 0.42));
  grad.addColorStop(1, hexA(o.color, 0));
  ctx.beginPath();
  monotonePath(ctx, xs, ys);
  ctx.lineTo(xs[xs.length - 1], h - pad.b);
  ctx.lineTo(xs[0], h - pad.b);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  monotonePath(ctx, xs, ys);
  ctx.strokeStyle = o.color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.shadowColor = o.color;
  ctx.shadowBlur = 14;
  ctx.stroke();
  ctx.restore();

  // head dot
  if (o.progress >= 0.999) {
    const x = xs[xs.length - 1], y = ys[ys.length - 1];
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fillStyle = hexA(o.color, 0.25); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
}

/** Stacked area of several series sharing time. values[k][i] for series k at point i. */
export function drawStacked(cv: HTMLCanvasElement, times: number[], values: number[][], colors: string[], progress: number, label: string) {
  const { ctx, w, h } = setup(cv);
  const pad = { l: 14, r: 56, t: 30, b: 26 };
  ctx.fillStyle = CHART_COLORS.ink;
  ctx.font = '600 12px system-ui';
  ctx.fillText(label.toUpperCase(), pad.l, 18);
  if (times.length < 2) return;
  const totals = times.map((_, i) => values.reduce((a, s) => a + s[i], 0));
  const vmax = Math.max(1, ...totals);
  const t0 = times[0], t1 = times[times.length - 1];
  const X = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (w - pad.l - pad.r);
  const Y = (v: number) => h - pad.b - (v / vmax) * (h - pad.t - pad.b);
  ctx.strokeStyle = CHART_COLORS.grid;
  ctx.fillStyle = CHART_COLORS.inkDim;
  ctx.font = '11px system-ui';
  for (let i = 0; i <= 4; i++) {
    const v = (vmax * i) / 4, y = Y(v);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r + 6, y); ctx.stroke();
    ctx.fillText(fmt(v), w - pad.r + 10, y + 4);
  }
  ctx.fillText(fmtT(t0), pad.l, h - 8);
  const el = fmtT(t1);
  ctx.fillText(el, w - pad.r - ctx.measureText(el).width, h - 8);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, pad.l + (w - pad.l - pad.r) * progress + 2, h); ctx.clip();
  const xs = times.map(X);
  const base = times.map(() => 0);
  values.forEach((s, k) => {
    const top = s.map((v, i) => base[i] + v);
    ctx.beginPath();
    monotonePath(ctx, xs, top.map(Y));
    const back = base.map(Y);
    for (let i = xs.length - 1; i >= 0; i--) ctx.lineTo(xs[i], back[i]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
    g.addColorStop(0, hexA(colors[k], 0.75));
    g.addColorStop(1, hexA(colors[k], 0.25));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.beginPath();
    monotonePath(ctx, xs, top.map(Y));
    ctx.strokeStyle = colors[k];
    ctx.lineWidth = 1.5;
    ctx.stroke();
    top.forEach((v, i) => (base[i] = v));
  });
  ctx.restore();
}

/** Donut with animated sweep. */
export function drawDonut(cv: HTMLCanvasElement, values: number[], colors: string[], progress: number, center: string, sub: string) {
  const { ctx, w, h } = setup(cv);
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.38, th = r * 0.24;
  ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(63,216,201,0.08)'; ctx.lineWidth = th; ctx.stroke();
  let a = -Math.PI / 2;
  const sweep = Math.PI * 2 * progress;
  values.forEach((v, i) => {
    if (v <= 0) return;
    const len = (v / total) * Math.PI * 2;
    const end = Math.min(a + len, -Math.PI / 2 + sweep);
    if (end > a) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, a + 0.025, Math.max(a + 0.026, end - 0.025));
      ctx.strokeStyle = colors[i];
      ctx.lineWidth = th;
      ctx.shadowColor = colors[i];
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    a += len;
  });
  ctx.fillStyle = '#eef2ff';
  ctx.font = '800 26px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(center, cx, cy + 6);
  ctx.fillStyle = CHART_COLORS.ink;
  ctx.font = '600 11px system-ui';
  ctx.fillText(sub.toUpperCase(), cx, cy + 26);
  ctx.textAlign = 'left';
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Ease a value 0..1 over time and call draw each frame while visible. */
export function animate(duration: number, draw: (p: number) => void): () => void {
  let raf = 0;
  const start = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / duration);
    draw(1 - Math.pow(1 - t, 3));
    if (t < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
