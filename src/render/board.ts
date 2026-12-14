// The city itself, painted once per size into a few slightly different copies.
// Cycling the copies a few times a second makes the pencil lines "boil" like hand-drawn animation.
import { BRIDGE, BUILDING, LANDMARK, PARK, WATER, type CityMap } from '../sim/map';
import { landmark, roofProp } from './art';
import { box, circle, grain, hash, hatch, INK, jit, line, rect } from './sketch';

export interface Theme { paper: string; street: string; lane: string; walk: string; houses: string[]; park: string; tree: string; water: string }

export const THEMES: Record<string, Theme> = {
  ny: { paper: '#f6ecd6', street: '#d3cbbb', lane: '#fbf6ea', walk: '#ebe2cf', houses: ['#e07a5f', '#d9a26a', '#c96b4a', '#e3b778', '#a8b8c9', '#d58a7a'], park: '#a3d17b', tree: '#5c9e4a', water: '#8ec9e8' },
  bangkok: { paper: '#fbe6cf', street: '#dbc8b1', lane: '#fff7ea', walk: '#f3dcc3', houses: ['#f2a65a', '#6cc4a1', '#f7d06b', '#e86a7a', '#9cc8e8', '#f5ecd8'], park: '#9fd486', tree: '#4f9b54', water: '#7fc0c9' },
  london: { paper: '#efece3', street: '#cac6bf', lane: '#f8f6f0', walk: '#e2ded4', houses: ['#b86b52', '#c9b38f', '#8f9fae', '#a65a4a', '#d8cfb8', '#7d8a7a'], park: '#9cc985', tree: '#4d8a4a', water: '#7fa9c9' },
  mexico: { paper: '#fbe9e0', street: '#dccabf', lane: '#fff6f0', walk: '#f2ddd2', houses: ['#f48fb1', '#ffcc80', '#81d4fa', '#a5d6a7', '#ce93d8', '#ffab91', '#fff59d'], park: '#a8d98a', tree: '#5aa355', water: '#7fd0e8' },
  oslo: { paper: '#eef1f2', street: '#c9ccd0', lane: '#f8f9fa', walk: '#dde2e5', houses: ['#b8463a', '#e0b44c', '#f2efe6', '#5f7f99', '#c9d4c3', '#8a5a44'], park: '#9cc98a', tree: '#3f7a4e', water: '#6fa7c4' },
  tokyo: { paper: '#eef2ea', street: '#cbcdca', lane: '#f9faf7', walk: '#dfe4dc', houses: ['#e8e4da', '#b7c4d6', '#f2c6c2', '#cfd8c8', '#d9d2e9', '#a9b3bd'], park: '#a5d48c', tree: '#4f9152', water: '#8cc4d6' },
};

let grainTile: HTMLCanvasElement | null = null;

interface Block { x: number; y: number; w: number; h: number; tile: number; id: number }

/** Splits blocked tiles into rectangles (greedy: widest run, then as many rows as match). */
function blocks(m: CityMap): Block[] {
  const seen = new Uint8Array(m.w * m.h), out: Block[] = [];
  const same = (x: number, y: number, t: number) => x < m.w && y < m.h && !seen[y * m.w + x] && m.blocked[y * m.w + x] && m.tiles[y * m.w + x] === t;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const t = m.tiles[y * m.w + x];
    if (!same(x, y, t)) continue;
    let w = 1;
    while (same(x + w, y, t)) w++;
    let h = 1;
    while (y + h < m.h && Array.from({ length: w }, (_, k) => same(x + k, y + h, t)).every(Boolean)) h++;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) seen[yy * m.w + xx] = 1;
    out.push({ x, y, w, h, tile: t, id: out.length });
  }
  return out;
}

/** Paints the whole district at cs pixels per cell. variant changes only the wobble. */
export function paintCity(m: CityMap, cs: number, scale: number, variant: number): HTMLCanvasElement {
  const th = THEMES[m.id];
  const can = document.createElement('canvas');
  can.width = Math.ceil(m.w * cs * scale);
  can.height = Math.ceil(m.h * cs * scale);
  const c = can.getContext('2d')!;
  c.scale(scale, scale);
  c.lineJoin = 'round'; c.lineCap = 'round';
  const W = m.w * cs, H = m.h * cs, v = variant * 7919;
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && !m.blocked[y * m.w + x];

  // streets are the paper with a soft wash; blocks sit on top
  c.fillStyle = th.street; c.fillRect(0, 0, W, H);

  // centre lines on two-lane streets, and crossings with zebra stripes
  c.strokeStyle = th.lane; c.lineWidth = Math.max(1.5, cs * 0.08);
  c.beginPath();
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (!open(x, y) || m.cross[y * m.w + x]) continue;
    if (open(x + 1, y) && !open(x - 1, y) && !open(x + 2, y)) line(c, (x + 1) * cs, y * cs + cs * 0.25, (x + 1) * cs, y * cs + cs * 0.75, v + x * 31 + y, 0.5);
    if (open(x, y + 1) && !open(x, y - 1) && !open(x, y + 2)) line(c, x * cs + cs * 0.25, (y + 1) * cs, x * cs + cs * 0.75, (y + 1) * cs, v + x * 37 + y, 0.5);
  }
  c.stroke();
  c.fillStyle = 'rgba(255,255,255,.4)';
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (!m.cross[y * m.w + x]) continue;
    // stripes on the street cells that lead into this crossing
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!open(nx, ny) || m.cross[ny * m.w + nx]) continue;
      for (let k = 0; k < 3; k++) {
        if (dx) c.fillRect(nx * cs + (dx > 0 ? cs * 0.08 : cs * 0.62), ny * cs + cs * (0.12 + k * 0.28), cs * 0.3, cs * 0.14);
        else c.fillRect(nx * cs + cs * (0.12 + k * 0.28), ny * cs + (dy > 0 ? cs * 0.08 : cs * 0.62), cs * 0.14, cs * 0.3);
      }
    }
  }

  // bridges: planks and railings
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (m.tiles[y * m.w + x] !== BRIDGE) continue;
    c.fillStyle = '#c9a77c'; c.fillRect(x * cs, y * cs, cs + 0.5, cs + 0.5);
    c.strokeStyle = 'rgba(43,42,53,.35)'; c.lineWidth = 1;
    c.beginPath();
    const across = open(x, y - 1) || open(x, y + 1);
    for (let k = 1; k < 4; k++) across ? line(c, x * cs, y * cs + k * cs / 4, (x + 1) * cs, y * cs + k * cs / 4, v + x + k, 0.3) : line(c, x * cs + k * cs / 4, y * cs, x * cs + k * cs / 4, (y + 1) * cs, v + y + k, 0.3);
    c.stroke();
  }

  for (const b of blocks(m)) {
    const x = b.x * cs, y = b.y * cs, w = b.w * cs, h = b.h * cs, s = b.id * 101 + 7;
    c.lineWidth = Math.max(1.8, cs * 0.08); c.strokeStyle = INK;
    if (b.tile === WATER) {
      c.fillStyle = th.water; c.beginPath(); box(c, x - 1, y - 1, w + 2, h + 2, s + v, 0.5); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = Math.max(1.2, cs * 0.06);
      for (let k = 0; k < b.w * b.h / 3; k++) {
        const wx = x + hash(s, k, 1) * (w - cs), wy = y + hash(s, k, 2) * (h - cs * 0.4) + cs * 0.2;
        c.beginPath(); c.moveTo(wx, wy);
        c.quadraticCurveTo(wx + cs * 0.25, wy - cs * 0.18 + jit(v, k) , wx + cs * 0.5, wy); c.quadraticCurveTo(wx + cs * 0.75, wy + cs * 0.18, wx + cs, wy); c.stroke();
      }
      c.strokeStyle = INK; c.lineWidth = Math.max(1.8, cs * 0.08);
      c.beginPath(); line(c, x, y, x + w, y, s + v, 0.8); line(c, x, y + h, x + w, y + h, s + v + 1, 0.8); c.stroke();
      continue;
    }
    // sidewalk
    const sw = cs * 0.1;
    c.fillStyle = th.walk; c.beginPath(); box(c, x + sw * 0.3, y + sw * 0.3, w - sw * 0.6, h - sw * 0.6, s + v, 0.6); c.fill();
    const ix = x + cs * 0.22, iy = y + cs * 0.22, iw = w - cs * 0.44, ih = h - cs * 0.44;
    // shadow, as hatching down and to the right
    hatch(c, ix + cs * 0.14, iy + cs * 0.14, iw, ih, Math.max(3, cs * 0.14), s + v, 'rgba(43,42,53,.35)', Math.max(1, cs * 0.04));
    if (b.tile === PARK) {
      c.fillStyle = th.park; c.beginPath(); box(c, ix, iy, iw, ih, s + v, 0.8); c.fill();
      c.beginPath(); rect(c, ix, iy, iw, ih, s + v, 0.8); c.stroke();
      hatch(c, ix, iy, iw, ih, Math.max(4, cs * 0.3), s + 3 + v, 'rgba(70,130,60,.35)', Math.max(1, cs * 0.05), -1);
      const n = Math.max(2, Math.round((b.w * b.h) / 2.5));
      for (let k = 0; k < n; k++) {
        const tx = ix + cs * 0.4 + hash(s, k, 4) * (iw - cs * 0.8), ty = iy + cs * 0.4 + hash(s, k, 5) * (ih - cs * 0.8), r = cs * (0.32 + hash(s, k, 6) * 0.2);
        c.beginPath(); circle(c, tx, ty, r, s + k + v, 1); c.fillStyle = th.tree; c.fill(); c.stroke();
        c.beginPath(); circle(c, tx - r * 0.3, ty - r * 0.3, r * 0.35, s + k + 50 + v, 1); c.fillStyle = 'rgba(255,255,255,.25)'; c.fill();
      }
      continue;
    }
    if (b.tile === LANDMARK) { landmark(c, m.id, ix, iy, iw, ih, cs, s + v); continue; }
    if (b.tile === BUILDING) {
      // split a block into two or three buildings so streets look lived in
      const along = b.w >= b.h;
      const span = along ? b.w : b.h;
      const cuts: number[] = [0];
      let at = 0;
      while (at < span) { const piece = Math.max(1, Math.min(span - at, 1 + Math.floor(hash(s, at, 9) * 3))); at += piece; cuts.push(at); }
      for (let k = 0; k + 1 < cuts.length; k++) {
        const a = cuts[k], z = cuts[k + 1];
        const bx = along ? ix + (a / span) * iw : ix, by = along ? iy : iy + (a / span) * ih;
        const bw = along ? ((z - a) / span) * iw : iw, bh = along ? ih : ((z - a) / span) * ih;
        const col = th.houses[Math.floor(hash(s, k, 10) * th.houses.length)];
        c.fillStyle = col; c.beginPath(); box(c, bx, by, bw, bh, s + k + v, 0.6); c.fill();
        c.beginPath(); rect(c, bx, by, bw, bh, s + k * 13 + v, 0.7); c.stroke();
        // roof: a lighter inset and either windows or a prop
        c.fillStyle = 'rgba(255,255,255,.22)'; c.beginPath(); box(c, bx + cs * 0.14, by + cs * 0.14, bw - cs * 0.28, bh - cs * 0.28, s + k + 5 + v, 0.5); c.fill();
        if (hash(s, k, 11) < 0.45 && bw > cs * 0.7 && bh > cs * 0.7) roofProp(c, m.id, bx + bw / 2, by + bh / 2, cs, s + k + v);
        else {
          c.fillStyle = 'rgba(43,42,53,.28)';
          const nx = Math.max(1, Math.floor(bw / (cs * 0.55))), ny = Math.max(1, Math.floor(bh / (cs * 0.55)));
          for (let wy = 0; wy < ny; wy++) for (let wx = 0; wx < nx; wx++) {
            const px = bx + (wx + 0.5) * (bw / nx) - cs * 0.1, py = by + (wy + 0.5) * (bh / ny) - cs * 0.08;
            c.fillRect(px + jit(s, wx, wy) * 0.6, py, cs * 0.2, cs * 0.16);
          }
        }
      }
    }
  }

  // paper grain over everything
  grainTile ??= grain();
  c.fillStyle = c.createPattern(grainTile, 'repeat')!;
  c.fillRect(0, 0, W, H);
  // a pencil frame round the map
  c.strokeStyle = INK; c.lineWidth = Math.max(2, cs * 0.1);
  c.beginPath(); rect(c, 1, 1, W - 2, H - 2, 999 + v, 1.2); c.stroke();
  return can;
}
