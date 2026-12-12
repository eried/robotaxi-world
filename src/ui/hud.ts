// City match HUD: top bar, bottom dock, side rails on wide screens, pad sheet, pause and result screens.
// Every overlay is created when opened and removed when closed, so no empty shells sit around.
import { h } from './dom';
import { renderCredits } from './credits';
import type { MatchState } from '../game/td/types';
import type { TdBalance } from '../game/td/types';
import type { Insets } from '../render/cityCamera';

export interface HudHandlers {
  pause(): void;
  startWave(): void;
  buyCab(): void;
  fastForward(on: boolean): void;
}

const RIVAL_NAMES: Record<string, string> = { oldYellow: 'Old Yellow', kerbside: 'Kerbside' };

export class Hud {
  readonly root = h('div', { class: 'city' });
  private top: HTMLElement;
  private cash: HTMLElement;
  private wave: HTMLElement;
  private trust: HTMLElement;
  private trustBar: HTMLElement;
  private dock: HTMLElement;
  private startBtn: HTMLButtonElement;
  private buyBtn: HTMLButtonElement;
  private ffBtn: HTMLButtonElement;
  private status: HTMLElement;
  private left: HTMLElement;
  private right: HTMLElement;
  private toasts: HTMLElement;
  private overlay: HTMLElement | null = null;
  private sheet: HTMLElement | null = null;
  private last = '';

  constructor(parent: HTMLElement, private name: string, private bal: TdBalance, on: HudHandlers) {
    const pause = h('button', { class: 'btn btn--round btn--ghost focusable', id: 'pause', 'aria-label': 'Pause', onclick: () => on.pause() }, h('span', { class: 'pause-glyph' }));
    this.cash = h('b', { id: 'cash' });
    this.wave = h('span', { id: 'wave' });
    this.trust = h('span', { id: 'trust' });
    this.trustBar = h('i');
    this.top = h('div', { class: 'cbar' }, pause,
      h('div', { class: 'cbar__name' }, name),
      h('div', { class: 'cbar__stat' }, h('small', null, 'Cash'), this.cash),
      h('div', { class: 'cbar__stat' }, h('small', null, 'Wave'), this.wave),
      h('div', { class: 'cbar__stat cbar__trust' }, h('small', null, 'Trust'), this.trust, h('div', { class: 'meter' }, this.trustBar)));
    this.startBtn = h('button', { class: 'btn btn--gold focusable', id: 'start-wave', onclick: () => on.startWave() }, 'Start wave') as HTMLButtonElement;
    this.buyBtn = h('button', { class: 'btn focusable', id: 'buy-cab', onclick: () => on.buyCab() }, `Buy cab ${bal.cabCost}`) as HTMLButtonElement;
    this.ffBtn = h('button', { class: 'btn btn--round focusable', id: 'ff', 'aria-label': 'Hold to fast forward' }, '>>') as HTMLButtonElement;
    const ffOn = (e: Event) => { e.preventDefault(); on.fastForward(true); this.ffBtn.classList.add('is-on'); };
    const ffOff = () => { on.fastForward(false); this.ffBtn.classList.remove('is-on'); };
    this.ffBtn.addEventListener('pointerdown', ffOn);
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.ffBtn.addEventListener(ev, ffOff);
    this.status = h('div', { class: 'cdock__status' });
    this.dock = h('div', { class: 'cdock' }, this.status, h('div', { class: 'cdock__row' }, this.startBtn, this.buyBtn, this.ffBtn));
    this.left = h('div', { class: 'crail crail--left' });
    this.right = h('div', { class: 'crail crail--right' });
    this.toasts = h('div', { class: 'ctoasts', 'aria-live': 'polite' });
    this.root.append(this.top, this.left, this.right, this.dock, this.toasts);
    parent.append(this.root);
  }

  /** Space the board must leave free, in CSS px. */
  insets(): Insets {
    const wide = window.innerWidth >= 1200;
    return {
      top: this.top.offsetHeight + 12,
      bottom: this.dock.offsetHeight + 12,
      left: wide ? this.left.offsetWidth + 16 : 0,
      right: wide ? this.right.offsetWidth + 16 : 0,
    };
  }

  update(s: MatchState, waves: number) {
    const build = s.phase === 'build';
    const waveNo = Math.min(waves, s.wave + (build ? 1 : 1));
    const key = `${s.cash}|${s.phase}|${s.wave}|${s.trust}|${Math.ceil(s.phaseT)}|${s.cabs.length}`;
    if (key !== this.last) {
      this.last = key;
      this.cash.textContent = String(s.cash);
      this.wave.textContent = `${waveNo}/${waves}`;
      this.trust.textContent = String(s.trust);
      this.trustBar.style.width = `${(s.trust / this.bal.trust) * 100}%`;
      this.trustBar.classList.toggle('is-low', s.trust <= 6);
      this.startBtn.hidden = !build;
      this.buyBtn.hidden = !build;
      this.ffBtn.hidden = !build;
      this.buyBtn.disabled = s.cash < this.bal.cabCost || s.cabs.length >= this.bal.fleetCap + 1;
      this.startBtn.textContent = build ? `Start wave ${s.wave + 1} · ${Math.max(0, Math.ceil(s.phaseT))}` : 'Start wave';
      const waiting = s.riders.filter((r) => r.state === 'waiting').length;
      this.status.textContent = build ? 'Build chargers, buy cabs, then go.' : `${waiting} waiting · tap one to send a cab now`;
    }
    // rails (wide screens only; CSS hides them on narrow ones)
    if (window.innerWidth >= 1200) {
      const fleet = s.cabs.filter((c) => !c.gold).map((c) => `<li><span>Cab ${c.id}</span><i style="width:${Math.round(c.battery)}%" class="${c.battery < 20 ? 'is-low' : ''}"></i><em>${c.mode === 'charging' ? 'charging' : c.mode === 'stalled' ? 'flat' : c.mode === 'queued' ? 'queued' : ''}</em></li>`).join('');
      const html = `<div class="panel__eyebrow">Fleet</div><ul class="fleet">${fleet}</ul>`;
      if (this.left.innerHTML !== html) this.left.innerHTML = html;
      const counts: Record<string, number> = {};
      for (const r of s.rivals) counts[r.company] = (counts[r.company] ?? 0) + 1;
      const rivals = Object.entries(counts).map(([k, n]) => `<li class="rv rv--${k}">${RIVAL_NAMES[k] ?? k} <b>${n}</b></li>`).join('') || '<li>None on the board.</li>';
      const html2 = `<div class="panel__eyebrow">Rivals</div><ul class="rivals">${rivals}</ul>`;
      if (this.right.innerHTML !== html2) this.right.innerHTML = html2;
    }
  }

  toast(text: string, hold = 2600) {
    const t = h('div', { class: 'toast', html: text });
    this.toasts.append(t);
    while (this.toasts.children.length > 2) this.toasts.firstElementChild!.remove();
    setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 400); }, hold);
  }

  openSheet(title: string, body: string, actions: { label: string; gold?: boolean; disabled?: boolean; onClick(): void }[]) {
    this.closeSheet();
    const btns = actions.map((a) => h('button', { class: `btn ${a.gold ? 'btn--gold' : ''} focusable`, disabled: a.disabled, onclick: a.onClick }, a.label));
    this.sheet = h('div', { class: 'sheet', role: 'dialog' },
      h('div', { class: 'panel__eyebrow' }, title), h('p', null, body), h('div', { class: 'sheet__row' }, ...btns));
    this.root.append(this.sheet);
    (btns[0] as HTMLButtonElement | undefined)?.focus({ preventScroll: true });
  }

  closeSheet() { this.sheet?.remove(); this.sheet = null; }
  get sheetOpen() { return !!this.sheet; }
  get overlayOpen() { return !!this.overlay; }

  private showOverlay(cls: string, ...children: (Node | string)[]) {
    this.closeOverlay();
    this.closeSheet();
    this.overlay = h('div', { class: `screen cscreen ${cls}` }, h('div', { class: 'cscreen__box' }, ...children));
    this.root.append(this.overlay);
    this.overlay.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  closeOverlay() { this.overlay?.remove(); this.overlay = null; }

  showPause(a: {
    resume(): void; restart(): void; quit(): void; muted: boolean; toggleMute(): boolean }) {
    this.ffBtn.classList.remove('is-on');
    const credits = h('div', { class: 'cscreen__credits', hidden: true }, renderCredits());
    const mute = h('button', { class: 'btn focusable', onclick: () => { mute.textContent = a.toggleMute() ? 'Sound: off' : 'Sound: on'; } }, a.muted ? 'Sound: off' : 'Sound: on');
    this.showOverlay('cscreen--pause',
      h('h2', null, 'Paused'),
      h('button', { class: 'btn btn--gold focusable', id: 'resume', onclick: a.resume }, 'Resume'),
      h('button', { class: 'btn focusable', onclick: a.restart }, `Restart ${this.name}`),
      mute,
      h('button', { class: 'btn focusable', onclick: () => { credits.hidden = !credits.hidden; } }, 'Credits'),
      credits,
      h('button', { class: 'btn btn--ghost focusable', id: 'quit', onclick: a.quit }, 'Quit to title'));
  }

  showResult(r: { won: boolean; stars: number; fares: number; par: number; line: string; retry(): void; quit(): void }) {
    const stars = h('div', { class: 'stars', 'aria-label': `${r.stars} of 3 stars` },
      ...[0, 1, 2].map((i) => h('span', { class: i < r.stars ? 'is-on' : '' }, '★')));
    this.showOverlay('cscreen--result',
      h('h2', null, r.won ? `${this.name} cleared.` : `${this.name} lost.`),
      stars,
      h('p', null, `Fares ${r.fares}. Par ${r.par}.`),
      h('p', { class: 'cscreen__line' }, r.line),
      h('button', { class: 'btn btn--gold focusable', id: 'retry', onclick: r.retry }, r.won ? 'Play again' : 'Try again'),
      h('button', { class: 'btn btn--ghost focusable', onclick: r.quit }, 'Title'));
  }

  destroy() { this.root.remove(); }
}

