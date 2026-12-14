// Flat cartoon board: thick ink outlines, bouncy cars. Reads the State, never changes it.
import { BLOCK_H, BLOCK_W } from './sim/map';
import { rivalPos, type Cab, type State } from './sim/sim';

export const INK = '#23263a';
const STREET = '#6b7186';
const LANE = '#8a90a6';
const GOLD = '#f2bd56';
const TEAL = '#29b6a8';
const RED = '#ef5350';
const CAB = '#eef1f5';
const YELLOW = '#f7c531';
const BLOCKS = ['#ff8a65', '#ffd166', '#7aa2ff', '#b98cff', '#f4a6c8', '#80deea', '#ffb74d', '#aed581'];
const PEOPLE = ['#ff6f91', '#4fc3f7', '#9575cd', '#ffb300', '#66bb6a', '#ff7043'];

interface Floater { x: number; y: number; text: string; life: number; color: string }
interface Bubble { x: number; y: number; text: string; life: number }

export class View {
  cs = 10; ox = 0; oy = 0; time = 0;
  /** Portrait screens get the board turned 90 degrees so cells stay big. */
  rot = false;
  private bw = 1; private bh = 1;
  private floats: Floater[] = [];
  private bubbles: Bubble[] = [];
  private bounce = new Map<number, number>();
  private rivalAng = new Map<number, number>();

  constructor(private ctx: CanvasRenderingContext2D) {}

  layout(cw: number, ch: number, top: number, bottom: number, w: number, h: number) {
    const pad = 10, aw = cw - pad * 2, ah = ch - top - bottom - pad * 2;
    this.bw = w; this.bh = h;
    this.rot = ah > aw;
    const sw = this.rot ? h : w, sh = this.rot ? w : h;
    this.cs = Math.max(4, Math.min(aw / sw, ah / sh));
    this.ox = Math.round((cw - this.cs * sw) / 2);
    this.oy = Math.round(top + pad + (ah - this.cs * sh) / 2);
  }

  toBoard(px: number, py: number) {
    const u = (px - this.ox) / this.cs, v = (py - this.oy) / this.cs;
    return this.rot ? { x: v, y: this.bh - u } : { x: u, y: v };
  }

  toScreen(x: number, y: number) {
    return this.rot ? { x: this.ox + (this.bh - y) * this.cs, y: this.oy + x * this.cs } : { x: this.ox + x * this.cs, y: this.oy + y * this.cs };
  }

  reset() { this.floats = []; this.bubbles = []; this.bounce.clear(); this.rivalAng.clear(); }
  float(x: number, y: number, text: string, color = INK) { this.floats.push({ x, y, text, life: 1.4, color }); }
  bubble(x: number, y: number, text: string) { this.bubbles.push({ x, y, text, life: 2.4 }); }
  pop(id: number) { this.bounce.set(id, 0.5); }

  draw(s: State, selected: number, slow: boolean, dt: number) {
    const { ctx, cs, ox, oy } = this;
    this.time += dt;
    ctx.save();
    ctx.translate(ox, oy);
    if (this.rot) { ctx.translate(s.h * cs, 0); ctx.rotate(Math.PI / 2); }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // streets with lane marks
    ctx.fillStyle = STREET;
    ctx.fillRect(0, 0, s.w * cs, s.h * cs);
    ctx.strokeStyle = LANE; ctx.lineWidth = Math.max(1, cs * 0.08); ctx.setLineDash([cs * 0.5, cs * 0.5]);
    ctx.beginPath();
    for (let x = 1; x < s.w; x += BLOCK_W) { ctx.moveTo(x * cs, 0); ctx.lineTo(x * cs, s.h * cs); }
    for (let y = 1; y < s.h; y += BLOCK_H) { ctx.moveTo(0, y * cs); ctx.lineTo(s.w * cs, y * cs); }
    ctx.stroke(); ctx.setLineDash([]);

    // buildings, one per block
    let b = 0;
    for (let by = 2; by < s.h; by += BLOCK_H) for (let bx = 2; bx < s.w; bx += BLOCK_W) {
      const bw = Math.min(BLOCK_W - 2, s.w - bx), bh = Math.min(BLOCK_H - 2, s.h - by);
      const x = bx * cs + cs * 0.15, y = by * cs + cs * 0.15, ww = bw * cs - cs * 0.3, hh = bh * cs - cs * 0.3;
      const park = b % 9 === 4;
      ctx.fillStyle = park ? '#8bd450' : BLOCKS[(b * 5) % BLOCKS.length];
      ctx.fillRect(x, y, ww, hh);
      ctx.lineWidth = Math.max(2, cs * 0.14); ctx.strokeStyle = INK; ctx.strokeRect(x, y, ww, hh);
      if (park) {
        for (const [tx, ty] of [[0.25, 0.35], [0.6, 0.3], [0.45, 0.7], [0.8, 0.7]]) {
          ctx.beginPath(); ctx.arc(x + ww * tx, y + hh * ty, cs * 0.45, 0, 7); ctx.fillStyle = '#4c9a3c'; ctx.fill(); ctx.stroke();
        }
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        for (let wy = 0; wy < 2; wy++) for (let wx = 0; wx < 3; wx++) ctx.fillRect(x + cs * (0.45 + wx * 1.2), y + cs * (0.45 + wy * 1.1), cs * 0.6, cs * 0.5);
      }
      b++;
    }

    // my land
    ctx.fillStyle = 'rgba(242,189,86,.62)';
    for (let i = 0; i < s.owned.length; i++) if (s.owned[i]) ctx.fillRect((i % s.w) * cs, Math.floor(i / s.w) * cs, cs + 0.5, cs + 0.5);
    ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, cs * 0.18);
    ctx.beginPath();
    const own = (x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h && s.owned[y * s.w + x] === 1;
    for (let i = 0; i < s.owned.length; i++) {
      if (!s.owned[i]) continue;
      const x = i % s.w, y = Math.floor(i / s.w);
      if (!own(x + 1, y)) { ctx.moveTo((x + 1) * cs, y * cs); ctx.lineTo((x + 1) * cs, (y + 1) * cs); }
      if (!own(x - 1, y)) { ctx.moveTo(x * cs, y * cs); ctx.lineTo(x * cs, (y + 1) * cs); }
      if (!own(x, y + 1)) { ctx.moveTo(x * cs, (y + 1) * cs); ctx.lineTo((x + 1) * cs, (y + 1) * cs); }
      if (!own(x, y - 1)) { ctx.moveTo(x * cs, y * cs); ctx.lineTo((x + 1) * cs, y * cs); }
    }
    ctx.stroke();

    // open trails: a cream ribbon with an ink edge, ending at the car
    for (const c of s.cabs) {
      if (!c.trail.length) continue;
      const pts = c.trail.map((i) => [(i % s.w + 0.5) * cs, (Math.floor(i / s.w) + 0.5) * cs]);
      pts.push([c.x * cs, c.y * cs]);
      for (const [wid, col] of [[0.62, INK], [0.4, '#fff3c4']] as const) {
        ctx.lineWidth = cs * wid; ctx.strokeStyle = col;
        ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      }
    }

    // planned routes
    for (const c of s.cabs) {
      if (!c.path.length) continue;
      ctx.setLineDash([cs * 0.3, cs * 0.3]); ctx.lineWidth = Math.max(1.5, cs * 0.12);
      ctx.strokeStyle = c.id === selected ? '#fff' : 'rgba(255,255,255,.6)';
      ctx.beginPath(); ctx.moveTo(c.x * cs, c.y * cs); c.path.forEach((p) => ctx.lineTo(p.x * cs, p.y * cs)); ctx.stroke(); ctx.setLineDash([]);
    }

    // rivals
    for (const r of s.rivals) {
      const p = rivalPos(r), want = [0, Math.PI / 2, Math.PI, -Math.PI / 2][r.dir];
      let a = this.rivalAng.get(r.id) ?? want;
      a += Math.atan2(Math.sin(want - a), Math.cos(want - a)) * Math.min(1, dt * 14);
      this.rivalAng.set(r.id, a);
      this.yellowCab(p.x * cs, p.y * cs, a);
    }

    if (slow) { ctx.fillStyle = 'rgba(35,38,58,.22)'; ctx.fillRect(0, 0, s.w * cs, s.h * cs); }

    // my cabs
    for (const c of s.cabs) this.cybercab(c, c.id === selected);

    ctx.restore();
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // riders, bobbing and waving
    for (const r of s.riders) {
      const q = this.toScreen(r.cell % s.w + 0.5, Math.floor(r.cell / s.w) + 0.55), x = q.x, y = q.y + Math.sin(this.time * 5 + r.id) * cs * 0.08;
      ctx.lineWidth = Math.max(1.5, cs * 0.1); ctx.strokeStyle = INK;
      ctx.fillStyle = PEOPLE[r.id % PEOPLE.length];
      ctx.fillRect(x - cs * 0.22, y - cs * 0.1, cs * 0.44, cs * 0.42); ctx.strokeRect(x - cs * 0.22, y - cs * 0.1, cs * 0.44, cs * 0.42);
      ctx.beginPath(); ctx.arc(x, y - cs * 0.3, cs * 0.2, 0, 7); ctx.fillStyle = '#ffd9b3'; ctx.fill(); ctx.stroke();
      const wave = Math.sin(this.time * 9 + r.id) * 0.5;
      ctx.beginPath(); ctx.moveTo(x + cs * 0.2, y - cs * 0.05); ctx.lineTo(x + cs * (0.38 + wave * 0.1), y - cs * 0.45); ctx.stroke();
    }

    for (const c of s.cabs) {
      if (!c.path.length) continue;
      const end = c.path[c.path.length - 1], q = this.toScreen(end.x, end.y);
      this.flag(q.x, q.y, c.limp ? RED : TEAL);
    }
    for (const c of s.cabs) this.battery(c);

    // speech bubbles and floating numbers
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    this.bubbles = this.bubbles.filter((u) => (u.life -= dt) > 0);
    for (const u of this.bubbles) {
      ctx.font = `700 ${Math.max(12, cs * 0.6)}px system-ui, sans-serif`;
      const tw = ctx.measureText(u.text).width + cs * 0.8, th = Math.max(20, cs * 1.1);
      const at = this.toScreen(u.x, u.y);
      const x = Math.min(innerWidth - tw / 2 - 4, Math.max(tw / 2 + 4, at.x)), y = Math.max(th + 50, at.y - cs * 1.4);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x - 4, y + th / 2); ctx.lineTo(at.x, y + th / 2 + cs * 0.5); ctx.lineTo(x + 6, y + th / 2); ctx.fill(); ctx.stroke();
      ctx.fillRect(x - tw / 2, y - th / 2, tw, th); ctx.strokeRect(x - tw / 2, y - th / 2, tw, th);
      ctx.fillStyle = INK; ctx.fillText(u.text, x, y + 1);
    }
    this.floats = this.floats.filter((f) => (f.life -= dt) > 0);
    for (const f of this.floats) {
      ctx.font = `800 ${Math.max(14, cs * 0.8)}px "Arial Black", system-ui, sans-serif`;
      const at = this.toScreen(f.x, f.y), y = at.y - cs * 0.6 - (1.4 - f.life) * cs * 1.5;
      ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeText(f.text, at.x, y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, at.x, y);
    }
    ctx.restore();
  }

  private flag(x: number, y: number, color: string) {
    const { ctx, cs } = this;
    ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, cs * 0.12);
    ctx.beginPath(); ctx.moveTo(x, y + cs * 0.3); ctx.lineTo(x, y - cs * 0.6); ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y - cs * 0.6); ctx.lineTo(x + cs * 0.55, y - cs * 0.42); ctx.lineTo(x, y - cs * 0.24); ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  private yellowCab(x: number, y: number, a: number) {
    const { ctx, cs } = this, L = cs * 0.95, W = cs * 0.6;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.lineWidth = Math.max(2, cs * 0.12); ctx.strokeStyle = INK;
    ctx.fillStyle = YELLOW; ctx.fillRect(-L / 2, -W / 2, L, W); ctx.strokeRect(-L / 2, -W / 2, L, W);
    ctx.fillStyle = INK;
    for (let k = 0; k < 6; k++) ctx.fillRect(-L * 0.4 + k * L * 0.14, (k % 2 ? -W / 2 : W / 2 - W * 0.12), L * 0.07, W * 0.12);
    ctx.fillStyle = '#bfe9ff'; ctx.fillRect(L * 0.12, -W * 0.36, L * 0.16, W * 0.72); ctx.strokeRect(L * 0.12, -W * 0.36, L * 0.16, W * 0.72);
    ctx.fillStyle = '#fff'; ctx.fillRect(-L * 0.18, -W * 0.18, L * 0.2, W * 0.36); ctx.strokeRect(-L * 0.18, -W * 0.18, L * 0.2, W * 0.36);
    ctx.restore();
  }

  private cybercab(c: Cab, sel: boolean) {
    const { ctx, cs } = this;
    let b = this.bounce.get(c.id) ?? 0;
    if (b > 0) { b -= 1 / 60; this.bounce.set(c.id, b); }
    const sc = 1 + Math.max(0, b) * Math.sin(b * 25) * 0.6;
    const x = c.x * cs, y = c.y * cs, L = cs * 1.0 * sc, W = cs * 0.62 * sc;
    if (sel) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, cs * (1.05 + Math.sin(this.time * 8) * 0.12), 0, 7); ctx.stroke();
    }
    ctx.save(); ctx.translate(x, y); ctx.rotate(c.heading);
    ctx.lineWidth = Math.max(2, cs * 0.12); ctx.strokeStyle = INK; ctx.fillStyle = c.limp ? '#d7d9de' : CAB;
    // wedge body: flat tail, long sloped nose
    ctx.beginPath();
    ctx.moveTo(-L * 0.5, -W * 0.5); ctx.lineTo(L * 0.15, -W * 0.5); ctx.lineTo(L * 0.5, -W * 0.22);
    ctx.lineTo(L * 0.5, W * 0.22); ctx.lineTo(L * 0.15, W * 0.5); ctx.lineTo(-L * 0.5, W * 0.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2f3447'; ctx.fillRect(-L * 0.12, -W * 0.36, L * 0.34, W * 0.72);
    ctx.fillStyle = TEAL; ctx.fillRect(-L * 0.46, -W * 0.08, L * 0.12, W * 0.16);
    ctx.restore();
  }

  private battery(c: Cab) {
    const { ctx, cs } = this, q = this.toScreen(c.x, c.y);
    const bw = cs * 1.1, bh = Math.max(4, cs * 0.2), bx = q.x - bw / 2, by = q.y - cs * 0.95;
    ctx.fillStyle = '#fff'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = c.battery > 35 ? TEAL : RED; ctx.fillRect(bx, by, (bw * Math.max(0, c.battery)) / 100, bh);
    ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.strokeRect(bx, by, bw, bh);
  }
}
