// Runs one city match: fixed-step sim, input routing, HUD, sounds and the result screen.
import { makeCtx, newMatch, step, starsFor } from '../game/td/match';
import { parFor } from '../game/td/bots';
import { built } from '../game/td/agents';
import type { Input, MatchCtx, MatchState } from '../game/td/types';
import { loadProgress, recordResult, saveProgress } from '../game/progress';
import { CITY_BY_ID } from '../game/world';
import { BoardView } from '../render/board';
import type { SceneApi } from '../render/scene';
import type { Audio } from '../audio/audio';
import { Hud } from '../ui/hud';
import { clampSteps, pickAt } from './pick';

export interface CityDeps {
  scene: SceneApi;
  audio: Audio;
  ui: HTMLElement;
  quit(): void;
  toggleMute(): boolean;
}

export class CityMode {
  private ctx: MatchCtx;
  private s!: MatchState;
  private prev!: MatchState;
  private board!: BoardView;
  private hud!: Hud;
  private queue: Input[] = [];
  private accum = 0;
  private paused = false;
  private ff = false;
  private cursor = -1;
  private par: number | null = null;
  private hinted = { tap: false, build: false };
  private done = false;
  private timers: number[] = [];
  private onResize = () => this.reframe();
  private onHidden = () => { if (document.hidden) this.pause(); };
  private onBlur = () => this.pause();

  constructor(private deps: CityDeps, private recipeId: string) {
    this.ctx = makeCtx(recipeId);
  }

  get state() { return this.s; }
  get name() { return this.ctx.map.name; }

  start() {
    const { scene, ui } = this.deps;
    const city = CITY_BY_ID[this.recipeId];
    this.s = this.prev = newMatch(this.ctx, (Math.random() * 2 ** 31) >>> 0);
    this.board = new BoardView(this.ctx.map, scene.models.cab, city.lat, city.lon);
    scene.enterCity(this.board, this.recipeId);
    this.hud = new Hud(ui, this.ctx.map.name, this.ctx.bal, {
      pause: () => this.pause(),
      startWave: () => this.push({ type: 'startWave' }),
      buyCab: () => this.push({ type: 'buyCab' }),
      fastForward: (on) => { this.ff = on; },
    });
    this.cursor = this.ctx.map.padCurb[this.ctx.map.startPad];
    this.reframe();
    requestAnimationFrame(() => this.reframe());
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('blur', this.onBlur);
    this.hud.toast(`${this.ctx.map.name}. One gold cab, three more and a charger. Go.`, 3600);
    this.timers.push(window.setTimeout(() => this.showBuildHint(), 3800));
    // par comes from the greedy bot; compute it while the player looks at the board
    this.timers.push(window.setTimeout(() => { this.par = parFor(this.recipeId); }, 1500));
  }

  private reframe() {
    this.deps.scene.setCityInsets(this.hud.insets());
  }

  private push(i: Input) {
    this.deps.audio.click();
    this.queue.push(i);
  }

  private showBuildHint() {
    if (this.hinted.build || this.done) return;
    this.hinted.build = true;
    this.hud.toast('Tap an empty square pad to build a charger. Cabs only see riders near one.', 4200);
  }

  pause() {
    if (this.paused || this.done) return;
    this.paused = true;
    this.ff = false;
    this.hud.closeSheet();
    this.board.setPreview(-1, 0);
    this.hud.showPause({
      resume: () => this.resume(),
      restart: () => this.restart(),
      quit: () => this.deps.quit(),
      muted: this.deps.audio.muted,
      toggleMute: () => this.deps.toggleMute(),
    });
  }

  resume() {
    this.paused = false;
    this.hud.closeOverlay();
  }

  private restart() {
    this.hud.closeOverlay();
    this.done = false;
    this.paused = false;
    this.s = this.prev = newMatch(this.ctx, (Math.random() * 2 ** 31) >>> 0);
    this.queue = [];
    this.accum = 0;
  }

  // ------------------------------------------------------------ input
  tap(clientX: number, clientY: number) {
    if (this.paused || this.done) return;
    const c = this.deps.scene.canvas;
    const r = c.getBoundingClientRect();
    const ndcX = ((clientX - r.left) / r.width) * 2 - 1, ndcY = -((clientY - r.top) / r.height) * 2 + 1;
    const p = this.board.pointAt(ndcX, ndcY, this.deps.scene.city!.camera.camera);
    this.act(pickAt(this.s, this.ctx.map, p));
  }

  private act(pick: ReturnType<typeof pickAt>) {
    const { bal } = this.ctx;
    if (pick.kind !== 'pad' && this.hud.sheetOpen) { this.hud.closeSheet(); this.board.setPreview(-1, 0); if (pick.kind === 'road') return; }
    if (pick.kind === 'rider') {
      this.push({ type: 'tapRider', id: pick.id });
    } else if (pick.kind === 'pad') {
      const ch = this.s.chargers.find((x) => x.pad === pick.pad);
      this.board.setPreview(pick.pad, bal.charger.ring);
      if (ch) {
        this.hud.openSheet('Charger', built(ch) ? `${bal.charger.stalls} stalls. Cabs see riders up to ${bal.charger.ring} blocks away.` : 'Building.', [
          { label: 'OK', onClick: () => { this.hud.closeSheet(); this.board.setPreview(-1, 0); } },
        ]);
      } else {
        this.hud.openSheet('Empty pad', `A charger here costs ${bal.charger.cost}. Cabs will see riders inside the ring.`, [
          { label: `Build ${bal.charger.cost}`, gold: true, disabled: this.s.cash < bal.charger.cost, onClick: () => { this.push({ type: 'build', pad: pick.pad }); this.hud.closeSheet(); this.board.setPreview(-1, 0); } },
          { label: 'Cancel', onClick: () => { this.hud.closeSheet(); this.board.setPreview(-1, 0); } },
        ]);
      }
    } else if (pick.kind === 'road') {
      this.push({ type: 'goldTo', cell: pick.cell });
    }
  }

  /** Keyboard and gamepad: move the highlighted cell. */
  moveCursor(dx: number, dy: number) {
    if (this.paused || this.done) return;
    const { w, h } = this.ctx.map;
    const x = Math.min(w - 1, Math.max(0, (this.cursor % w) + dx)), y = Math.min(h - 1, Math.max(0, Math.floor(this.cursor / w) + dy));
    this.cursor = y * w + x;
    this.board.setCursor(this.cursor);
  }

  /** Keyboard and gamepad: tap the highlighted cell (riders on its curb count). */
  tapCursor() {
    if (this.paused || this.done) return;
    const { w } = this.ctx.map;
    this.board.setCursor(this.cursor);
    this.act(pickAt(this.s, this.ctx.map, { x: (this.cursor % w) + 0.5, y: Math.floor(this.cursor / w) + 0.5 }, 1.0));
  }

  key(k: string): boolean {
    if (this.done) return false;
    if (k === 'Escape' || k === 'Backspace') {
      if (this.paused) this.resume();
      else if (this.hud.sheetOpen) { this.hud.closeSheet(); this.board.setPreview(-1, 0); }
      else this.pause();
      return true;
    }
    if (this.paused) return false;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) { this.moveCursor(...arrows[k]); return true; }
    if (k === 'Enter') { if (!(document.activeElement instanceof HTMLButtonElement)) { this.tapCursor(); return true; } return false; }
    // Space and B are shortcuts only when nothing else owns the key: no sheet, no focused button
    const busy = this.hud.sheetOpen || document.activeElement instanceof HTMLButtonElement;
    if (k === ' ' && !busy) { this.push({ type: 'startWave' }); return true; }
    if ((k === 'b' || k === 'B') && !busy) { this.push({ type: 'buyCab' }); return true; }
    return false;
  }

  setFastForward(on: boolean) { this.ff = on; }

  // ------------------------------------------------------------ loop
  frame(dt: number, time: number) {
    if (!this.paused && !this.done) {
      const speed = this.ff && this.s.phase === 'build' ? 3 : 1;
      const { steps, accum } = clampSteps(this.accum, dt * speed, this.ctx.bal.step, 0.25 * speed);
      this.accum = accum;
      for (let i = 0; i < steps; i++) {
        this.prev = this.s;
        this.s = step(this.s, i === 0 ? this.queue.splice(0) : [], this.ctx);
        this.onEvents();
        if (this.done) break;
      }
    }
    const alpha = this.paused || this.done ? 1 : Math.min(1, this.accum / this.ctx.bal.step);
    this.board.sync(this.prev, this.s, alpha, time);
    this.hud.update(this.s, this.ctx.recipe.waves.length);
  }

  private onEvents() {
    const { audio } = this.deps;
    const hotIdx = (id: string) => this.ctx.map.hotspots.findIndex((h) => h.id === id);
    for (const e of this.s.events) {
      switch (e.kind) {
        case 'pickup': audio.pickup(hotIdx(e.hotspot)); break;
        case 'dropoff': audio.dropoff(); break;
        case 'lost': case 'stolen': audio.lost(); break;
        case 'built': audio.built(); break;
        case 'rejected': audio.denied(); if (e.reason === 'cash') this.hud.toast('Not enough cash.'); break;
        case 'flat': this.hud.toast('A cab ran flat. Put chargers closer to the riders.'); break;
        case 'rivalArrives':
          this.hud.toast(e.rival === 'kerbside' ? 'Kerbside is here. They park on your curbs.' : 'Old Yellow is here. Slow, but they want your riders.', 3200);
          break;
        case 'waveStart':
          audio.waveStart();
          if (!this.hinted.tap) { this.hinted.tap = true; this.hud.toast('Tap a rider to send a cab now. They pay more.', 3600); }
          break;
        case 'waveEnd': {
          const best = Object.entries(this.prev.waveFares).concat(Object.entries(this.s.waveFares)).sort((a, b) => b[1] - a[1])[0];
          const name = best ? this.ctx.map.hotspots.find((h) => h.id === best[0])?.name : null;
          if (name && e.wave < this.ctx.recipe.waves.length - 1) this.hud.toast(`Wave ${e.wave + 1} done. Best spot: ${name}, +${best[1]}.`);
          break;
        }
        case 'won': case 'failed': this.finish(); break;
      }
    }
  }

  private finish() {
    this.done = true;
    const par = this.par ?? parFor(this.recipeId);
    const stars = starsFor(this.s, par, this.ctx.bal);
    const won = this.s.phase === 'won';
    if (won) this.deps.audio.fanfare();
    // only a cleared city counts; a save failure must never cost the player the result screen
    if (won) {
      try { saveProgress(recordResult(loadProgress(), `${this.recipeId}:base`, stars, this.s.fares)); } catch { /* storage full or blocked */ }
    }
    const line = won
      ? stars === 3 ? 'Three stars. I did not think that was possible.' : stars === 2 ? 'Beat the bot. Now keep trust at 15 and nobody flat.' : 'Cleared. The bot made more money, though.'
      : `Trust ran out in wave ${this.s.wave + 1}. More chargers near the crowds.`;
    this.hud.showResult({ won, stars, fares: this.s.fares, par, line, retry: () => this.restart(), quit: () => this.deps.quit() });
  }

  // ------------------------------------------------------------ test hooks
  padScreen(pad: number) {
    const c = this.deps.scene.canvas;
    const cell = this.ctx.map.pads[pad];
    return this.board.screenOf((cell % this.ctx.map.w) + 0.5, Math.floor(cell / this.ctx.map.w) + 0.5, this.deps.scene.city!.camera.camera, c.clientWidth, c.clientHeight);
  }

  riderScreen(id: number) {
    const p = this.board.riderPoint(this.s, id);
    if (!p) return null;
    const c = this.deps.scene.canvas;
    return this.board.screenOf(p.x, p.y, this.deps.scene.city!.camera.camera, c.clientWidth, c.clientHeight);
  }

  destroy() {
    this.timers.forEach(clearTimeout);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('blur', this.onBlur);
    this.hud.destroy();
    this.deps.scene.exitCity();
  }
}
