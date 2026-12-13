// City match HUD: top bar, zone chips over the board, rival speech bubbles, the dock with your cars and Drive,
// plus pause and result screens. Overlays are created when opened and removed when closed.
import { h } from './dom';
import { renderCredits } from './credits';
import type { Insets } from '../render/cityCamera';
import { BRAND } from '../game/turf/brand';
import { COMPANIES, RIVALS, type Car, type RivalId, type TurfBalance, type TurfState, type Company } from '../game/turf/types';

export interface HudHandlers {
  pause(): void;
  drive(): void;
  undo(): void;
  selectCar(id: number): void;
}

export class Hud {
  readonly root = h('div', { class: 'city' });
  private top: HTMLElement;
  private round: HTMLElement;
  private zonesWon: HTMLElement;
  private dock: HTMLElement;
  private cars: HTMLElement;
  private driveBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private status: HTMLElement;
  private zlayer = h('div', { class: 'zlayer' });
  private blayer = h('div', { class: 'blayer' });
  private chips: HTMLElement[] = [];
  private toasts: HTMLElement;
  private overlay: HTMLElement | null = null;
  private lastCars = '';

  constructor(parent: HTMLElement, private name: string, zoneNames: string[], private bal: TurfBalance, private on: HudHandlers) {
    const pause = h('button', { class: 'btn btn--round btn--ghost focusable', id: 'pause', 'aria-label': 'Pause', onclick: () => on.pause() }, h('span', { class: 'pause-glyph' }));
    this.round = h('span', { id: 'round' });
    this.zonesWon = h('b', { id: 'zones' });
    const legend = h('div', { class: 'cbar__legend' }, ...RIVALS.map((id) => h('span', { style: `--c:${BRAND[id].css}` }, BRAND[id].name)));
    this.top = h('div', { class: 'cbar' }, pause,
      h('div', { class: 'cbar__name' }, name),
      legend,
      h('div', { class: 'cbar__stat' }, h('small', null, 'Round'), this.round),
      h('div', { class: 'cbar__stat' }, h('small', null, 'Zones'), this.zonesWon));
    this.cars = h('div', { class: 'cdock__cars' });
    this.undoBtn = h('button', { class: 'btn focusable', id: 'undo', onclick: () => on.undo() }, 'Undo') as HTMLButtonElement;
    this.driveBtn = h('button', { class: 'btn btn--gold focusable', id: 'drive', onclick: () => on.drive() }, 'Drive') as HTMLButtonElement;
    this.status = h('div', { class: 'cdock__status' });
    this.dock = h('div', { class: 'cdock' }, this.status, h('div', { class: 'cdock__row' }, this.cars, this.undoBtn, this.driveBtn));
    this.toasts = h('div', { class: 'ctoasts', 'aria-live': 'polite' });
    this.chips = zoneNames.map((n) => {
      const chip = h('div', { class: 'zchip' }, h('span', { class: 'zchip__name' }, n), h('div', { class: 'zbar' }, h('i', { class: 'zbar__you' }), h('i', { class: 'zbar__rival' })));
      this.zlayer.append(chip);
      return chip;
    });
    this.root.append(this.zlayer, this.blayer, this.top, this.dock, this.toasts);
    parent.append(this.root);
  }

  /** Space the board must leave free, in CSS px. */
  insets(): Insets {
    this.toasts.style.setProperty('--toast-bottom', `${this.dock.offsetHeight + 24}px`);
    return { top: this.top.offsetHeight + 14, bottom: this.dock.offsetHeight + 14, left: 0, right: 0 };
  }

  setStatus(text: string) { if (this.status.textContent !== text) this.status.textContent = text; }

  /** Turn controls: disabled while a round plays back. */
  setBusy(busy: boolean, anyRoute: boolean, canUndo: boolean) {
    this.driveBtn.disabled = busy;
    this.undoBtn.disabled = busy || !canUndo;
    const label = anyRoute ? 'Drive' : 'Skip turn';
    if (this.driveBtn.textContent !== label) this.driveBtn.textContent = label;
  }

  update(s: TurfState, selected: number, used: Record<number, number>) {
    this.round.textContent = `${s.round}/${this.bal.rounds}`;
    this.zonesWon.textContent = `${s.zones.filter((z) => z.owner === 'you').length}/${this.bal.winZones}`;
    const key = s.cars.map((c) => `${c.id}:${c.battery}:${used[c.id] ?? 0}:${c.id === selected}`).join('|');
    if (key !== this.lastCars) {
      this.lastCars = key;
      this.cars.innerHTML = '';
      for (const c of s.cars) this.cars.append(this.carChip(c, selected, used[c.id] ?? 0));
    }
    s.zones.forEach((z, i) => {
      const chip = this.chips[i];
      const best: RivalId = RIVALS.reduce((a, b) => (z.sat[b] > z.sat[a] ? b : a), RIVALS[0]);
      const you = chip.querySelector<HTMLElement>('.zbar__you')!, riv = chip.querySelector<HTMLElement>('.zbar__rival')!;
      you.style.width = `${Math.min(100, (z.sat.you / this.bal.conquerAt) * 100)}%`;
      riv.style.width = `${Math.min(100, (z.sat[best] / this.bal.conquerAt) * 100)}%`;
      riv.style.background = BRAND[best].css;
      chip.style.borderColor = z.owner ? BRAND[z.owner].css : '';
      chip.classList.toggle('is-owned', !!z.owner);
      chip.title = COMPANIES.map((c) => `${BRAND[c].name} ${z.sat[c]}`).join(', ');
    });
  }

  private carChip(c: Car, selected: number, used: number): HTMLElement {
    const left = c.battery - used;
    return h('button', { class: `carchip focusable ${c.id === selected ? 'is-on' : ''}`, 'data-car': String(c.id), onclick: () => this.on.selectCar(c.id) },
      h('span', null, c.kind === 'van' ? 'Robovan' : 'Cybercab'),
      h('div', { class: 'carchip__bat' }, h('i', { style: `width:${(left / c.max) * 100}%`, class: left / c.max < 0.25 ? 'is-low' : '' })),
      h('small', null, `${left}/${c.max}`));
  }

  placeZone(i: number, x: number, y: number) {
    this.chips[i].style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
  }

  bubble(text: string, x: number, y: number, company: Company, hold = 2400) {
    const b = h('div', { class: 'bubble', style: `left:${Math.round(x)}px;top:${Math.round(y)}px;--c:${BRAND[company].css}` }, h('b', null, BRAND[company].name), h('span', null, text));
    this.blayer.append(b);
    while (this.blayer.children.length > 4) this.blayer.firstElementChild!.remove();
    setTimeout(() => { b.classList.add('is-out'); setTimeout(() => b.remove(), 400); }, hold);
  }

  toast(text: string, hold = 2600) {
    const t = h('div', { class: 'toast', html: text });
    this.toasts.append(t);
    while (this.toasts.children.length > 2) this.toasts.firstElementChild!.remove();
    setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 400); }, hold);
  }

  /** Drops toasts and bubbles: on restart, and when the screen changes size and their anchors move. */
  clearTransient(toasts = true) {
    this.blayer.innerHTML = '';
    if (toasts) this.toasts.innerHTML = '';
  }

  get overlayOpen() { return !!this.overlay; }

  private showOverlay(cls: string, ...children: (Node | string)[]) {
    this.closeOverlay();
    this.overlay = h('div', { class: `screen cscreen ${cls}` }, h('div', { class: 'cscreen__box' }, ...children));
    this.root.append(this.overlay);
    this.overlay.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  closeOverlay() { this.overlay?.remove(); this.overlay = null; }

  showPause(a: { resume(): void; restart(): void; quit(): void; muted: boolean; toggleMute(): boolean }) {
    const credits = h('div', { class: 'cscreen__credits', hidden: true }, renderCredits());
    const mute = h('button', { class: 'btn focusable', onclick: () => { mute.textContent = a.toggleMute() ? 'Sound: off' : 'Sound: on'; } }, a.muted ? 'Sound: off' : 'Sound: on');
    this.showOverlay('cscreen--pause',
      h('h2', null, 'Paused'),
      h('p', null, 'Drag from your car through a rider, then on to their pin. Your line is a wall for the rivals until your next turn.'),
      h('button', { class: 'btn btn--gold focusable', id: 'resume', onclick: a.resume }, 'Resume'),
      h('button', { class: 'btn focusable', onclick: a.restart }, `Restart ${this.name}`),
      mute,
      h('button', { class: 'btn focusable', onclick: () => { credits.hidden = !credits.hidden; } }, 'Credits'),
      credits,
      h('button', { class: 'btn btn--ghost focusable', id: 'quit', onclick: a.quit }, 'Quit to title'));
  }

  showResult(r: { won: boolean; stars: number; title: string; stats: string; line: string; retry(): void; quit(): void }) {
    const stars = h('div', { class: 'stars', 'aria-label': `${r.stars} of 3 stars` },
      ...[0, 1, 2].map((i) => h('span', { class: i < r.stars ? 'is-on' : '' }, '★')));
    this.showOverlay('cscreen--result',
      h('h2', null, r.title),
      stars,
      h('p', null, r.stats),
      h('p', { class: 'cscreen__line' }, r.line),
      h('button', { class: 'btn btn--gold focusable', id: 'retry', onclick: r.retry }, r.won ? 'Play again' : 'Try again'),
      h('button', { class: 'btn btn--ghost focusable', onclick: r.quit }, 'Title'));
  }

  destroy() { this.root.remove(); }
}
