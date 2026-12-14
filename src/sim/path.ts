export interface Pt { x: number; y: number }

/** A* over cells, 8 directions, no cutting building corners. Returns the cells after start, ending at goal. */
export function findPath(w: number, h: number, blocked: Uint8Array, start: number, goal: number): number[] | null {
  if (start === goal) return [goal];
  const n = w * h;
  const g = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const gx = goal % w, gy = (goal / w) | 0;
  const heur = (i: number) => {
    const dx = Math.abs((i % w) - gx), dy = Math.abs(((i / w) | 0) - gy);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
  };
  const open = [start];
  g[start] = 0;
  while (open.length) {
    let bi = 0, bf = Infinity;
    for (let k = 0; k < open.length; k++) {
      const f = g[open[k]] + heur(open[k]);
      if (f < bf) { bf = f; bi = k; }
    }
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w, cy = (cur / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (blocked[ni] || closed[ni]) continue;
      if (dx && dy && (blocked[cy * w + nx] || blocked[ny * w + cx])) continue;
      const ng = g[cur] + (dx && dy ? 1.414 : 1);
      if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; open.push(ni); }
    }
  }
  if (came[goal] < 0) return null;
  const out: number[] = [];
  for (let c = goal; c !== start; c = came[c]) out.push(c);
  return out.reverse();
}

/** Breadth-first search from start (through any cell) to the nearest cell that passes the test. */
export function nearest(w: number, h: number, start: number, ok: (i: number) => boolean): number {
  const seen = new Uint8Array(w * h);
  const q = [start];
  seen[start] = 1;
  for (let k = 0; k < q.length; k++) {
    const i = q[k];
    if (ok(i)) return i;
    const x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx]) continue;
      seen[ny * w + nx] = 1;
      q.push(ny * w + nx);
    }
  }
  return start;
}

/** True when a car of half-width 0.3 can drive straight from a to b without touching a blocked cell. */
function clear(w: number, h: number, blocked: Uint8Array, a: Pt, b: Pt): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < 1e-6) return true;
  const steps = Math.ceil(d / 0.15);
  const ox = (-(b.y - a.y) / d) * 0.3, oy = ((b.x - a.x) / d) * 0.3;
  for (let i = 0; i <= steps; i++) {
    const px = a.x + ((b.x - a.x) * i) / steps, py = a.y + ((b.y - a.y) * i) / steps;
    for (const k of [-1, 0, 1]) {
      const cx = Math.floor(px + ox * k), cy = Math.floor(py + oy * k);
      if (cx < 0 || cy < 0 || cx >= w || cy >= h || blocked[cy * w + cx]) return false;
    }
  }
  return true;
}

/** String-pulls a cell path into a few waypoints the car can steer between. */
export function smooth(w: number, h: number, blocked: Uint8Array, from: Pt, pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  let cur = from, i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !clear(w, h, blocked, cur, pts[j])) j--;
    out.push(pts[j]);
    cur = pts[j];
    i = j + 1;
  }
  return out;
}
