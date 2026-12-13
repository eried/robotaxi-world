// Runs one city: you draw routes, press Drive, watch your cars, then watch the rivals drive around your lines.
import { makeCtx, newMatch, playRound, starsFor, chargers, routeBlocked, zonesOwned, type TurfCtx } from '../game/turf/rules';
import { greedyRoutes } from '../game/turf/bots';
import { Tile, type Cell } from '../game/turf/grid';
import { BRAND, pickLine, RIDER_HUES } from '../game/turf/brand';
import type { RivalId, Routes, Timeline, TurfEvent, TurfState, Rider } from '../game/turf/types';
import { loadProgress, recordResult, saveProgress } from '../game/progress';
import { CITY_BY_ID } from '../game/world';
import { BoardView, type Display, type DisplayRoute } from '../render/board';
import type { SceneApi } from '../render/scene';
import type { Audio } from '../audio/audio';
import { Hud } from '../ui/hud';
import { extendRoute, stepRoute } from './draw';

export interface CityDeps {
  scene: SceneApi;
  audio: Audio;
  ui: HTMLElement;
  quit(): void;
  toggleMute(): boolean;
}

const DRIVE_STEP = 0.13, RIVAL_STEP = 0.12, GAP = 0.35;

interface Playback {
  tl: Timeline;
  next: TurfState;
  phase: 'drive' | 'rivals' | 'end';
  t: number;
  fired: Set<TurfEvent>;
  rival: number;
  riders: Map<number, Rider>;
  rivalAt: Map<number, Cell>;
}

export class CityMode {
  private ctx: TurfCtx;
  private s!: TurfState;
  private view!: BoardView;
  private hud!: Hud;
  private routes = new Map<number, Cell[]>();
  private selected = -1;
  private drawing: { pointer: number; car: number } | null = null;
  private play: Playback | null = null;
  private paused = false;
  private done = false;
  private fast = false;
  private keyCursor = false;
  private anchors: Cell[] = [];
  private timers: number[] = [];
  private onResize = () => { this.reframe(); this.hud.clearTransient(false); };
  private onHidden = () => { if (document.hidden) this.pause(); };
  private onBlur = () => this.pause();
  private onDown = (e: PointerEvent) => this.pointerDown(e);
  private onMove = (e: PointerEvent) => this.pointerMove(e);
  private onUp = (e: PointerEvent) => this.pointerUp(e);

  constructor(private deps: CityDeps, private recipeId: string) {
    this.ctx = makeCtx(recipeId);
    // zone chips sit over a building near the middle of each zone, never on a street
    this.anchors = this.ctx.map.zones.map((z) => {
      const [x0, y0, x1, y1] = z.rect;
      const cx = (x0 + x1) / 2, cy = (y0 + Math.min(y1, 12)) / 2;
      let best = z.pad, bd = Infinity;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const c = y * this.ctx.map.w + x;
        const t = this.ctx.map.tiles[c];
        if (t === Tile.Road || t === Tile.Water || c === z.pad) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    });
  }

  get state() { return this.s; }
  get name() { return this.ctx.map.name; }

  start() {
    const { scene, ui } = this.deps;
    const city = CITY_BY_ID[this.recipeId];
    this.view = new BoardView(this.ctx.map, { cab: scene.models.cab, van: scene.models.van }, city.lat, city.lon);
    scene.enterCity(this.view, this.recipeId);
    this.hud = new Hud(ui, this.ctx.map.name, this.ctx.map.zones.map((z) => z.name), this.ctx.bal, {
      pause: () => this.pause(),
      drive: () => this.drive(),
      undo: () => this.undo(),
      selectCar: (id) => this.selectCar(id),
    });
    this.reset();
    this.reframe();
    requestAnimationFrame(() => { if (this.deps.scene.city?.view === this.view) this.reframe(); });
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('blur', this.onBlur);
    const c = scene.canvas;
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onUp);
    this.hud.toast(`${this.ctx.map.name}. Win 4 of 6 zones with happy riders before round ${this.ctx.bal.rounds}.`, 4200);
    this.later(4400, () => this.hud.toast('Drag from your Cybercab through a rider, then on to their pin. Same colour, same rider.', 5200));
  }

  private later(ms: number, fn: () => void) { this.timers.push(window.setTimeout(fn, ms)); }

  private reset() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.hud.clearTransient();
    this.view.resetMotion();
    this.s = newMatch(this.ctx, (Math.random() * 2 ** 31) >>> 0);
    this.play = null;
    this.done = false;
    this.paused = false;
    this.freshRoutes();
  }

  private freshRoutes() {
    this.routes.clear();
    for (const c of this.s.cars) this.routes.set(c.id, [c.at]);
    if (!this.s.cars.some((c) => c.id === this.selected)) this.selected = this.s.cars[0]?.id ?? -1;
  }

  private reframe() { this.deps.scene.setCityInsets(this.hud.insets()); }

  private car(id: number) { return this.s.cars.find((c) => c.id === id); }
  private used(id: number) { return (this.routes.get(id)?.length ?? 1) - 1; }

  // ------------------------------------------------------------ drawing
  private cellAtClient(x: number, y: number): { cell: Cell; px: number; py: number } | null {
    const c = this.deps.scene.canvas;
    const r = c.getBoundingClientRect();
    const p = this.view.pointAt(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1, this.deps.scene.city!.camera.camera);
    if (!p) return null;
    return { cell: Math.floor(p.y) * this.ctx.map.w + Math.floor(p.x), px: p.x, py: p.y };
  }

  private get planning() { return !this.play && !this.paused && !this.done && this.s.phase === 'plan'; }

  private pointerDown(e: PointerEvent) {
    if (!this.planning || e.button > 0) return;
    const hit = this.cellAtClient(e.clientX, e.clientY);
    if (!hit) return;
    // a car under the finger (with a little slack) starts a fresh route for it
    // when cars share a spot, the selected one wins: tap its chip to pick the other
    let carId = -1, bd = 0.85 ** 2;
    for (const c of this.s.cars) {
      const d = ((c.at % this.ctx.map.w) + 0.5 - hit.px) ** 2 + (Math.floor(c.at / this.ctx.map.w) + 0.5 - hit.py) ** 2 - (c.id === this.selected ? 0.01 : 0);
      if (d < bd) { bd = d; carId = c.id; }
    }
    if (carId >= 0) {
      this.selected = carId;
      this.routes.set(carId, [this.car(carId)!.at]);
    } else {
      // grabbing your own route continues it from that point
      const route = this.routes.get(this.selected);
      const i = route ? route.lastIndexOf(hit.cell) : -1;
      if (!route || i < 0) return;
      carId = this.selected;
      this.routes.set(carId, route.slice(0, i + 1));
    }
    this.drawing = { pointer: e.pointerId, car: carId };
    this.keyCursor = false;
    this.deps.scene.canvas.setPointerCapture?.(e.pointerId);
    this.deps.audio.start();
    this.deps.audio.click();
    e.preventDefault();
  }

  private pointerMove(e: PointerEvent) {
    if (!this.drawing || e.pointerId !== this.drawing.pointer || !this.planning) return;
    const hit = this.cellAtClient(e.clientX, e.clientY);
    if (!hit) return;
    this.extend(this.drawing.car, (r, budget, blocked, stops) => extendRoute(this.ctx.map, r, hit.cell, budget, blocked, stops));
  }

  private pointerUp(e: PointerEvent) {
    if (this.drawing && e.pointerId === this.drawing.pointer) this.drawing = null;
  }

  /** Cells where turning around is a U-turn rather than an undo: riders and drop-off pins. */
  private stops(): Set<Cell> {
    return new Set(this.s.riders.flatMap((r) => (r.state === 'waiting' ? [r.at, r.dest] : [r.dest])));
  }

  private extend(carId: number, f: (route: Cell[], budget: number, blocked: Set<Cell>, stops: Set<Cell>) => Cell[]) {
    const car = this.car(carId);
    const route = this.routes.get(carId);
    if (!car || !route) return;
    const next = f(route, car.battery, routeBlocked(this.s), this.stops());
    if (next === route) return;
    if (next.length > route.length) this.deps.audio.tick();
    this.routes.set(carId, next);
  }

  // ------------------------------------------------------------ keys and pad
  step(dx: number, dy: number) {
    if (!this.planning) return;
    this.keyCursor = true;
    this.extend(this.selected, (r, budget, blocked, stops) => stepRoute(this.ctx.map, r, dx, dy, budget, blocked, stops));
  }

  undo() {
    if (!this.planning) return;
    const r = this.routes.get(this.selected);
    if (r && r.length > 1) { this.routes.set(this.selected, r.slice(0, -1)); return; }
    // nothing to undo on this car: try the others
    for (const [id, route] of this.routes) if (route.length > 1) { this.selected = id; this.routes.set(id, route.slice(0, -1)); return; }
  }

  nextCar() {
    if (!this.planning || !this.s.cars.length) return;
    const i = this.s.cars.findIndex((c) => c.id === this.selected);
    this.selected = this.s.cars[(i + 1) % this.s.cars.length].id;
    this.deps.audio.click();
  }

  selectCar(id: number) {
    if (!this.planning) return;
    this.selected = id;
    this.deps.audio.click();
  }

  setFastForward(on: boolean) { this.fast = on; }

  key(k: string): boolean {
    if (this.done) return false;
    if (k === 'Escape') { if (this.paused) this.resume(); else this.pause(); return true; }
    if (this.paused) return false;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) { this.step(...arrows[k]); return true; }
    if (k === 'Backspace') { this.undo(); return true; }
    if (k === 'c' || k === 'C') { this.nextCar(); return true; }
    if ((k === 'Enter' || k === ' ') && !(document.activeElement instanceof HTMLButtonElement)) { this.drive(); return true; }
    if (k === 'f' || k === 'F') { this.fast = !this.fast; return true; }
    return false;
  }

  // ------------------------------------------------------------ pause
  pause() {
    if (this.paused || this.done) return;
    this.paused = true;
    this.drawing = null;
    this.hud.showPause({
      resume: () => this.resume(),
      restart: () => { this.hud.closeOverlay(); this.reset(); },
      quit: () => this.deps.quit(),
      muted: this.deps.audio.muted,
      toggleMute: () => this.deps.toggleMute(),
    });
  }

  resume() {
    this.paused = false;
    this.hud.closeOverlay();
  }

  // ------------------------------------------------------------ a round
  drive() {
    if (!this.planning) return;
    const routes: Routes = {};
    for (const [id, r] of this.routes) routes[id] = r;
    const { state, timeline } = playRound(this.s, routes, this.ctx);
    this.play = {
      tl: timeline, next: state, phase: 'drive', t: 0, fired: new Set(), rival: 0,
      riders: new Map(this.s.riders.map((r) => [r.id, structuredClone(r)])),
      rivalAt: new Map(this.s.rivals.map((r) => [r.id, r.at])),
    };
    this.drawing = null;
    this.deps.audio.click();
  }

  private advance(dt: number) {
    const p = this.play!;
    p.t += dt * (this.fast ? 3 : 1);
    if (p.phase === 'drive') {
      const step = Math.floor(p.t / DRIVE_STEP);
      for (const e of p.tl.driveEvents) {
        if (p.fired.has(e) || !('step' in e) || e.step > step) continue;
        p.fired.add(e);
        this.onDriveEvent(e, p);
      }
      const steps = Math.max(...p.tl.drives.map((d) => d.path.length)) - 1;
      if (p.t >= steps * DRIVE_STEP + GAP) { p.phase = 'rivals'; p.t = 0; }
    } else if (p.phase === 'rivals') {
      const move = p.tl.rivalMoves[p.rival];
      if (!move) { p.phase = 'end'; p.t = 0; this.endRound(p); return; }
      const len = move.path.length - 1;
      if (p.t >= len * RIVAL_STEP) {
        p.rivalAt.set(move.rival, move.path[len]);
        for (const e of move.events) this.onRivalEvent(e, p);
        p.rival++;
        p.t = -GAP * (move.events.length ? 1.6 : 0.4);
      }
    } else if (p.t >= GAP) {
      this.s = p.next;
      this.play = null;
      this.freshRoutes();
      if (this.s.phase !== 'plan') this.finish();
      else this.roundStart();
    }
  }

  private screen(x: number, y: number, lift = 0.6) {
    const c = this.deps.scene.canvas;
    return this.view.screenOf(x, y, this.deps.scene.city!.camera.camera, c.clientWidth, c.clientHeight, lift);
  }

  private onDriveEvent(e: TurfEvent, p: Playback) {
    const { audio } = this.deps;
    if (e.kind === 'pickup') {
      const r = p.riders.get(e.rider);
      if (r) { r.state = 'aboard'; r.car = e.car; audio.pickup(r.zone); }
    } else if (e.kind === 'deliver') {
      p.riders.delete(e.rider);
      audio.dropoff();
      const d = p.tl.drives.find((x) => x.car === e.car)!;
      const cell = d.path[e.step];
      const at = this.screen((cell % this.ctx.map.w) + 0.5, Math.floor(cell / this.ctx.map.w) + 0.5);
      this.hud.bubble(`+${e.value} in ${this.ctx.map.zones[e.zone].name}`, at.x, at.y, 'you', 1600);
    } else if (e.kind === 'charge') {
      audio.built();
    }
  }

  private onRivalEvent(e: TurfEvent, p: Playback) {
    if (e.kind !== 'steal' && e.kind !== 'honk' && e.kind !== 'stuck' && e.kind !== 'cancel') return;
    const company = e.company;
    const cell = p.rivalAt.get(e.rival) ?? 0;
    const at = this.screen((cell % this.ctx.map.w) + 0.5, Math.floor(cell / this.ctx.map.w) + 0.5);
    if (e.kind === 'steal') {
      p.riders.delete(e.rider);
      this.deps.audio.lost();
      this.hud.bubble(pickLine(company, 'steal'), at.x, at.y, company);
    } else if (e.kind === 'honk') {
      this.deps.audio.honk();
      this.hud.bubble(pickLine(company, 'honk'), at.x, at.y, company);
    } else {
      this.hud.bubble(pickLine(company, e.kind), at.x, at.y, company);
    }
  }

  private endRound(p: Playback) {
    const { audio } = this.deps;
    const zone = (i: number) => this.ctx.map.zones[i].name;
    const walked = p.tl.endEvents.filter((e): e is Extract<TurfEvent, { kind: 'walked' }> => e.kind === 'walked');
    if (walked.length) {
      const e = walked[0];
      this.hud.toast(walked.length === 1
        ? `A rider in ${zone(e.zone)} gave up and hailed ${BRAND[e.hailed].name}.`
        : `${walked.length} riders gave up waiting and hailed rivals.`);
    }
    for (const e of p.tl.endEvents) {
      if (e.kind === 'conquer') {
        if (e.company === 'you') { audio.fanfare(); this.hud.toast(`${zone(e.zone)} is yours. Its charger is open to you now.`, 3200); }
        else { audio.lost(); this.hud.toast(`${BRAND[e.company].name} took ${zone(e.zone)}.`, 3200); }
      } else if (e.kind === 'unlock') {
        this.hud.toast('Robovan unlocked. Six seats: it takes groups too.', 3600);
      } else if (e.kind === 'arrive') {
        const line = pickLine(e.company, 'arrive');
        this.later(400, () => this.hud.toast(line, 3600));
      }
    }
  }

  private roundStart() {
    const s = this.s;
    this.deps.audio.waveStart();
    const tips: Record<number, string> = {
      2: 'Dashed lines show where rivals will drive. Draw across one and they have to go around.',
      3: 'End a route on a lit charger to fill the battery.',
      4: 'Groups need the Robovan. Conquer a zone to get one.',
    };
    const tip = tips[s.round];
    if (tip) this.later(300, () => this.hud.toast(tip, 4800));
    if (s.round === this.ctx.bal.rounds) this.hud.toast('Last round.', 2400);
  }

  private finish() {
    this.done = true;
    const s = this.s;
    const won = s.phase === 'won';
    const stars = starsFor(s, this.ctx.bal);
    if (won) {
      this.deps.audio.fanfare();
      try { saveProgress(recordResult(loadProgress(), `${this.recipeId}:base`, stars, s.served)); } catch { /* storage refused */ }
    } else this.deps.audio.lost();
    const reason = s.lostReason ?? 'time';
    const title = won ? `${this.name} is yours.` : reason === 'time' ? 'Out of rounds.' : `${BRAND[reason].name} took ${this.name}.`;
    const lines: Record<string, string> = {
      checker: 'Half the city pays cash now. Block the yellow cab, it never reroutes.',
      lyfd: 'Half the city gets fist bumps now. Wall off the riders Lyfd is heading for.',
      yoober: 'Surge pricing is permanent. Yoober skips every third round: that is your window.',
      time: 'Out of rounds. Pick two zones next to each other and win them first.',
    };
    const line = won
      ? stars === 3 ? 'Three stars. Checker & Sons is filing a complaint.' : `Won in round ${s.round}. Finish by round ${this.ctx.bal.stars.three} for three stars.`
      : lines[reason];
    this.hud.showResult({
      won, stars, title,
      stats: `Round ${s.round}. Served ${s.served}. Stolen ${s.stolen}. Walked ${s.walked}.`,
      line, retry: () => { this.hud.closeOverlay(); this.reset(); }, quit: () => this.deps.quit(),
    });
  }

  // ------------------------------------------------------------ frame
  frame(dt: number, time: number) {
    if (this.play && !this.paused) this.advance(Math.min(dt, 0.1));
    this.view.render(this.display(), time);
    const used: Record<number, number> = {};
    for (const c of this.s.cars) used[c.id] = this.play ? 0 : this.used(c.id);
    this.hud.update(this.play && this.play.phase === 'end' ? this.play.next : this.s, this.selected, used);
    const drawn = [...this.routes.values()].some((r) => r.length > 1);
    this.hud.setBusy(!!this.play || this.done, drawn, drawn);
    this.hud.setStatus(this.statusText());
    this.anchors.forEach((c, i) => {
      const p = this.screen((c % this.ctx.map.w) + 0.5, Math.floor(c / this.ctx.map.w) + 0.5, 0.9);
      this.hud.placeZone(i, p.x, p.y);
    });
  }

  private statusText(): string {
    if (this.done) return '';
    if (this.play) return this.play.phase === 'drive' ? 'Driving.' : this.play.phase === 'rivals' ? 'Rivals are driving. Your lines are walls.' : '';
    const route = this.routes.get(this.selected) ?? [];
    const car = this.car(this.selected);
    if (!car) return '';
    if (route.length < 2) return `Drag from your ${car.kind === 'van' ? 'Robovan' : 'Cybercab'}. Battery ${car.battery}.`;
    const plugs = new Set(chargers(this.s, this.ctx));
    // replay the route the way playRound does: from step 1, dropping before picking, within the seats
    let drops = 0, picks = 0;
    const aboard = this.s.riders.filter((r) => r.state === 'aboard' && r.car === car.id);
    const waitingAt = this.s.riders.filter((r) => r.state === 'waiting');
    const taken = new Set<number>();
    for (const cell of route.slice(1)) {
      for (let i = aboard.length - 1; i >= 0; i--) if (aboard[i].dest === cell) { drops++; aboard.splice(i, 1); }
      for (const r of waitingAt) {
        if (r.at !== cell || taken.has(r.id)) continue;
        const used = aboard.reduce((n, x) => n + (x.group ? 3 : 1), 0);
        if (used + (r.group ? 3 : 1) > car.seats) continue;
        taken.add(r.id); picks++; aboard.push(r);
      }
    }
    const end = plugs.has(route[route.length - 1]) ? ' Ends on a charger.' : '';
    return `${route.length - 1} of ${car.battery} battery. Pickups ${picks}, drop-offs ${drops}.${end}`;
  }

  private display(): Display {
    const p = this.play;
    const s = this.s;
    const w = this.ctx.map.w;
    const xy = (c: Cell) => ({ x: c % w, y: Math.floor(c / w) });
    const along = (path: Cell[], f: number) => {
      const i = Math.max(0, Math.min(path.length - 1, Math.floor(f)));
      const j = Math.min(path.length - 1, i + 1);
      const a = xy(path[i]), b = xy(path[j]);
      const k = i === j ? 0 : Math.min(1, f - i);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    };
    const shown = p && p.phase === 'end' ? p.next : s;
    const plugSet = new Set(chargers(shown, this.ctx));
    const d: Display = {
      cars: [], rivals: [], riders: [], routes: [], owners: shown.zones.map((z) => z.owner),
      chargersOn: this.ctx.map.zones.map((z) => plugSet.has(z.charger)), cursor: -1,
    };
    // cars
    const driveF = p ? (p.phase === 'drive' ? p.t / DRIVE_STEP : 1e6) : 0;
    for (const c of shown.cars) {
      const drive = p && p.phase !== 'end' ? p.tl.drives.find((x) => x.car === c.id) : undefined;
      const pos = drive ? along(drive.path, driveF) : xy(c.at);
      let battery = c.battery - this.used(c.id);
      if (p && p.phase === 'drive' && drive) battery = c.battery - Math.min(drive.path.length - 1, Math.floor(driveF));
      else if (p) battery = p.next.cars.find((x) => x.id === c.id)?.battery ?? c.battery;
      d.cars.push({ id: c.id, kind: c.kind, ...pos, selected: !p && c.id === this.selected, battery: Math.max(0, battery), max: c.max });
    }
    // rivals
    for (const r of shown.rivals) {
      let pos = xy(r.at);
      if (p && p.phase !== 'end') {
        const mi = p.tl.rivalMoves.findIndex((m) => m.rival === r.id);
        const move = p.tl.rivalMoves[mi];
        if (p.phase === 'rivals' && mi === p.rival && move) pos = along(move.path, Math.max(0, p.t) / RIVAL_STEP);
        else pos = xy(p.rivalAt.get(r.id) ?? r.at);
      }
      d.rivals.push({ id: r.id, company: r.company, ...pos });
    }
    // riders
    const targeted = new Map<number, RivalId>();
    if (!p || p.phase === 'drive') for (const r of s.rivals) if (r.intent.target !== null) targeted.set(r.intent.target, r.company);
    const riders = p ? (p.phase === 'end' ? p.next.riders : [...p.riders.values()]) : s.riders;
    for (const r of riders) {
      const spot = this.view.riderSpot(r.at);
      d.riders.push({
        id: r.id, x: spot.x, y: spot.y, group: r.group, hue: RIDER_HUES[r.id % RIDER_HUES.length],
        patience: r.patience, maxPatience: this.ctx.bal.patience, aboard: r.state === 'aboard', dest: r.dest,
        targetedBy: targeted.get(r.id) ?? null,
      });
    }
    // routes: yours solid gold, rival plans dashed
    const mine: DisplayRoute[] = [];
    if (p && p.phase !== 'end') for (const dr of p.tl.drives) mine.push({ cells: dr.path, color: BRAND.you.color, dashed: false, width: 0.24 });
    if (!p) for (const [id, r] of this.routes) mine.push({ cells: r, color: id === this.selected ? BRAND.you.color : 0xc79a45, dashed: false, width: id === this.selected ? 0.28 : 0.22 });
    d.routes.push(...mine);
    if (!p || p.phase === 'drive') {
      for (const r of s.rivals) if (r.intent.path.length > 1) d.routes.push({ cells: r.intent.path, color: BRAND[r.company].color, dashed: true, width: 0.12 });
    }
    if (!p && this.keyCursor) {
      const r = this.routes.get(this.selected);
      if (r) d.cursor = r[r.length - 1];
    }
    return d;
  }

  // ------------------------------------------------------------ test hooks
  cellScreen(cell: Cell) {
    return this.screen((cell % this.ctx.map.w) + 0.5, Math.floor(cell / this.ctx.map.w) + 0.5, 0);
  }

  /** The greedy bot's routes for this round: the end-to-end test draws these like a player would. */
  suggest(): Routes { return greedyRoutes(this.s, this.ctx); }

  get busy() { return !!this.play; }
  get zonesWon() { return zonesOwned(this.s, 'you'); }

  destroy() {
    this.timers.forEach(clearTimeout);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('blur', this.onBlur);
    const c = this.deps.scene.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    this.hud.destroy();
    this.deps.scene.exitCity();
  }
}
