// Draws a State every frame. Never changes it. Board space can be turned 90 degrees on tall screens;
// anything with text or people is drawn upright in screen space afterwards.
import B from '../balance.json';
import { impatience, rivalPos, type Cab, type Kind, type State } from '../sim/sim';
import { car, rider } from './art';
import { paintCity } from './board';
import { blob, box, circle, crayon, hatch, HAND, INK, jit, line, rect, UI } from './sketch';

type Pt = { x: number; y: number };
interface Floater { x: number; y: number; text: string; life: number; color: string; big?: boolean; wait: number; stack: number }
interface Bubble { x: number; y: number; text: string; life: number; follow?: number }
interface Bit { x: number; y: number; vx: number; vy: number; life: number; color: string; spin: number; size: number }
interface Puff { x: number; y: number; r: number; life: number }

export interface UiState {
  selected: number;
  slow: boolean;
  cursor: Pt | null;
  /** rider id → [start time, word] for the little call animation */
  calls: Map<number, { t: number; word: string }>;
  /** first-level help: a cab to pulse and a faint loop to copy */
  hint: { cab: number; pts: (Pt & { flag?: boolean })[]; pulse: boolean } | null;
  /** where each old taxi is about to drive, as a faint line ahead of it */
  forecast: Map<number, Pt[]>;
  /** cabs sitting idle while I do nothing: circles grow out of them until I tap one */
  nudge: number[];
}

const BOIL = 0.22; // seconds per wobble frame

export class View {
  cs = 10; ox = 0; oy = 0; time = 0; rot = false;
  /** slow motion, eased 0..1, and when it last began (for the ripple) */
  private slowK = 0; private slowAt = -9; private slowCab = -1;
  private bw = 1; private bh = 1; private dpr = 1; private mt = 0; private mb = 0;
  private layers: HTMLCanvasElement[] = [];
  private layerKey = '';
  private ownPat: CanvasPattern | null = null;
  private rivalPat: CanvasPattern | null = null;
  private floats: Floater[] = [];
  private bubbles: Bubble[] = [];
  private bits: Bit[] = [];
  private puffs: Puff[] = [];
  private bounce = new Map<number, number>();
  private lift = new Map<number, number>();
  private pulseCabs = new Set<number>();
  private appear = new Map<number, number>();
  private rivalAng = new Map<number, number>();
  private puffClock = new Map<number, number>();
  private shakeT = 0;
  /** prefers-reduced-motion: no shake, no confetti, no boil, no jitter */
  calm = false;

  constructor(private ctx: CanvasRenderingContext2D) {}

  layout(cw: number, ch: number, top: number, bottom: number, w: number, h: number, dpr: number) {
    const pad = 10, aw = cw - pad * 2, ah = ch - top - bottom - pad * 2;
    this.bw = w; this.bh = h; this.dpr = dpr; this.mt = top; this.mb = bottom;
    this.rot = ah > aw * 1.05;
    const sw = this.rot ? h : w, sh = this.rot ? w : h;
    this.cs = Math.max(4, Math.min(aw / sw, ah / sh));
    this.ox = Math.round((cw - this.cs * sw) / 2);
    this.oy = Math.round(top + pad + (ah - this.cs * sh) / 2);
  }

  toBoard(px: number, py: number): Pt {
    const u = (px - this.ox) / this.cs, v = (py - this.oy) / this.cs;
    return this.rot ? { x: v, y: this.bh - u } : { x: u, y: v };
  }

  /** "Up the screen", as a board-space direction (the board may be turned). */
  get up(): Pt { return this.rot ? { x: -1, y: 0 } : { x: 0, y: -1 }; }

  toScreen(x: number, y: number): Pt {
    return this.rot ? { x: this.ox + (this.bh - y) * this.cs, y: this.oy + x * this.cs } : { x: this.ox + x * this.cs, y: this.oy + y * this.cs };
  }

  reset() {
    this.floats = []; this.bubbles = []; this.bits = []; this.puffs = [];
    this.bounce.clear(); this.lift.clear(); this.appear.clear(); this.rivalAng.clear(); this.puffClock.clear();
  }

  // ---------- things the game tells the view about ----------

  /** Floating labels near the same spot queue up: each waits a beat and sits a line higher, so a big capture reads in order. */
  float(x: number, y: number, text: string, color = INK, big = false) {
    const near = this.floats.filter((f) => Math.hypot(f.x - x, f.y - y) < 2.5 && f.life > 0.4);
    const stack = near.length ? Math.max(...near.map((f) => f.stack)) + 1 : 0;
    this.floats.push({ x, y, text, life: big ? 1.8 : 1.3, color, big, wait: stack * 0.35, stack });
  }
  bubble(x: number, y: number, text: string, follow?: number) {
    this.bubbles = this.bubbles.filter((b) => b.follow === undefined || b.follow !== follow);
    this.bubbles.push({ x, y, text, life: 2.6, follow });
  }
  pop(id: number) { this.bounce.set(id, 0.5); }
  shake() { if (!this.calm) this.shakeT = 0.3; }

  captured(s: State, cells: number[], x: number, y: number) {
    const now = this.time;
    for (const i of cells) {
      const d = Math.hypot((i % s.w) + 0.5 - x, Math.floor(i / s.w) + 0.5 - y);
      this.appear.set(i, now + d * 0.022);
    }
    const n = Math.min(60, 12 + cells.length / 4);
    const cols = ['#f2bd56', '#ff6f91', '#4fc3f7', '#66bb6a', '#ffffff'];
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 7;
      if (!this.calm) this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, life: 0.9 + Math.random() * 0.6, color: cols[k % cols.length], spin: Math.random() * 6, size: 0.12 + Math.random() * 0.12 });
    }
  }

  // ---------- drawing ----------

  private ensureLayers(s: State) {
    const key = `${s.map.id}:${this.cs.toFixed(2)}:${this.dpr}`;
    if (key === this.layerKey) return;
    // keep the cached layers under ~2k pixels wide so the car's GPU stays happy
    const scale = Math.min(this.dpr, 2048 / (s.w * this.cs));
    this.layers = [0, 1, 2].map((v) => paintCity(s.map, this.cs, scale, v));
    this.layerKey = key;
    const g = this.ctx;
    this.ownPat = g.createPattern(crayon('#e3a23a', 'rgba(242,189,86,.5)', Math.max(16, Math.round(this.cs * 0.9))), 'repeat');
    this.rivalPat = g.createPattern(crayon('#5d6f99', 'rgba(110,128,170,.32)', Math.max(16, Math.round(this.cs * 0.9)), -1), 'repeat');
  }

  draw(s: State, ui: UiState, dt: number) {
    const { ctx, cs } = this;
    this.time += dt;
    this.ensureLayers(s);
    const frame = this.calm ? 0 : ((Math.floor(this.time / BOIL) % 3) + 3) % 3, seedF = frame * 977;
    const W = s.w * cs, H = s.h * cs;
    const now = this.time;

    ctx.save();
    if (this.shakeT > 0) { this.shakeT -= dt; ctx.translate(jit(Math.floor(now * 60), 1) * 4 * this.shakeT / 0.3, jit(Math.floor(now * 60), 2) * 4 * this.shakeT / 0.3); }
    ctx.translate(this.ox, this.oy);
    if (this.rot) { ctx.translate(s.h * cs, 0); ctx.rotate(Math.PI / 2); }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // slow motion: the street drains of colour while my own cars and flags stay bright
    const real = ui.slow ? dt / 0.5 : dt; // draw time runs at half speed in slow motion; the effect eases in real time
    if (ui.slow && this.slowK === 0) { this.slowAt = now; this.slowCab = ui.selected; }
    this.slowK = Math.max(0, Math.min(1, this.slowK + (ui.slow ? real / 1.1 : -real / 0.9) * (this.calm ? 99 : 1))); // same ramps as the clock
    const sk = this.slowK * this.slowK * (3 - 2 * this.slowK);
    if (sk > 0) ctx.filter = `saturate(${(1 - 0.7 * sk).toFixed(2)}) brightness(${(1 - 0.06 * sk).toFixed(2)})`;

    // a paper shadow under the map, then the painted city
    ctx.fillStyle = 'rgba(43,42,53,.25)'; ctx.fillRect(6, 8, W, H);
    ctx.drawImage(this.layers[frame], 0, 0, W, H);

    // rival land, then mine: crayon fills with a pencil edge
    this.landFill(s, s.rivalLand, this.rivalPat, now, false);
    this.landFill(s, s.owned, this.ownPat, now, true);
    this.landEdge(s, s.rivalLand, '#4a5a80', seedF + 5);
    this.landEdge(s, s.owned, INK, seedF);
    // tram rails: sleepers and two steel lines along each tram's route, so its whole path is readable before it arrives
    for (const r of s.rivals) {
      if (r.kind !== 'tram' || r.route.length < 2) continue;
      ctx.save(); ctx.lineCap = 'butt';
      for (let k = 0; k + 1 < r.route.length; k++) {
        const [ax, ay] = r.route[k], [bx, by] = r.route[k + 1];
        const x0 = (ax + 0.5) * cs, y0 = (ay + 0.5) * cs, x1 = (bx + 0.5) * cs, y1 = (by + 0.5) * cs;
        const len = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / len, uy = (y1 - y0) / len, px = -uy, py = ux;
        ctx.strokeStyle = '#8a7a66'; ctx.lineWidth = Math.max(2, cs * 0.09);
        ctx.beginPath();
        for (let d = 0; d <= len; d += cs * 0.4) { const cx = x0 + ux * d, cy = y0 + uy * d; ctx.moveTo(cx + px * cs * 0.3, cy + py * cs * 0.3); ctx.lineTo(cx - px * cs * 0.3, cy - py * cs * 0.3); }
        ctx.stroke();
        ctx.strokeStyle = '#5b6470'; ctx.lineWidth = Math.max(1.5, cs * 0.06);
        ctx.beginPath();
        for (const o of [0.2, -0.2]) { ctx.moveTo(x0 + px * cs * o, y0 + py * cs * o); ctx.lineTo(x1 + px * cs * o, y1 + py * cs * o); }
        ctx.stroke();
      }
      ctx.restore();
    }
    // cells that just flipped flash white as the wave passes
    // grouped into a few brightness steps, each filled as one path, so neighbouring cells never show seams
    const flash: Path2D[] = [];
    for (const [i, t] of this.appear) {
      const age = now - t;
      if (age > 0.35) { this.appear.delete(i); continue; }
      if (age < 0) continue;
      const k = Math.min(4, Math.floor((age / 0.35) * 5));
      (flash[k] ??= new Path2D()).rect((i % s.w) * cs, Math.floor(i / s.w) * cs, cs, cs);
    }
    flash.forEach((p, k) => { if (p) { ctx.fillStyle = `rgba(255,255,255,${0.8 * (1 - (k + 0.5) / 5)})`; ctx.fill(p); } });

    // open trails: a cream ribbon with a pencil edge and a dashed centre
    for (const c of s.cabs) {
      if (!c.trail.length) continue;
      const pts = c.trail.map((i) => [((i % s.w) + 0.5) * cs, (Math.floor(i / s.w) + 0.5) * cs]);
      pts.push([c.x * cs, c.y * cs]);
      const path = (wob: number) => {
        ctx.beginPath();
        pts.forEach(([x, y], k) => {
          const px = x + jit(k, c.id, seedF) * wob, py = y + jit(k, c.id + 9, seedF) * wob;
          if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        });
      };
      ctx.lineWidth = cs * 0.62; ctx.strokeStyle = INK; path(0.8); ctx.stroke();
      ctx.lineWidth = cs * 0.44; ctx.strokeStyle = '#fff1c2'; path(0.5); ctx.stroke();
      ctx.lineWidth = Math.max(1.2, cs * 0.06); ctx.strokeStyle = '#d99a2b'; ctx.setLineDash([cs * 0.25, cs * 0.22]); path(0.3); ctx.stroke(); ctx.setLineDash([]);
    }
    // the old taxis' open trails: their blue, thinner, so a glance tells mine from theirs. Touch one to snap it.
    for (const r of s.rivals) {
      if (!r.trail.length) continue;
      const p = rivalPos(r);
      const pts = r.trail.map((i) => [((i % s.w) + 0.5) * cs, (Math.floor(i / s.w) + 0.5) * cs]);
      pts.push([p.x * cs, p.y * cs]);
      const path = (wob: number) => {
        ctx.beginPath();
        pts.forEach(([x, y], k) => { const px = x + jit(k, r.id, seedF) * wob, py = y + jit(k, r.id + 9, seedF) * wob; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      };
      ctx.lineWidth = cs * 0.46; ctx.strokeStyle = '#4a5a80'; path(0.8); ctx.stroke();
      ctx.lineWidth = cs * 0.3; ctx.strokeStyle = '#d6ddef'; path(0.5); ctx.stroke();
      ctx.lineWidth = Math.max(1.2, cs * 0.06); ctx.strokeStyle = '#4a5a80'; ctx.setLineDash([cs * 0.12, cs * 0.18]); path(0.3); ctx.stroke(); ctx.setLineDash([]);
    }

    // where the old taxis are heading: a faint line that fades out ahead of each, plain to read in slow motion
    ctx.lineWidth = Math.max(2, cs * 0.12); ctx.setLineDash([cs * 0.3, cs * 0.25]);
    for (const r of s.rivals) {
      const ahead = ui.forecast.get(r.id);
      if (!ahead || ahead.length < 2) continue;
      const p = rivalPos(r), n = ahead.length;
      for (let k = 0; k < n; k++) {
        const a = k ? ahead[k - 1] : p, b = ahead[k];
        ctx.strokeStyle = `rgba(43,42,53,${((0.22 + 0.3 * sk) * (1 - k / n)).toFixed(3)})`;
        ctx.beginPath(); ctx.moveTo(a.x * cs, a.y * cs); ctx.lineTo(b.x * cs, b.y * cs); ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    // planned routes: a dotted pencil line
    for (const c of s.cabs) {
      if (!c.path.length) continue;
      ctx.lineWidth = Math.max(2, cs * 0.1);
      const ink = c.id === ui.selected ? INK : 'rgba(43,42,53,.55)';
      let px = c.x, py = c.y;
      for (const p of c.path) {
        ctx.beginPath(); ctx.moveTo(px * cs, py * cs);
        if (p.fly) { // a hop: a solid blue arc bowing up the screen, crossed at take-off and landing
          const d = Math.hypot(p.x - px, p.y - py), u = this.up;
          const mx = (px + p.x) / 2 + u.x * d * 0.25, my = (py + p.y) / 2 + u.y * d * 0.25;
          ctx.setLineDash([]); ctx.strokeStyle = '#3d7fc4'; ctx.lineWidth = Math.max(3, cs * 0.14);
          ctx.quadraticCurveTo(mx * cs, my * cs, p.x * cs, p.y * cs); ctx.stroke();
          ctx.lineWidth = Math.max(2, cs * 0.1);
          for (const [qx, qy] of [[px, py], [p.x, p.y]]) {
            const k = cs * 0.22;
            ctx.beginPath(); ctx.moveTo(qx * cs - k, qy * cs - k); ctx.lineTo(qx * cs + k, qy * cs + k); ctx.moveTo(qx * cs + k, qy * cs - k); ctx.lineTo(qx * cs - k, qy * cs + k); ctx.stroke();
          }
        } else {
          ctx.setLineDash([cs * 0.08, cs * 0.22]); ctx.strokeStyle = ink;
          ctx.lineTo(p.x * cs, p.y * cs); ctx.stroke();
        }
        px = p.x; py = p.y;
      }
      ctx.setLineDash([]);
      ctx.setLineDash([]);
    }

    // first-level help: a faint pencil loop to copy
    if (ui.hint && ui.selected < 0) {
      const c = s.cabs.find((k) => k.id === ui.hint!.cab);
      if (c && ui.hint.pts.length) {
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(now * 3) * 0.15;
        ctx.strokeStyle = '#2bb6a6'; ctx.lineWidth = Math.max(3, cs * 0.16); ctx.setLineDash([cs * 0.3, cs * 0.25]);
        ctx.beginPath(); ctx.moveTo(c.x * cs, c.y * cs);
        for (const p of ui.hint.pts) ctx.lineTo(p.x * cs, p.y * cs);
        ctx.stroke(); ctx.setLineDash([]);
        for (const p of ui.hint.pts) if (p.flag) { ctx.beginPath(); circle(ctx, p.x * cs, p.y * cs, cs * 0.25, 5, 0.5); ctx.stroke(); }
        ctx.restore();
      }
    }

    // a black cab's quarry: a red crosshair on the cab of mine it is driving at (only when it is within 10 streets)
    const hunted = new Set<Cab>();
    for (const r of s.rivals) {
      if (r.kind !== 'black') continue;
      let best = Infinity, q: Cab | null = null;
      for (const c of s.cabs) {
        if (s.owned[c.cell]) continue;
        const d = Math.abs(r.x - c.x) + Math.abs(r.y - c.y);
        if (d < best) { best = d; q = c; }
      }
      if (q && best <= 10) hunted.add(q);
    }
    if (hunted.size) {
      ctx.save(); ctx.strokeStyle = '#d23a2f'; ctx.lineWidth = Math.max(2, cs * 0.08);
      for (const q of hunted) {
        const x = q.x * cs, y = q.y * cs, R = cs * 0.95, spin = this.calm ? 0 : now * 1.5;
        ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
        for (let k = 0; k < 4; k++) {
          const a = spin + k * Math.PI / 2;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * R * 0.7, y + Math.sin(a) * R * 0.7); ctx.lineTo(x + Math.cos(a) * R * 1.3, y + Math.sin(a) * R * 1.3); ctx.stroke();
        }
      }
      ctx.restore();
    }

    // tuk-tuks stop where they turn: a rider on a crossing gets ink corner brackets
    if (s.rivals.some((r) => r.kind === 'tuktuk')) {
      // on a phone a cell is ~17 px, so the frame grows to stay apart from the rider
      const small = cs < 26, F = small ? cs * 1.5 : cs, k = F * (small ? 0.4 : 0.3);
      ctx.save(); ctx.lineWidth = Math.max(2.5, cs * 0.08); ctx.strokeStyle = INK;
      for (const q of s.riders) {
        if (!s.map.cross[q.cell]) continue;
        const x = (q.cell % s.w + 0.5) * cs - F / 2, y = (Math.floor(q.cell / s.w) + 0.5) * cs - F / 2;
        for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + F, y, -1, 1], [x, y + F, 1, -1], [x + F, y + F, -1, -1]]) {
          ctx.beginPath(); ctx.moveTo(cx + sx * k, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * k); ctx.stroke();
        }
      }
      ctx.restore();
    }

    // exhaust puffs behind the old taxis
    for (const r of s.rivals) {
      const k = (this.puffClock.get(r.id) ?? 0) + dt;
      if (k > 0.28 && r.wait <= 0 && r.kind !== 'tram') { // trams are electric
        const p = rivalPos(r), a = this.rivalAng.get(r.id) ?? 0;
        this.puffs.push({ x: p.x - Math.cos(a) * 0.55, y: p.y - Math.sin(a) * 0.55, r: 0.12, life: 0.7 });
        this.puffClock.set(r.id, 0);
      } else this.puffClock.set(r.id, k);
    }
    this.puffs = this.puffs.filter((p) => (p.life -= dt) > 0);
    for (const p of this.puffs) {
      p.r += dt * 0.35;
      ctx.globalAlpha = p.life * 0.7;
      ctx.fillStyle = '#e9e6df'; ctx.strokeStyle = 'rgba(43,42,53,.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); circle(ctx, p.x * cs, p.y * cs, p.r * cs, Math.floor(p.x * 100) + seedF, 1); ctx.fill(); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // the old taxis
    for (const r of s.rivals) {
      const p = rivalPos(r), want = [0, Math.PI / 2, Math.PI, -Math.PI / 2][r.dir];
      let a = this.rivalAng.get(r.id) ?? want;
      // a tram has a cab at both ends: it never turns round, it just drives back
      if (r.kind === 'tram') a = r.dir % 2 === 0 ? 0 : Math.PI / 2;
      else a += Math.atan2(Math.sin(want - a), Math.cos(want - a)) * Math.min(1, dt * 14);
      this.rivalAng.set(r.id, a);
      const bob = r.wait > 0 ? Math.sin(now * 10) * 0.04 : Math.sin(now * 18 + r.id) * 0.02;
      this.carAt(r.kind, p.x * cs, p.y * cs, a, 1 + bob, r.id * 31 + seedF);
    }

    ctx.filter = 'none';
    if (sk > 0) {
      // a ripple of slowed time rolls out from the cab I picked
      const age = now - this.slowAt, c = s.cabs.find((k) => k.id === this.slowCab);
      // viewfinder corners close in on the board, like a camera that just went to slow motion
      const L = cs * 2.2, g = cs * (0.25 + (1 - sk) * 1.5);
      ctx.strokeStyle = `rgba(43,42,53,${(0.9 * sk).toFixed(2)})`; ctx.lineWidth = Math.max(3, cs * 0.18); ctx.lineCap = 'butt';
      for (const [x, y, sx, sy] of [[g, g, 1, 1], [W - g, g, -1, 1], [g, H - g, 1, -1], [W - g, H - g, -1, -1]]) {
        ctx.beginPath(); ctx.moveTo(x + sx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * L); ctx.stroke();
      }
      ctx.lineCap = 'round';
      if (c && age < 0.45 && !this.calm) {
        const k = age / 0.45, R = cs * (1 + k * 16);
        ctx.strokeStyle = `rgba(255,255,255,${(0.9 * (1 - k)).toFixed(2)})`; ctx.lineWidth = Math.max(3, cs * 0.3) * (1 - k);
        ctx.beginPath(); ctx.arc(c.x * cs, c.y * cs, R, 0, 7); ctx.stroke();
        ctx.strokeStyle = `rgba(43,42,53,${(0.5 * (1 - k)).toFixed(2)})`; ctx.lineWidth = Math.max(1.5, cs * 0.08);
        ctx.beginPath(); ctx.arc(c.x * cs, c.y * cs, R + cs * 0.25, 0, 7); ctx.stroke();
      }
    }

    // my cabs
    this.pulseCabs = new Set(ui.nudge);
    if (ui.hint?.pulse) this.pulseCabs.add(ui.hint.cab);
    for (const c of s.cabs) this.cab(c, ui.selected === c.id, seedF, now, dt);

    // confetti
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    for (const b of this.bits) {
      b.vy += 14 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= 0.97;
      ctx.save(); ctx.translate(b.x * cs, b.y * cs); ctx.rotate(b.spin * b.life * 4);
      ctx.fillStyle = b.color; ctx.globalAlpha = Math.min(1, b.life * 2);
      ctx.fillRect(-b.size * cs / 2, -b.size * cs / 4, b.size * cs, b.size * cs / 2);
      ctx.restore();
    }
    ctx.restore();

    // ---------- upright, in screen space ----------
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    this.riders(s, ui, seedF, now);
    this.flags(s, ui, seedF);
    for (const c of s.cabs) this.battery(c, seedF);
    if (ui.cursor) this.cursor(ui.cursor, seedF, now);
    this.speech(s, dt);
    this.floaters(dt);
    ctx.restore();
  }

  private landFill(s: State, land: Uint8Array, pat: CanvasPattern | null, now: number, mine: boolean) {
    const { ctx, cs } = this;
    if (!pat) return;
    ctx.beginPath();
    for (let i = 0; i < land.length; i++) {
      if (!land[i]) continue;
      if (mine) { const t = this.appear.get(i); if (t !== undefined && t > now) continue; }
      ctx.rect((i % s.w) * cs, Math.floor(i / s.w) * cs, cs + 0.6, cs + 0.6);
    }
    ctx.fillStyle = pat;
    ctx.fill();
  }

  private landEdge(s: State, land: Uint8Array, color: string, seed: number) {
    const { ctx, cs } = this;
    const has = (x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h && land[y * s.w + x] === 1;
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2.2, cs * 0.13);
    ctx.beginPath();
    for (let i = 0; i < land.length; i++) {
      if (!land[i]) continue;
      const x = i % s.w, y = Math.floor(i / s.w), sd = i * 4 + seed;
      if (!has(x + 1, y)) line(ctx, (x + 1) * cs, y * cs, (x + 1) * cs, (y + 1) * cs, sd, 0.7);
      if (!has(x - 1, y)) line(ctx, x * cs, y * cs, x * cs, (y + 1) * cs, sd + 1, 0.7);
      if (!has(x, y + 1)) line(ctx, x * cs, (y + 1) * cs, (x + 1) * cs, (y + 1) * cs, sd + 2, 0.7);
      if (!has(x, y - 1)) line(ctx, x * cs, y * cs, (x + 1) * cs, y * cs, sd + 3, 0.7);
    }
    ctx.stroke();
  }

  private carAt(kind: Kind | 'cab' | 'roadster', x: number, y: number, a: number, sc: number, seed: number, opts: { limp?: boolean; light?: boolean; lift?: number } = {}) {
    const { ctx, cs } = this;
    const lift = opts.lift ?? 0;
    if (lift > 0) { // in the air: a small shadow left on the ground, the car drawn up and bigger
      ctx.fillStyle = 'rgba(43,42,53,.22)';
      ctx.beginPath(); ctx.ellipse(x + cs * 0.15, y + cs * 0.2, cs * 0.45 * (1 - lift * 0.3), cs * 0.28 * (1 - lift * 0.3), a, 0, 7); ctx.fill();
      x += this.up.x * cs * 0.7 * lift; y += this.up.y * cs * 0.7 * lift; sc *= 1 + lift * 0.3;
    }
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a); ctx.scale(sc, 1 / Math.max(0.85, sc));
    if (!lift) { ctx.fillStyle = 'rgba(43,42,53,.2)'; ctx.beginPath(); ctx.ellipse(cs * 0.06, cs * 0.1, cs * 0.52, cs * 0.34, 0, 0, 7); ctx.fill(); }
    car(ctx, kind, cs, seed, opts);
    ctx.restore();
  }

  private cab(c: Cab, sel: boolean, seedF: number, now: number, dt: number) {
    const { ctx, cs } = this;
    let b = this.bounce.get(c.id) ?? 0;
    if (b > 0) { b -= dt; this.bounce.set(c.id, b); }
    const sc = 1 + Math.max(0, b) * Math.sin(b * 28) * 0.5;
    const x = c.x * cs, y = c.y * cs;
    if (this.pulseCabs.has(c.id)) { // "tap me": circles that keep growing out of the cab
      for (const off of [0, 0.5]) {
        const k = (now * 0.9 + off) % 1;
        ctx.strokeStyle = `rgba(43,182,166,${(1 - k).toFixed(2)})`; ctx.lineWidth = Math.max(3, cs * 0.14);
        ctx.beginPath(); ctx.ellipse(x, y, cs * (0.8 + k * 1.4), cs * (0.8 + k * 1.4), 0, 0, 7); ctx.stroke();
      }
    }
    ctx.strokeStyle = '#2bb6a6'; ctx.lineWidth = Math.max(2.5, cs * 0.11); // mine: a teal ring under each of my cars
    ctx.beginPath(); ctx.ellipse(x, y, cs * 0.72, cs * 0.72, 0, 0, 7); ctx.stroke();
    if (sel) {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(3, cs * 0.14);
      ctx.beginPath(); circle(ctx, x, y, cs * (0.95 + Math.sin(now * 9) * 0.08), seedF + c.id, 1.4); ctx.stroke();
      ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1.5, cs * 0.06);
      ctx.beginPath(); circle(ctx, x, y, cs * (1.05 + Math.sin(now * 9) * 0.08), seedF + c.id + 3, 1.4); ctx.stroke();
    }
    // ease the lift in and out so take-off and landing read as a hop
    let lift = this.lift.get(c.id) ?? 0;
    lift += (c.air ? 1 : -1) * dt * 4; lift = Math.max(0, Math.min(1, lift));
    this.lift.set(c.id, lift);
    const bob = lift ? Math.sin(now * 8) * 0.06 * lift : 0;
    this.carAt(c.roadster ? 'roadster' : 'cab', x, y, c.heading, sc, c.id * 17 + seedF, { limp: c.limp, light: sel, lift: lift + bob });
    if (c.limp) { // a little spiral of smoke: this one is hurt and going home
      for (let k = 0; k < 2; k++) {
        const t = (now * 0.8 + k * 0.5) % 1, sx = x + this.up.x * cs * (0.4 + t * 0.8), sy = y + this.up.y * cs * (0.4 + t * 0.8);
        ctx.globalAlpha = 1 - t; ctx.fillStyle = '#8d8a93'; ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
        ctx.beginPath(); circle(ctx, sx, sy, cs * (0.12 + t * 0.2), k + seedF, 1); ctx.fill(); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  private riders(s: State, ui: UiState, seedF: number, now: number) {
    const { ctx, cs } = this;
    for (const r of s.riders) {
      const p = this.toScreen((r.cell % s.w) + 0.5, Math.floor(r.cell / s.w) + 0.55);
      const call = ui.calls.get(r.id);
      const age = call ? now - call.t : 9;
      const wave = age >= 0 && age < 0.7 ? Math.sin((age / 0.7) * Math.PI) : 0;
      const rs = Math.max(cs * 0.95, 17); // riders stay findable on a phone
      const hop = this.calm ? 0 : wave * rs * 0.12;
      // patience ring under their feet, emptying from green to red; the last fifth shakes and shows a red "!"
      const imp = impatience(s, r);
      const shake = imp >= 0.8 && !this.calm ? Math.sin(now * 40 + r.id) * rs * 0.06 : 0;
      const ry = rs * 0.24, rx = rs * 0.5;
      ctx.lineWidth = Math.max(3, rs * 0.16);
      ctx.strokeStyle = 'rgba(43,42,53,.25)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y + rs * 0.22, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = imp < 0.5 ? '#3d7fc4' : imp < 0.8 ? '#f0a531' : '#e2453a';
      ctx.setLineDash(imp >= 0.5 && imp < 0.8 ? [rs * 0.12, rs * 0.09] : []);
      ctx.beginPath(); ctx.ellipse(p.x, p.y + rs * 0.22, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - imp)); ctx.stroke(); ctx.setLineDash([]);
      rider(ctx, r.id, p.x + shake, p.y - hop, rs, wave, r.id * 13 + seedF);
      if (imp >= 0.8 && !(call && age >= 0 && age < 0.75)) {
        const fs = Math.max(16, rs * 0.7), y = p.y - rs * 1.05 - Math.abs(Math.sin(now * 6)) * rs * 0.12;
        ctx.font = `700 ${fs}px ${UI}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = '#fffdf6'; ctx.strokeText('!', p.x, y);
        ctx.fillStyle = '#e2453a'; ctx.fillText('!', p.x, y);
      }
      if (call && age >= 0 && age < 0.75) {
        const k = Math.min(1, age / 0.08), fs = Math.max(14, rs * 0.5);
        ctx.font = `400 ${fs}px ${HAND}`;
        const text = call.word, tw = ctx.measureText(text).width + fs * 0.7, th = fs * 1.35;
        const bx = Math.min(innerWidth - tw / 2 - 4, p.x + rs * 0.35), by = Math.max(this.oy + th / 2 + 2, p.y - rs * 1.25);
        ctx.save(); ctx.translate(bx, by); ctx.scale(k, k);
        ctx.fillStyle = '#fffdf6'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
        ctx.beginPath(); blob(ctx, [[-tw / 2, -th / 2], [tw / 2, -th / 2], [tw / 2, th / 2], [-tw / 2 + fs * 0.6, th / 2], [-tw / 2 + fs * 0.1, th / 2 + fs * 0.5], [-tw / 2 + fs * 0.25, th / 2], [-tw / 2, th / 2]], r.id + seedF, 1);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, 0, 1);
        ctx.restore();
      }
    }
  }

  private flags(s: State, ui: UiState, seedF: number) {
    const { ctx, cs } = this;
    for (const c of s.cabs) {
      let n = 0;
      for (const p of c.path) {
        if (!p.flag) continue;
        n++;
        const q = this.toScreen(p.x, p.y), sel = c.id === ui.selected, f = Math.max(cs * 1.3, 22);
        ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, f * 0.08);
        ctx.beginPath(); line(ctx, q.x, q.y + f * 0.1, q.x, q.y - f * 0.85, seedF + n, 0.5); ctx.stroke();
        ctx.fillStyle = c.limp ? '#e2453a' : p.fly ? '#3d7fc4' : sel ? '#2bb6a6' : '#9ad8cf';
        ctx.beginPath(); blob(ctx, [[q.x, q.y - f * 0.85], [q.x + f * 0.55, q.y - f * 0.68], [q.x, q.y - f * 0.48]], seedF + n + c.id, 0.8);
        ctx.fill(); ctx.stroke();
        // the number sits on a cream tag at the foot of the pole
        const fs = Math.max(12, f * 0.32), tw = fs * 1.15;
        ctx.fillStyle = '#fffdf6'; ctx.lineWidth = 1.8;
        ctx.beginPath(); box(ctx, q.x - tw / 2, q.y - tw * 0.2, tw, tw, seedF + n, 0.5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK; ctx.font = `600 ${fs}px ${UI}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n), q.x, q.y + tw * 0.3);
      }
    }
  }

  private battery(c: Cab, seedF: number) {
    const { ctx, cs } = this, q = this.toScreen(c.x, c.y);
    const bw = cs * 1.1, bh = Math.max(5, cs * 0.2), bx = q.x - bw / 2, by = q.y - cs * 1.0;
    ctx.fillStyle = '#fffdf6'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = c.battery > 50 ? '#3fae5a' : c.battery > 25 ? '#f0a531' : '#e2453a';
    ctx.fillRect(bx, by, (bw * Math.max(0, c.battery)) / B.cab.battery, bh);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); rect(ctx, bx, by, bw, bh, c.id + seedF, 0.4); ctx.stroke();
    if (c.roadster && c.hops > 0) { // hops left, on a blue tag beside the battery
      const fs = Math.max(11, cs * 0.34), tw = fs * 1.9, th = fs * 1.25, tx = bx + bw + 3, ty = by + bh / 2 - th / 2;
      ctx.fillStyle = '#3d7fc4'; ctx.fillRect(tx, ty, tw, th);
      ctx.beginPath(); rect(ctx, tx, ty, tw, th, c.id + seedF + 5, 0.3); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = `600 ${fs}px ${UI}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`x${c.hops}`, tx + tw / 2, ty + th / 2 + 1);
    }
  }

  private cursor(p: Pt, seedF: number, now: number) {
    const { ctx, cs } = this, q = this.toScreen(p.x, p.y), r = cs * (0.55 + Math.sin(now * 6) * 0.05);
    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); circle(ctx, q.x, q.y, r, seedF + 41, 1);
    line(ctx, q.x - r * 1.5, q.y, q.x - r * 0.5, q.y, seedF + 1, 0.4); line(ctx, q.x + r * 0.5, q.y, q.x + r * 1.5, q.y, seedF + 2, 0.4);
    line(ctx, q.x, q.y - r * 1.5, q.x, q.y - r * 0.5, seedF + 3, 0.4); line(ctx, q.x, q.y + r * 0.5, q.x, q.y + r * 1.5, seedF + 4, 0.4);
    ctx.stroke();
  }

  private speech(s: State, dt: number) {
    const { ctx, cs } = this;
    this.bubbles = this.bubbles.filter((u) => (u.life -= dt) > 0);
    for (const u of this.bubbles) {
      const r = u.follow !== undefined ? s.rivals.find((k) => k.id === u.follow) : undefined;
      const at = r ? (() => { const p = rivalPos(r); return this.toScreen(p.x, p.y); })() : this.toScreen(u.x, u.y);
      const fs = Math.max(15, Math.min(26, cs * 0.58));
      ctx.font = `400 ${fs}px ${HAND}`;
      const tw = ctx.measureText(u.text).width + fs * 1.2, th = fs * 1.6;
      const above = at.y - cs * 1.5;
      const x = Math.min(innerWidth - tw / 2 - 6, Math.max(tw / 2 + 6, at.x)), y = above - th / 2 < this.oy ? at.y + cs * 1.6 : above;
      const k = Math.min(1, (2.6 - u.life) / 0.1), fade = Math.min(1, u.life / 0.3);
      ctx.save(); ctx.globalAlpha = fade; ctx.translate(x, y); ctx.scale(k, k);
      ctx.fillStyle = '#fffdf6'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
      const tx = Math.max(-tw / 2 + 8, Math.min(tw / 2 - 18, at.x - x));
      ctx.beginPath();
      blob(ctx, [[-tw / 2, -th / 2], [tw / 2, -th / 2], [tw / 2, th / 2], [tx + 14, th / 2], [tx + 2, th / 2 + cs * 0.45], [tx + 4, th / 2], [-tw / 2, th / 2]], Math.floor(u.x * 10), 1.2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(u.text, 0, 1);
      ctx.restore();
    }
  }

  private floaters(dt: number) {
    const { ctx, cs } = this;
    this.floats = this.floats.filter((f) => (f.wait > 0 ? ((f.wait -= dt), true) : (f.life -= dt) > 0));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const f of this.floats) {
      if (f.wait > 0) continue;
      const max = f.big ? 1.8 : 1.3, age = max - f.life;
      const at = this.toScreen(f.x, f.y), y = at.y - cs * 0.6 - age * cs * 1.2 - f.stack * Math.max(18, cs * 0.75);
      const sc = age < 0.12 ? 0.6 + age * 3.3 : 1;
      ctx.save(); ctx.translate(at.x, y); ctx.scale(sc, sc); ctx.globalAlpha = Math.min(1, f.life * 2);
      ctx.font = `600 ${Math.max(15, cs * (f.big ? 0.9 : 0.62))}px ${UI}`;
      ctx.lineWidth = 5; ctx.strokeStyle = '#fffdf6'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  /** A small car doodle for HUD icons and menus. */
  static icon(kind: Kind | 'cab' | 'roadster', size: number, seed = 1): HTMLCanvasElement {
    const c = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = Math.round(size * dpr);
    c.style.width = c.style.height = `${size}px`;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr); g.translate(size / 2, size / 2); g.rotate(-0.35);
    g.lineJoin = 'round'; g.lineCap = 'round';
    car(g, kind, size * (kind === 'tram' ? 0.5 : 0.8), seed); // a tram is two cars long
    return c;
  }
}

