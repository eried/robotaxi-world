// Game shell: title, credits, and the city match. The globe campaign comes later.
import { createScene, type SceneApi } from './render/scene';
import { Audio } from './audio/audio';
import { h, icon } from './ui/dom';
import { load, save } from './core/storage';
import { qualityFor, type Quality } from './core/quality';
import { renderCredits } from './ui/credits';
import { SETTINGS_KEY } from './config';
import { CITY_BY_ID } from './game/world';
import { loadProgress } from './game/progress';
import { CityMode } from './city/cityMode';

interface Settings { muted: boolean }

const START_CITY = 'osl';

export class App {
  scene!: SceneApi;
  audio = new Audio();
  mode: 'title' | 'flying' | 'city' = 'title';
  city: CityMode | null = null;
  fps = 60;
  private fpsLow = 0;
  private settings: Settings = load<Settings>(SETTINGS_KEY) ?? { muted: false };
  private ui: HTMLElement;
  private canvas: HTMLCanvasElement;
  private title = h('div', { class: 'screen title is-hidden' });
  private mute = h('button', { class: 'btn btn--round focusable', 'aria-label': 'Toggle sound', onclick: () => this.toggleMute() }) as HTMLButtonElement;
  private top = h('div', { class: 'topright' }, this.mute);
  private time = 0;
  private last = performance.now();
  private quality: Quality;
  private frames = 0;
  private fpsT = 0;
  private focusIndex = -1;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement, quality: Quality) {
    this.canvas = canvas;
    this.ui = ui;
    this.quality = quality;
    this.audio.muted = this.settings.muted;
  }

  async init(progress: (p: number, label: string) => void) {
    this.scene = await createScene(this.canvas, this.quality, progress);
    this.ui.append(this.title, this.top);
    this.renderMute();
    this.bindInput();
    this.scene.camera.dist = 3.6;
    this.scene.camera.lat = 18;
    this.showTitle();
    window.addEventListener('resize', () => this.scene.resize());
    this.exposeDebug();
    requestAnimationFrame(this.loop);
  }

  private renderMute() {
    this.mute.innerHTML = '';
    this.mute.append(icon(this.audio.muted ? 'mute' : 'sound'));
  }

  toggleMute(): boolean {
    this.audio.setMuted(!this.audio.muted);
    this.settings.muted = this.audio.muted;
    save(SETTINGS_KEY, this.settings);
    this.renderMute();
    return this.audio.muted;
  }

  // ======================================================== title
  private showTitle() {
    this.mode = 'title';
    const t = this.title;
    t.innerHTML = '';
    const best = loadProgress().levels[`${START_CITY}:base`];
    const play = h('button', { class: 'btn btn--gold focusable', id: 'play', onclick: () => this.onPlay() }, best ? 'Play Oslo again' : 'Play');
    t.append(
      h('div', { class: 'title__logo' },
        h('div', { class: 'title__kicker' }, 'A fan-made robotaxi game'),
        h('div', { class: 'title__name' }, 'Robotaxi', h('br'), 'World'),
        h('div', { class: 'title__tag' }, best ? `Oslo: ${'★'.repeat(best.stars)}${'☆'.repeat(3 - best.stars)}. Best fares ${best.bestFares}.` : 'Riders want rides. Rivals want your riders. Start in Oslo.'),
      ),
      h('div', { class: 'title__actions' },
        play,
        h('button', { class: 'btn focusable', id: 'credits', onclick: () => this.showCredits() }, 'Credits'),
      ),
      h('div', { class: 'title__foot' }, 'Fan-made concept. Not affiliated with Tesla.'),
    );
    t.classList.remove('is-hidden');
    this.top.classList.remove('is-hidden');
    this.focusIndex = -1;
    this.scene.camera.setViewShift(0, 0.3);
  }

  // credits get their own screen: no game state needed, nothing else opens behind it
  private showCredits() {
    this.audio.start();
    this.audio.click();
    const t = this.title;
    t.innerHTML = '';
    t.append(
      h('div', { class: 'title__credits' },
        h('h2', { class: 'panel__eyebrow' }, 'Credits'),
        renderCredits(),
        h('button', { class: 'btn btn--gold focusable', id: 'credits-back', style: 'margin-top:16px', onclick: () => { this.audio.click(); this.showTitle(); } }, 'Back'),
      ),
    );
    this.focusIndex = -1;
  }

  private onPlay() {
    if (this.mode !== 'title') return;
    this.audio.start();
    this.audio.click();
    this.mode = 'flying';
    this.title.classList.add('is-hidden');
    const c = CITY_BY_ID[START_CITY];
    this.scene.camera.setViewShift(0, 0);
    this.scene.camera.flyTo(c.lat, c.lon, 1.1, 1.6);
    setTimeout(() => this.enterCity(), 1650);
  }

  private enterCity() {
    this.city = new CityMode({
      scene: this.scene, audio: this.audio, ui: this.ui,
      quit: () => this.quitCity(),
      toggleMute: () => this.toggleMute(),
    }, START_CITY);
    this.city.start();
    this.mode = 'city';
    this.top.classList.add('is-hidden');
  }

  private quitCity() {
    this.city?.destroy();
    this.city = null;
    this.scene.camera.flyTo(30, this.scene.camera.lon, 3.6, 1.8);
    this.showTitle();
  }

  // ======================================================== input
  private bindInput() {
    let down = { x: 0, y: 0, t: 0, id: -1 };
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
      this.audio.start();
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== down.id) return;
      down.id = -1;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved < 14 && performance.now() - down.t < 700 && this.city) this.city.tap(e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', () => { down.id = -1; });
    c.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

    window.addEventListener('keydown', (e) => {
      const k = e.key;
      if (k === 'm' || k === 'M') { this.toggleMute(); return; }
      if (this.mode === 'title') {
        if (e.repeat) return;
        const inCredits = !!this.title.querySelector('.title__credits');
        if (inCredits) { if (k === 'Escape' || k === 'Backspace') this.showTitle(); }
        else if ((k === 'Enter' || k === ' ') && !(document.activeElement instanceof HTMLButtonElement)) this.onPlay();
        else if (k.startsWith('Arrow') || k === 'Tab') { e.preventDefault(); this.moveFocus(k === 'ArrowLeft' || k === 'ArrowUp' || e.shiftKey ? -1 : 1); }
        return;
      }
      if (this.mode === 'city' && this.city) {
        if (k === 'Tab') return; // native focus moves through HUD buttons
        // held keys repeat only for cursor movement, never for buying, starting or pausing
        if (e.repeat && !k.startsWith('Arrow')) { if (k === ' ' || k === 'b' || k === 'B') e.preventDefault(); return; }
        if (this.city.key(k)) e.preventDefault();
      }
    });
  }

  private moveFocus(d: number) {
    const list = [...this.ui.querySelectorAll<HTMLElement>('.focusable')].filter((e) => e.offsetParent && !(e as HTMLButtonElement).disabled);
    if (!list.length) return;
    this.focusIndex = (this.focusIndex + d + list.length) % list.length;
    list[this.focusIndex].focus();
  }

  // gamepad: d-pad or stick moves the cursor, A taps, X starts the wave, Y buys a cab, Start pauses, B backs out
  private pad = { stickT: 0, buttons: [] as boolean[] };
  private pollGamepad(dt: number) {
    const gp = navigator.getGamepads?.().find((g) => g && g.connected);
    if (!gp) return;
    const pressed = gp.buttons.map((b) => b.pressed);
    const edge = (i: number) => pressed[i] && !this.pad.buttons[i];
    const [lx, ly] = [gp.axes[0] ?? 0, gp.axes[1] ?? 0];
    this.pad.stickT -= dt;
    const city = this.mode === 'city' ? this.city : null;
    const overlay = !!document.querySelector('.cscreen, .sheet');
    if (city && !overlay) {
      let dx = 0, dy = 0;
      if (Math.hypot(lx, ly) > 0.6 && this.pad.stickT <= 0) { this.pad.stickT = 0.18; dx = Math.abs(lx) > Math.abs(ly) ? Math.sign(lx) : 0; dy = dx ? 0 : Math.sign(ly); }
      if (edge(14)) dx = -1; if (edge(15)) dx = 1; if (edge(12)) dy = -1; if (edge(13)) dy = 1;
      if (dx || dy) city.moveCursor(dx, dy);
      if (edge(0)) city.tapCursor();
      if (edge(2)) city.key(' ');
      if (edge(3)) city.key('b');
      city.setFastForward(!!pressed[7]);
    } else {
      if (edge(12) || edge(14)) this.moveFocus(-1);
      if (edge(13) || edge(15)) this.moveFocus(1);
      if (edge(0)) {
        const a = document.activeElement;
        if (a instanceof HTMLButtonElement && !a.disabled) a.click();
        else if (this.mode === 'title') this.onPlay();
      }
    }
    if (edge(9) && city) city.key('Escape');
    if (edge(1)) { if (city) city.key('Escape'); else if (this.title.querySelector('.title__credits')) this.showTitle(); }
    this.pad.buttons = pressed;
  }

  // ======================================================== loop
  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.1, raw);
    this.last = now;
    this.time += dt;
    this.trackFps(dt);
    this.pollGamepad(dt);
    if (this.mode === 'title') this.scene.camera.lon += dt * 4;
    // the city gets the real frame time; it clamps long frames itself
    if (this.city) this.city.frame(Math.min(raw, 1), this.time);
    this.scene.frame(dt, this.time);
  };

  private trackFps(dt: number) {
    this.frames++;
    this.fpsT += dt;
    if (this.fpsT >= 1) {
      this.fps = this.frames / this.fpsT;
      this.frames = 0;
      this.fpsT = 0;
      // automatic fallback when a device struggles
      if (this.fps < 38 && document.visibilityState === 'visible') this.fpsLow++;
      else this.fpsLow = 0;
      if (this.fpsLow >= 5 && this.quality.tier === 'desktop') {
        this.quality = qualityFor('car');
        this.scene.setQuality(this.quality);
        this.fpsLow = 0;
      } else if (this.fpsLow >= 5 && this.quality.tier === 'car') {
        this.quality = { ...qualityFor('phone'), pixelRatio: Math.min(1, this.quality.pixelRatio) };
        this.scene.setQuality(this.quality);
        this.fpsLow = 0;
      }
    }
  }

  // ======================================================== test hooks
  private exposeDebug() {
    const app = this;
    (window as unknown as { __rw: unknown }).__rw = {
      app,
      get fps() { return app.fps; },
      get city() { return app.city; },
      get state() { return app.city?.state ?? null; },
    };
  }
}
