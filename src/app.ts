// Game controller: connects pure rules, the 3D scene, UI panels, audio and input.
import {
  BALANCE, buy, canAfford, canRestart, cityCost, cityIncome, completedContinents, completedCorridors,
  fleetTotals, incomeGain, learnedLevel, newGame, ownedCityIds, purchaseCost, restart, skillCost, skillLevel,
  tick, totalIncome, totalSkillLevels, vehicleCost, xpForLevel, type GameState, type Purchase,
} from './game/rules';
import {
  CITIES, CITY_BY_ID, CODEX, CONTINENTS, CORRIDORS, SKILLS, SKILL_INFO, START_CITY_SUGGESTIONS,
  TRAIT_INFO, VEHICLES, VEHICLE_INFO, type SkillId, type Trait, type VehicleType,
} from './game/world';
import { createScene, type SceneApi } from './render/scene';
import { renderThumbs } from './render/thumbs';
import { Audio } from './audio/audio';
import { h, icon } from './ui/dom';
import { fmt, fmtTime } from './core/format';
import { load, save, remove } from './core/storage';
import { qualityFor, type Quality } from './core/quality';
import { animate, drawDonut, drawLine, drawStacked, CHART_COLORS } from './ui/charts';
import { renderCredits } from './ui/credits';
import { SAVE_KEY, SETTINGS_KEY } from './config';

type Tab = 'city' | 'skills' | 'stats' | 'codex' | 'menu';
const TABS: { id: Tab; label: string; icon: Parameters<typeof icon>[0] }[] = [
  { id: 'city', label: 'Cities', icon: 'globe' },
  { id: 'skills', label: 'Skills', icon: 'skills' },
  { id: 'stats', label: 'Stats', icon: 'stats' },
  { id: 'codex', label: 'Codex', icon: 'codex' },
  { id: 'menu', label: 'Menu', icon: 'menu' },
];
const CITY_INDEX: Record<string, number> = Object.fromEntries(CITIES.map((c, i) => [c.id, i]));

interface SaveFile { v: 1; state: GameState; savedAt: number }
interface Settings { muted: boolean }

export class App {
  scene!: SceneApi;
  state: GameState | null = null;
  audio = new Audio();
  mode: 'title' | 'pick' | 'play' = 'title';
  selected = -1;
  tab: Tab | null = null;
  fps = 60;
  private fpsLow = 0;
  private thumbs: Record<string, string> = {};
  private settings: Settings = load<Settings>(SETTINGS_KEY) ?? { muted: false };
  private ui: HTMLElement;
  private canvas: HTMLCanvasElement;
  private els!: {
    hud: HTMLElement; miles: HTMLElement; rate: HTMLElement; chips: HTMLElement; goal: HTMLElement;
    nav: HTMLElement; panel: HTMLElement; panelHead: HTMLElement; panelBody: HTMLElement;
    toasts: HTMLElement; floats: HTMLElement; tag: HTMLElement; top: HTMLElement; mute: HTMLButtonElement;
    title: HTMLElement; picker: HTMLElement;
  };
  private updaters: (() => void)[] = [];
  private shownMiles = 0;
  private time = 0;
  private last = performance.now();
  private rideAcc: Record<string, number> = {};
  private floatsBudget = 0;
  private lastSave = 0;
  private pickCity = -1;
  private focusIndex = -1;
  private chartStop: (() => void) | null = null;
  private resetArmed = false;
  private quality: Quality;
  private frames = 0;
  private fpsT = 0;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement, quality: Quality) {
    this.canvas = canvas;
    this.ui = ui;
    this.quality = quality;
    this.audio.muted = this.settings.muted;
  }

  async init(progress: (p: number, label: string) => void) {
    this.scene = await createScene(this.canvas, this.quality, progress);
    this.thumbs = renderThumbs(this.scene.renderer, this.scene.models, this.scene.envMap);
    this.buildUi();
    this.bindInput();
    const saved = load<SaveFile>(SAVE_KEY);
    if (saved?.v === 1 && saved.state?.cities) {
      this.state = saved.state;
      this.applyOffline(saved.savedAt);
    }
    this.scene.camera.dist = 3.6;
    this.scene.camera.lat = 18;
    this.showTitle();
    window.addEventListener('resize', () => this.scene.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.persist(); });
    window.addEventListener('pagehide', () => this.persist());
    this.exposeDebug();
    requestAnimationFrame(this.loop);
  }

  // ======================================================== UI construction
  private buildUi() {
    const hud = h('div', { class: 'hud is-hidden' },
      h('div', { class: 'hud__label' }, 'Fleet miles'),
      h('div', { class: 'hud__miles', id: 'miles' }, '0'),
      h('div', { class: 'hud__rate', id: 'rate' }, '+0 mi/s'),
      h('div', { class: 'hud__chips', id: 'chips' }),
      h('div', { class: 'chip chip--teal', id: 'goal', style: 'margin-top:8px;align-self:flex-start' }),
    );
    const mute = h('button', { class: 'btn btn--round focusable', 'aria-label': 'Toggle sound', onclick: () => this.toggleMute() }) as HTMLButtonElement;
    const top = h('div', { class: 'topright is-hidden' }, mute);
    const nav = h('nav', { class: 'nav is-hidden', 'aria-label': 'Main' },
      ...TABS.map((t) => {
        const b = h('button', { class: 'nav__btn focusable', 'data-tab': t.id, onclick: () => this.openTab(this.tab === t.id ? null : t.id) },
          icon(t.icon), t.label, h('span', { class: 'dot' }));
        return b;
      }),
    );
    const panelHead = h('div', { class: 'panel__head' });
    const panelBody = h('div', { class: 'panel__body' });
    // phone only: the sheet rests low so the globe stays visible; the grip pulls it up
    const grip = h('button', { class: 'panel__grip focusable', 'aria-label': 'Expand panel', onclick: () => panel.classList.toggle('is-tall') }, h('i'));
    const panel = h('aside', { class: 'panel is-hidden' }, grip, panelHead, panelBody);
    const toasts = h('div', { class: 'toasts', 'aria-live': 'polite' });
    const floats = h('div', { class: 'floats' });
    const tag = h('div', { class: 'citytag is-hidden' });
    const title = h('div', { class: 'screen title is-hidden' });
    const picker = h('div', { class: 'picker is-hidden' });
    this.ui.append(floats, tag, hud, top, panel, nav, toasts, title, picker);
    this.els = {
      hud, miles: hud.querySelector('#miles')!, rate: hud.querySelector('#rate')!, chips: hud.querySelector('#chips')!,
      goal: hud.querySelector('#goal')!, nav, panel, panelHead, panelBody, toasts, floats, tag, top, mute, title, picker,
    };
    this.renderMute();
  }

  private renderMute() {
    this.els.mute.innerHTML = '';
    this.els.mute.append(icon(this.audio.muted ? 'mute' : 'sound'));
  }

  private toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    this.settings.muted = this.audio.muted;
    save(SETTINGS_KEY, this.settings);
    this.renderMute();
    if (this.tab === 'menu') this.renderPanel();
  }

  // ======================================================== screens
  private showTitle() {
    this.mode = 'title';
    const t = this.els.title;
    t.innerHTML = '';
    const hasSave = !!this.state;
    const play = h('button', { class: 'btn btn--gold focusable', id: 'play', onclick: () => this.onPlay() }, hasSave ? 'Continue' : 'Play');
    t.append(
      h('div', { class: 'title__logo' },
        h('div', { class: 'title__kicker' }, 'A fan-made robotaxi game'),
        h('div', { class: 'title__name' }, 'Robotaxi', h('br'), 'World'),
        h('div', { class: 'title__tag' }, 'Start with one gold cab and put the whole planet on autopilot.'),
      ),
      h('div', { class: 'title__actions' },
        play,
        h('button', { class: 'btn focusable', id: 'credits', onclick: () => this.showCredits() }, 'Credits'),
      ),
      h('div', { class: 'title__foot' }, 'Fan-made concept. Not affiliated with Tesla.'),
    );
    t.classList.remove('is-hidden');
    this.els.top.classList.remove('is-hidden');
    this.focusIndex = -1;
    // globe sits low on the title so the logo reads against space
    this.scene.camera.setViewShift(0, 0.3);
  }

  // credits get their own screen: no game state needed, nothing else opens behind it
  private showCredits() {
    this.audio.start();
    this.audio.click();
    const t = this.els.title;
    t.innerHTML = '';
    t.append(
      h('div', { class: 'title__credits' },
        h('div', { class: 'panel__eyebrow' }, 'Credits'),
        renderCredits(),
        h('button', { class: 'btn btn--gold focusable', id: 'credits-back', style: 'margin-top:16px', onclick: () => { this.audio.click(); this.showTitle(); } }, 'Back'),
      ),
    );
    this.focusIndex = -1;
  }

  private onPlay() {
    this.audio.start();
    this.audio.click();
    this.els.title.classList.add('is-hidden');
    if (this.state) this.enterPlay(false);
    else this.showPicker();
  }

  private showPicker() {
    this.mode = 'pick';
    this.scene.camera.setViewShift(0, -0.12);
    const p = this.els.picker;
    p.innerHTML = '';
    const list = h('div', { class: 'picker__list' });
    for (const id of START_CITY_SUGGESTIONS) {
      list.append(h('button', { class: 'btn focusable', 'data-city': id, onclick: () => this.pickStart(CITY_INDEX[id]) }, CITY_BY_ID[id].name));
    }
    const go = h('button', { class: 'btn btn--gold focusable', id: 'start-here', disabled: true, onclick: () => this.confirmStart() }, 'Pick a city');
    p.append(
      h('div', { class: 'picker__title' }, 'Pick where your first cab starts'),
      h('div', { class: 'picker__sub' }, 'Tap the globe or use the list. Any city works.'),
      list, go,
    );
    p.classList.remove('is-hidden');
    this.scene.camera.flyTo(25, -20, 2.9, 2);
    this.pickStart(CITY_INDEX[START_CITY_SUGGESTIONS[0]]);
  }

  private pickStart(i: number) {
    if (i < 0) return;
    this.pickCity = i;
    this.audio.cityChime(i);
    const c = CITIES[i];
    this.scene.markers.setSelected(i);
    this.scene.camera.flyTo(c.lat, c.lon, 2.6, 1.4);
    const go = this.els.picker.querySelector<HTMLButtonElement>('#start-here')!;
    go.disabled = false;
    go.textContent = `Start in ${c.name}`;
    this.els.picker.querySelectorAll<HTMLElement>('[data-city]').forEach((b) => b.classList.toggle('is-selected', b.dataset.city === c.id));
  }

  private confirmStart() {
    if (this.pickCity < 0) return;
    this.state = newGame(CITIES[this.pickCity].id);
    this.els.picker.classList.add('is-hidden');
    this.audio.fanfare();
    this.enterPlay(true);
  }

  private enterPlay(fresh: boolean) {
    this.mode = 'play';
    this.scene.camera.setViewShift(0, 0);
    const s = this.state!;
    this.shownMiles = s.miles;
    this.els.hud.classList.remove('is-hidden');
    this.els.nav.classList.remove('is-hidden');
    this.els.top.classList.remove('is-hidden');
    this.scene.syncWorld(s.cities);
    const start = CITY_INDEX[s.startCity];
    this.select(start, true);
    if (fresh) {
      this.toast(`Your first <b>Cybercab</b> is driving in <b>${CITY_BY_ID[s.startCity].name}</b>.`);
      setTimeout(() => this.toast('Rides pay <b>miles</b>. Spend them on more cars.'), 2600);
    }
  }

  // ======================================================== selection + tabs
  select(i: number, fly = true) {
    this.selected = i;
    this.scene.markers.setSelected(i);
    if (i >= 0) {
      const c = CITIES[i];
      this.audio.cityChime(i);
      // owned cities open as a close diorama (skyline and traffic); unowned ones keep the wider browsing view
      if (fly) this.scene.camera.flyTo(c.lat, c.lon, this.state && c.id in this.state.cities ? 1.12 : Math.min(this.scene.camera.dist, 1.75), 1.4);
      this.openTab('city');
    }
  }

  openTab(tab: Tab | null) {
    if (tab !== this.tab) this.audio.click();
    this.tab = tab;
    this.els.nav.querySelectorAll<HTMLElement>('.nav__btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
    this.els.panel.classList.toggle('is-hidden', !tab);
    this.els.top.classList.toggle('is-under-panel', !!tab);
    this.updateViewShift();
    this.resetArmed = false;
    if (tab) this.renderPanel();
  }

  private updateViewShift() {
    const portrait = window.innerWidth < 720 || window.innerWidth / window.innerHeight < 0.8;
    if (!this.tab) this.scene.camera.setViewShift(0, 0);
    else if (portrait) this.scene.camera.setViewShift(0, -0.2);
    else this.scene.camera.setViewShift(-Math.min(0.2, 240 / window.innerWidth), 0);
  }

  // ======================================================== panels
  private renderPanel() {
    const s = this.state;
    if (!s || !this.tab) return;
    this.chartStop?.();
    this.chartStop = null;
    this.updaters = [];
    const head = this.els.panelHead, body = this.els.panelBody;
    head.innerHTML = '';
    body.innerHTML = '';
    const close = h('button', { class: 'btn btn--round btn--ghost focusable', 'aria-label': 'Close', onclick: () => this.back() }, icon('close'));
    const titles = h('div', { class: 'panel__titles' });
    head.append(titles, close);
    switch (this.tab) {
      case 'city': this.renderCity(titles, body); break;
      case 'skills': this.renderSkills(titles, body); break;
      case 'stats': this.renderStats(titles, body); break;
      case 'codex': this.renderCodex(titles, body); break;
      case 'menu': this.renderMenu(titles, body); break;
    }
    body.scrollTop = 0;
    this.focusIndex = -1;
    this.refreshPanel();
  }

  private refreshPanel() { for (const u of this.updaters) u(); }

  private buyButton(p: Purchase, label?: string): HTMLButtonElement {
    const fill = h('i', { class: 'buy__fill' });
    const costEl = h('span', { class: 'buy__cost' });
    const gainEl = h('em', { class: 'buy__gain' });
    const btn = h('button', { class: 'buy focusable', onclick: () => this.purchase(p, btn) }, label ? h('small', null, label) : null, costEl, gainEl, fill) as HTMLButtonElement;
    let tick = 0;
    let gain = 0;
    this.updaters.push(() => {
      const s = this.state!;
      const cost = purchaseCost(s, p);
      costEl.textContent = `${fmt(cost)} mi`;
      // the gain needs a full income recompute for cities and skills; refresh it about once a second
      if (tick++ % 5 === 0) gain = incomeGain(s, p);
      const useless = p.kind === 'skill' && gain <= 0;
      gainEl.textContent = useless ? 'no effect yet' : `+${fmt(gain)}/s`;
      const ok = canAfford(s, p) && !useless;
      btn.disabled = !ok;
      btn.classList.toggle('is-useless', useless);
      fill.style.width = `${Math.min(100, (s.miles / cost) * 100)}%`;
      btn.title = useless ? 'Own a city that uses this first' : ok ? 'Buy' : `Ready in ${fmtTime((cost - s.miles) / Math.max(1e-9, totalIncome(s)))}`;
    });
    return btn;
  }

  private renderCity(titles: HTMLElement, body: HTMLElement) {
    const s = this.state!;
    if (this.selected < 0) {
      titles.append(h('div', { class: 'panel__eyebrow' }, 'Your cities'), h('div', { class: 'panel__title' }, `${ownedCityIds(s).length} of 40 cities`),
        h('div', { class: 'panel__sub' }, 'Tap one on the globe to open it.'));
      for (const id of ownedCityIds(s)) {
        const c = CITY_BY_ID[id];
        const inc = h('div', { class: 'row__desc' });
        this.updaters.push(() => (inc.textContent = `+${fmt(cityIncome(this.state!, id))} mi/s`));
        body.append(h('div', { class: 'row', onclick: () => this.select(CITY_INDEX[id]) },
          h('div', { class: 'row__main' }, h('div', { class: 'row__name' }, c.name), inc),
          h('button', { class: 'btn btn--small focusable', onclick: () => this.select(CITY_INDEX[id]) }, 'Open')));
      }
      return;
    }
    const c = CITIES[this.selected];
    const owned = c.id in s.cities;
    const sub = h('div', { class: 'panel__sub' });
    this.updaters.push(() => {
      sub.textContent = owned ? `+${fmt(cityIncome(this.state!, c.id))} miles per second` : 'Not yours yet';
    });
    titles.append(h('div', { class: 'panel__eyebrow' }, CONTINENTS[c.continent]), h('div', { class: 'panel__title' }, c.name), sub);
    body.append(h('div', { class: 'traits' }, ...c.traits.map((t) => h('span', { class: 'chip chip--teal' }, `${TRAIT_INFO[t].icon} ${TRAIT_INFO[t].label}`))));

    if (!owned) {
      const corridors = CORRIDORS.filter((k) => k.cities.includes(c.id));
      body.append(
        h('div', { class: 'section-label' }, 'Expand'),
        h('div', { class: 'row' },
          h('div', { class: 'row__icon' }, h('img', { src: this.thumbs.cab, alt: '' })),
          h('div', { class: 'row__main' }, h('div', { class: 'row__name' }, `Launch in ${c.name}`),
            h('div', { class: 'row__desc' }, `Comes with one Cybercab. Each city you own adds ${Math.round(BALANCE.network.perCity * 100)}% to all of them.`)),
          this.buyButton({ kind: 'city', city: c.id }, 'Launch')),
      );
      if (corridors.length) {
        body.append(h('div', { class: 'section-label' }, 'Corridors'));
        for (const k of corridors) {
          const have = k.cities.filter((id) => id in s.cities).length;
          body.append(h('div', { class: 'row' }, h('div', { class: 'row__main' },
            h('div', { class: 'row__name' }, k.name, h('span', { class: 'row__count' }, `${have}/${k.cities.length}`)),
            h('div', { class: 'row__desc' }, k.cities.map((id) => CITY_BY_ID[id].name).join(' · ') + ` · finish it for +${BALANCE.corridorBonus * 100}%`))));
        }
      }
      if (c.traits.length === 2) body.append(h('div', { class: 'notice', style: 'margin-top:12px' }, 'There is a codex entry hidden here.'));
    } else {
      body.append(h('div', { class: 'section-label' }, 'Fleet'));
      body.append(h('div', { class: 'veh-grid' }, ...VEHICLES.map((v) => this.vehicleRow(c.id, v))));
      const corridors = CORRIDORS.filter((k) => k.cities.includes(c.id));
      if (corridors.length) {
        body.append(h('div', { class: 'section-label' }, 'Corridors'));
        for (const k of corridors) {
          const have = k.cities.filter((id) => id in s.cities).length;
          const done = have === k.cities.length;
          body.append(h('div', { class: 'row' }, h('div', { class: 'row__main' },
            h('div', { class: 'row__name' }, k.name, h('span', { class: 'row__count' }, done ? 'Complete' : `${have}/${k.cities.length}`)),
            h('div', { class: 'row__desc' }, k.cities.map((id) => CITY_BY_ID[id].name).join(' · ')),
            h('div', { class: 'bar bar--gold' }, h('i', { style: `width:${(have / k.cities.length) * 100}%` })))));
        }
      }
    }
    const close = this.scene.camera.dist < 1.2;
    body.append(h('div', { style: 'margin-top:16px;display:flex;gap:8px' },
      h('button', { class: 'btn btn--small focusable', onclick: () => this.zoomCity(!close) }, icon(close ? 'zoomOut' : 'zoom'), close ? 'Back to orbit' : 'Street view')));
  }

  private zoomCity(close: boolean) {
    if (this.selected < 0) return;
    const c = CITIES[this.selected];
    this.scene.camera.flyTo(c.lat, c.lon, close ? 1.022 : 2.4, 2.2);
    this.audio.click();
    setTimeout(() => this.tab === 'city' && this.renderPanel(), 50);
  }

  private vehicleRow(city: string, v: VehicleType): HTMLElement {
    const info = VEHICLE_INFO[v];
    const count = h('span', { class: 'row__count' });
    const desc = h('div', { class: 'row__desc' });
    this.updaters.push(() => {
      const s = this.state!;
      count.textContent = `×${s.cities[city][v]}`;
      if (v === 'optimus') desc.textContent = `${info.blurb} +${Math.round(BALANCE.vehicles.optimus.cityBoost * 100)}% each.`;
      else {
        const aff = (BALANCE.affinity as Record<string, Record<string, number>>)[v];
        const bonus = CITY_BY_ID[city].traits.find((t) => aff?.[t]);
        desc.textContent = `${info.blurb}${bonus ? ` ×${aff[bonus]} here (${TRAIT_INFO[bonus as Trait].label}).` : ''}`;
      }
    });
    return h('div', { class: 'row row--veh' },
      h('div', { class: 'row__icon' }, h('img', { src: this.thumbs[v], alt: '' })),
      h('div', { class: 'row__main' }, h('div', { class: 'row__name' }, info.label, count), desc),
      this.buyButton({ kind: 'vehicle', city, vehicle: v }));
  }

  private renderSkills(titles: HTMLElement, body: HTMLElement) {
    titles.append(h('div', { class: 'panel__eyebrow' }, 'Skills'), h('div', { class: 'panel__title' }, 'Skills'),
      h('div', { class: 'panel__sub' }, 'Miles driven in snow teach snow to every city. Train to learn faster.'));
    for (const k of SKILLS) {
      const lvl = h('span', { class: 'row__count' });
      const bar = h('i');
      const desc = h('div', { class: 'row__desc' });
      this.updaters.push(() => {
        const s = this.state!;
        const L = skillLevel(s, k);
        lvl.textContent = `Lv ${L}`;
        const learned = learnedLevel(s.skillXp[k]);
        const a = xpForLevel(learned), b = xpForLevel(learned + 1);
        bar.style.width = `${Math.min(100, ((s.skillXp[k] - a) / (b - a)) * 100)}%`;
        const t = k as Trait;
        const idle = TRAIT_INFO[t] && !ownedCityIds(s).some((id) => CITY_BY_ID[id].traits.includes(t));
        desc.textContent = idle ? `${SKILL_INFO[k].blurb} Useless until you own a ${TRAIT_INFO[t].icon} ${TRAIT_INFO[t].label.toLowerCase()} city.` : `${SKILL_INFO[k].blurb} ${effectText(k, L)}`;
      });
      body.append(h('div', { class: 'row' },
        h('div', { class: 'row__main' }, h('div', { class: 'row__name' }, SKILL_INFO[k].label, lvl), desc, h('div', { class: 'bar' }, bar)),
        this.buyButton({ kind: 'skill', skill: k }, 'Train')));
    }
  }

  private renderStats(titles: HTMLElement, body: HTMLElement) {
    const s = this.state!;
    titles.append(h('div', { class: 'panel__eyebrow' }, 'Telemetry'), h('div', { class: 'panel__title' }, 'Stats'));
    const grid = h('div', { class: 'stat-grid' });
    const stat = (k: string, f: () => string) => {
      const v = h('div', { class: 'stat__v' });
      this.updaters.push(() => (v.textContent = f()));
      grid.append(h('div', { class: 'stat' }, v, h('div', { class: 'stat__k' }, k)));
    };
    stat('Miles driven', () => fmt(this.state!.totalMiles));
    stat('Per second', () => fmt(totalIncome(this.state!)));
    stat('Cities', () => `${ownedCityIds(this.state!).length}/40`);
    stat('Play time', () => fmtTime(this.state!.time));
    const miles = h('canvas', { class: 'chart' }) as HTMLCanvasElement;
    const mix = h('canvas', { class: 'chart chart--donut' }) as HTMLCanvasElement;
    const mixArea = h('canvas', { class: 'chart' }) as HTMLCanvasElement;
    const skills = h('canvas', { class: 'chart' }) as HTMLCanvasElement;
    const f = fleetTotals(s);
    body.append(grid,
      h('div', { class: 'section-label' }, 'Miles over time'), miles,
      h('div', { class: 'section-label' }, 'Fleet mix'), mix,
      h('div', { class: 'legend' }, ...VEHICLES.map((v, i) => h('span', null, h('i', { style: `background:${CHART_COLORS.fleet[i]}` }), `${VEHICLE_INFO[v].label} ${f[v]}`))),
      mixArea,
      h('div', { class: 'section-label' }, 'Skills learned'), skills);
    const draw = (p: number) => {
      const st = this.state!;
      const hist = st.history.length ? st.history : [];
      drawLine(miles, hist.map((x) => [x.t, Math.max(1, x.miles)]), { color: CHART_COLORS.gold, log: true, progress: p, label: 'Lifetime miles (log)' });
      const ft = fleetTotals(st);
      const tot = VEHICLES.reduce((a, v) => a + ft[v], 0);
      drawDonut(mix, VEHICLES.map((v) => ft[v]), CHART_COLORS.fleet, p, fmt(tot), 'vehicles');
      drawStacked(mixArea, hist.map((x) => x.t), VEHICLES.map((v) => hist.map((x) => x.fleet[v])), CHART_COLORS.fleet, p, 'Fleet over time');
      drawLine(skills, hist.map((x) => [x.t, x.skills]), { color: CHART_COLORS.teal, progress: p, label: 'Total skill levels', yFormat: (v) => String(Math.round(v)) });
    };
    requestAnimationFrame(() => { this.chartStop = animate(1100, draw); });
    let lastLen = s.history.length;
    this.updaters.push(() => {
      if (this.state!.history.length !== lastLen) { lastLen = this.state!.history.length; draw(1); }
    });
  }

  private renderCodex(titles: HTMLElement, body: HTMLElement) {
    const s = this.state!;
    titles.append(h('div', { class: 'panel__eyebrow' }, 'Trait pairs'), h('div', { class: 'panel__title' }, `Codex ${s.codex.length}/${CODEX.length}`),
      h('div', { class: 'panel__sub' }, `Own a city with two traits to find its entry. Each one adds ${BALANCE.codexBonus * 100}% everywhere.`));
    const grid = h('div', { class: 'codex' });
    for (const e of CODEX) {
      const found = s.codex.includes(e.id);
      grid.append(h('div', { class: `codex__card ${found ? 'is-found' : ''}` },
        h('div', { class: 'codex__pair' }, found ? `${TRAIT_INFO[e.traits[0]].icon} + ${TRAIT_INFO[e.traits[1]].icon}` : `${TRAIT_INFO[e.traits[0]].icon} + ?`),
        h('div', { class: 'codex__name' }, found ? e.name : 'Not found'),
        h('div', { class: 'codex__text' }, found ? e.text : `A ${TRAIT_INFO[e.traits[0]].label.toLowerCase()} city with a second trait.`)));
    }
    body.append(grid);
  }

  private renderMenu(titles: HTMLElement, body: HTMLElement) {
    const s = this.state!;
    titles.append(h('div', { class: 'panel__eyebrow' }, `Version ${s.restarts + 1}.0`), h('div', { class: 'panel__title' }, 'Menu'));
    body.append(
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('button', { class: 'btn btn--small focusable', onclick: () => this.toggleMute() }, icon(this.audio.muted ? 'mute' : 'sound'), this.audio.muted ? 'Sound off' : 'Sound on'),
        h('button', { class: 'btn btn--small focusable', onclick: () => this.showTitleFromMenu() }, 'Title screen')),
      h('div', { class: 'section-label' }, 'Next version'),
    );
    if (s.restarts >= 1) body.append(h('div', { class: 'notice notice--gold' }, 'Version 2.0 is live. Every mile now counts triple.'));
    else {
      const ready = canRestart(s);
      body.append(h('div', { class: 'notice' }, `Own all 40 cities, then ship Version 2.0. The fleet starts over and every mile is worth ×${BALANCE.restart.multiplier}. Skills and codex stay.`));
      if (ready) body.append(h('button', { class: 'btn btn--gold focusable', style: 'margin-top:12px;width:100%', onclick: () => this.doRestart() }, 'Ship Version 2.0'));
    }
    body.append(
      h('div', { class: 'section-label' }, 'Controls'),
      h('div', { class: 'credits' },
        h('p', null, 'Touch or mouse: drag to spin, pinch or scroll to zoom, tap a city to open it.'),
        h('p', null, 'Keyboard: arrows jump between cities, Enter selects, Esc goes back, 1–4 buy vehicles, Q/E switch tabs, M mutes.'),
        h('p', null, 'Gamepad: left stick snaps between cities, A selects, B goes back, LB/RB switch tabs, D-pad moves through buttons.')),
      h('div', { class: 'section-label' }, 'Vehicle looks'),
      h('div', { class: 'credits' }, h('p', null, 'Six models per vehicle. Pick yours in the gallery, then the game reloads.')),
      h('a', { class: 'btn btn--small focusable', href: './tools/models.html' }, 'Open model gallery'),
      h('div', { class: 'section-label' }, 'Credits'),
      renderCredits(),
      h('div', { class: 'section-label' }, 'Save'),
    );
    const reset = h('button', { class: 'btn btn--small focusable', onclick: () => {
      if (!this.resetArmed) { this.resetArmed = true; reset.textContent = 'Tap again to erase progress'; return; }
      remove(SAVE_KEY);
      this.state = null;
      this.openTab(null);
      this.els.hud.classList.add('is-hidden');
      this.els.nav.classList.add('is-hidden');
      this.selected = -1;
      this.scene.syncWorld({});
      this.showTitle();
    } }, 'New game');
    body.append(reset);
  }

  private showTitleFromMenu() {
    this.persist();
    this.openTab(null);
    this.els.hud.classList.add('is-hidden');
    this.els.nav.classList.add('is-hidden');
    this.scene.camera.flyTo(18, this.scene.camera.lon, 3.6, 1.6);
    this.showTitle();
  }

  private doRestart() {
    const s = this.state!;
    this.state = restart(s);
    this.audio.fanfare();
    this.toast('<b>Version 2.0 shipped.</b> Every mile now counts <em>triple</em>.');
    this.scene.syncWorld(this.state.cities);
    this.select(CITY_INDEX[this.state.startCity]);
    this.persist();
  }

  // ======================================================== actions
  private lastAutoFly = -Infinity;

  purchase(p: Purchase, btn?: HTMLElement) {
    const s = this.state;
    if (!s) return false;
    if (!canAfford(s, p)) { this.audio.denied(); return false; }
    const before = s;
    this.state = buy(s, p);
    const cityIdx = p.kind === 'skill' ? (this.selected >= 0 ? this.selected : CITY_INDEX[s.startCity]) : CITY_INDEX[p.city];
    this.audio.buy(cityIdx);
    if (btn) { btn.classList.remove('is-pop'); void btn.offsetWidth; btn.classList.add('is-pop'); }
    const gain = totalIncome(this.state) - totalIncome(before);
    if (gain > 0) {
      const pt = this.scene.project(cityIdx);
      if (pt) {
        const el = h('div', { class: 'float float--gain', style: `left:${pt.x}px;top:${pt.y - 78}px` }, `+${fmt(gain)} mi/s`);
        this.els.floats.append(el);
        setTimeout(() => el.remove(), 1900);
      }
    }
    // buying a vehicle from orbit glides down to the city so the new arrival is seen on its streets
    // (at most every 25 s, so rapid buying doesn't keep yanking the camera)
    if (p.kind === 'vehicle' && this.scene.camera.dist > 1.36 && performance.now() - this.lastAutoFly > 25000) {
      this.lastAutoFly = performance.now();
      const c = CITIES[cityIdx];
      this.scene.camera.flyTo(c.lat, c.lon, 1.12, 1.6);
    }
    if (p.kind !== 'skill') {
      this.scene.syncWorld(this.state.cities);
      this.scene.sparks.burst(this.scene.markers.positions[cityIdx], p.kind === 'city' ? 80 : 26, p.kind === 'city' ? 1.6 : 1);
    }
    if (p.kind === 'city') {
      this.toast(`<b>${CITY_BY_ID[p.city].name}</b> is yours.`);
      this.renderPanel();
    } else if (p.kind === 'vehicle' && before.cities[p.city][p.vehicle] === 0) this.renderPanel();
    this.announce(before, this.state);
    this.xpCheck = this.state; // already announced; keep the periodic check from repeating it
    this.refreshPanel();
    return true;
  }

  private announce(a: GameState, b: GameState) {
    const ca = new Set(completedCorridors(a));
    for (const id of completedCorridors(b)) if (!ca.has(id)) {
      this.toast(`Corridor complete: <b>${CORRIDORS.find((c) => c.id === id)!.name}</b> <em>+${BALANCE.corridorBonus * 100}%</em>`);
      this.audio.fanfare();
    }
    const ka = new Set(completedContinents(a));
    for (const k of completedContinents(b)) if (!ka.has(k)) {
      this.toast(`<b>${CONTINENTS[k]}</b> done. <em>×${1 + BALANCE.continentBonus}</em>`);
      this.audio.fanfare();
    }
    for (const id of b.codex) if (!a.codex.includes(id)) {
      const e = CODEX.find((x) => x.id === id)!;
      this.toast(`Codex: <b>${e.name}</b>`);
      this.markNav('codex');
    }
    for (const k of SKILLS) {
      const la = learnedLevel(a.skillXp[k]), lb = learnedLevel(b.skillXp[k]);
      if (lb > la) { this.toast(`<b>${SKILL_INFO[k].label}</b> level <em>${skillLevel(b, k)}</em>`); this.markNav('skills'); }
    }
  }

  private markNav(tab: Tab) {
    if (this.tab === tab) return;
    this.els.nav.querySelector(`[data-tab="${tab}"] .dot`)?.classList.add('is-on');
  }

  back() {
    this.audio.back();
    if (this.tab) {
      this.openTab(null);
      this.focusIndex = -1;
    } else if (this.selected >= 0) {
      this.selected = -1;
      this.scene.markers.setSelected(-1);
      this.scene.camera.flyTo(this.scene.camera.lat, this.scene.camera.lon, 2.8, 1.2);
    }
  }

  private toastQueue: string[] = [];
  private toastBusy = false;

  /** Messages show one at a time so they never pile over the HUD; a long backlog keeps only the newest few. */
  toast(html: string) {
    this.toastQueue.push(html);
    if (this.toastQueue.length > 4) this.toastQueue.splice(0, this.toastQueue.length - 4);
    if (!this.toastBusy) this.nextToast();
  }

  private nextToast() {
    const html = this.toastQueue.shift();
    if (html === undefined) { this.toastBusy = false; return; }
    this.toastBusy = true;
    const t = h('div', { class: 'toast', html });
    this.els.toasts.append(t);
    const hold = this.toastQueue.length ? 2200 : 3400;
    setTimeout(() => {
      t.classList.add('is-out');
      setTimeout(() => { t.remove(); this.nextToast(); }, 450);
    }, hold);
  }

  // ======================================================== input
  private bindInput() {
    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = { x: 0, y: 0, t: 0 };
    let moved = 0;
    let pinch = 0;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; }
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
      this.audio.start();
    });
    c.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse' && this.mode !== 'title') {
          const i = this.scene.pick(e.clientX, e.clientY, 28);
          this.scene.markers.setHovered(i);
          c.style.cursor = i >= 0 ? 'pointer' : 'grab';
        }
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (this.mode !== 'title') this.scene.camera.drag(dx, dy, c.clientHeight);
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) this.scene.camera.zoom(pinch / d);
        pinch = d;
        moved += 100;
      }
    });
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size === 0 && moved < 10 && performance.now() - downAt.t < 600) this.tapAt(e.clientX, e.clientY);
      if (pointers.size < 2) pinch = 0;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode !== 'title') this.scene.camera.zoom(Math.exp(e.deltaY * 0.0012));
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      const k = e.key;
      if (k === 'm' || k === 'M') return this.toggleMute();
      if (this.mode === 'title') {
        const inCredits = !!this.els.title.querySelector('.title__credits');
        if (inCredits) { if (k === 'Escape' || k === 'Backspace' || k === 'Enter') this.showTitle(); }
        else if (k === 'Enter' || k === ' ') this.onPlay();
        return;
      }
      if (this.mode === 'pick') {
        if (k === 'Enter' || k === ' ') this.confirmStart();
        else if (k.startsWith('Arrow')) this.pickStart(this.snapFrom(this.pickCity, k));
        return;
      }
      if (k === 'Escape' || k === 'Backspace') { e.preventDefault(); this.back(); }
      else if (k.startsWith('Arrow')) {
        e.preventDefault();
        if (document.activeElement && this.els.panel.contains(document.activeElement) && (k === 'ArrowUp' || k === 'ArrowDown')) this.moveFocus(k === 'ArrowDown' ? 1 : -1);
        else this.select(this.snapFrom(this.selected, k));
      } else if (k === 'Enter' || k === ' ') {
        if (document.activeElement instanceof HTMLButtonElement) return; // native activation
        e.preventDefault();
        this.primary();
      } else if (k === 'q' || k === 'Q' || k === 'e' || k === 'E' || k === 'Tab') { e.preventDefault(); this.cycleTab(k === 'q' || k === 'Q' || e.shiftKey ? -1 : 1); }
      else if (k >= '1' && k <= '4' && this.selected >= 0) {
        const id = CITIES[this.selected].id;
        if (this.state && id in this.state.cities) this.purchase({ kind: 'vehicle', city: id, vehicle: VEHICLES[Number(k) - 1] });
      } else if (k === 'u' || k === 'U') {
        if (this.selected >= 0) this.purchase({ kind: 'city', city: CITIES[this.selected].id });
      }
    });
  }

  private tapAt(x: number, y: number) {
    const i = this.scene.pick(x, y);
    if (this.mode === 'pick') { if (i >= 0) this.pickStart(i); return; }
    if (this.mode !== 'play') return;
    if (i >= 0) this.select(i);
  }

  /** Nearest city on screen in the direction of an arrow key / stick. */
  private snapFrom(from: number, dir: string | { x: number; y: number }): number {
    const v = typeof dir === 'string'
      ? { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }[dir] ?? { x: 0, y: 0 }
      : dir;
    const origin = from >= 0 ? this.scene.project(from) : { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2 };
    if (!origin) return from;
    let best = from, bestScore = Infinity;
    for (let i = 0; i < CITIES.length; i++) {
      if (i === from) continue;
      const p = this.scene.project(i);
      if (!p) continue;
      const dx = p.x - origin.x, dy = p.y - origin.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) continue;
      const cos = (dx * v.x + dy * v.y) / dist;
      if (cos < 0.5) continue;
      const score = dist * (2 - cos);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best === from && from >= 0) {
      // nothing visible that way: rotate the globe a step instead
      const cam = this.scene.camera;
      cam.flyTo(cam.lat - v.y * 25, cam.lon + v.x * 35, cam.dist, 0.8);
    }
    return best;
  }

  private primary() {
    if (this.selected < 0) { this.select(this.snapFrom(-1, { x: 0.01, y: 0 })); return; }
    if (!this.tab) { this.openTab('city'); return; }
    this.moveFocus(1);
  }

  private cycleTab(d: number) {
    const i = this.tab ? TABS.findIndex((t) => t.id === this.tab) : -1;
    const n = (i + d + TABS.length) % TABS.length;
    this.openTab(TABS[n].id);
  }

  private focusables(): HTMLElement[] {
    const root = this.mode === 'title' ? this.els.title : this.mode === 'pick' ? this.els.picker : this.els.panel;
    return [...root.querySelectorAll<HTMLElement>('.focusable')].filter((e) => !(e as HTMLButtonElement).disabled || e.classList.contains('buy'));
  }

  private moveFocus(d: number) {
    const list = this.focusables();
    if (!list.length) return;
    this.focusIndex = (this.focusIndex + d + list.length) % list.length;
    list[this.focusIndex].focus();
    list[this.focusIndex].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // gamepad state
  private pad = { stickT: 0, buttons: [] as boolean[] };
  private pollGamepad(dt: number) {
    const gp = navigator.getGamepads?.().find((g) => g && g.connected);
    if (!gp) return;
    const pressed = gp.buttons.map((b) => b.pressed);
    const edge = (i: number) => pressed[i] && !this.pad.buttons[i];
    const [lx, ly, rx, ry] = [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[2] ?? 0, gp.axes[3] ?? 0];
    this.pad.stickT -= dt;
    const mag = Math.hypot(lx, ly);
    if (mag > 0.6 && this.pad.stickT <= 0) {
      this.pad.stickT = 0.32;
      if (this.mode === 'pick') this.pickStart(this.snapFrom(this.pickCity, { x: lx / mag, y: ly / mag }));
      else if (this.mode === 'play') this.select(this.snapFrom(this.selected, { x: lx / mag, y: ly / mag }));
    } else if (mag < 0.3) this.pad.stickT = 0;
    if (Math.hypot(rx, ry) > 0.2 && this.mode === 'play') this.scene.camera.drag(-rx * 600 * dt, -ry * 600 * dt, this.canvas.clientHeight);
    if (edge(0)) { // A
      const a = document.activeElement;
      if (a instanceof HTMLButtonElement && !a.disabled) a.click();
      else if (this.mode === 'title') this.onPlay();
      else if (this.mode === 'pick') this.confirmStart();
      else this.primary();
    }
    if (edge(1)) { if (this.mode === 'play') this.back(); } // B
    if (edge(4)) this.cycleTab(-1); // LB
    if (edge(5)) this.cycleTab(1); // RB
    if (edge(9) && this.mode === 'play') this.openTab('menu'); // Start
    if (edge(12)) this.moveFocus(-1); // D-pad up
    if (edge(13)) this.moveFocus(1); // D-pad down
    if (edge(6)) this.scene.camera.zoom(1.25); // LT
    if (edge(7)) this.scene.camera.zoom(0.8); // RT
    this.pad.buttons = pressed;
  }

  // ======================================================== loop
  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.trackFps(dt);
    this.pollGamepad(dt);
    if (this.mode === 'title') this.scene.camera.lon += dt * 4;
    if (this.state && this.mode === 'play') {
      const before = this.state;
      this.state = tick(this.state, dt);
      if (Math.floor(before.time / 0.5) !== Math.floor(this.state.time / 0.5)) this.announceTick(before);
      this.rides(dt);
      this.updateHud(dt);
      if (now - this.lastSave > 10000) { this.lastSave = now; this.persist(); }
    }
    this.scene.frame(dt, this.time);
    this.updateCityTag();
    this.updaterClock += dt;
    if (this.updaterClock > 0.2) { this.updaterClock = 0; this.refreshPanel(); }
  };
  private updaterClock = 0;
  private xpCheck: GameState | null = null;

  private announceTick(_before: GameState) {
    // skill level-ups from XP happen over time; compare with last check
    const s = this.state!;
    if (this.xpCheck) this.announce(this.xpCheck, s);
    this.xpCheck = s;
  }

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

  private rides(dt: number) {
    const s = this.state!;
    this.floatsBudget = Math.min(3, this.floatsBudget + dt * 2);
    for (const id of ownedCityIds(s)) {
      const f = s.cities[id];
      const n = f.cab + f.van + f.semi;
      if (!n) continue;
      // visual ride completions, capped so busy cities stay readable
      const perSec = Math.min(2.5, n / BALANCE.ride.seconds);
      this.rideAcc[id] = (this.rideAcc[id] ?? Math.random()) + dt * perSec;
      if (this.rideAcc[id] < 1) continue;
      this.rideAcc[id] -= 1;
      const i = CITY_INDEX[id];
      const payout = cityIncome(s, id) / perSec;
      this.scene.sparks.burst(this.scene.markers.positions[i], 8, 0.8);
      const near = i === this.selected;
      if (near) this.audio.cityChime(i, 0.6);
      if ((near || ownedCityIds(s).length <= 3) && this.floatsBudget >= 1) {
        const p = this.scene.project(i);
        if (p) {
          this.floatsBudget -= 1;
          const el = h('div', { class: 'float', style: `left:${p.x + (Math.random() - 0.5) * 40}px;top:${p.y - 18}px` }, `+${fmt(payout)}`);
          this.els.floats.append(el);
          setTimeout(() => el.remove(), 1400);
        }
      }
    }
  }

  private updateHud(dt: number) {
    const s = this.state!;
    const k = 1 - Math.exp(-dt * 10);
    this.shownMiles += (s.miles - this.shownMiles) * k;
    if (Math.abs(s.miles - this.shownMiles) < 0.5) this.shownMiles = s.miles;
    this.els.miles.textContent = fmt(this.shownMiles);
    this.els.rate.textContent = `+${fmt(totalIncome(s))} mi/s`;
    if (Math.floor(this.time * 4) !== Math.floor((this.time - dt) * 4)) this.updateChips();
  }

  private updateChips() {
    const s = this.state!;
    const chips = this.els.chips;
    const html = `<span class="chip chip--gold"><b>${ownedCityIds(s).length}</b> / 40 cities</span>` +
      `<span class="chip"><b>${totalSkillLevels(s)}</b> skill levels</span>` +
      `<span class="chip"><b>${s.codex.length}</b> / 15 codex</span>` +
      (s.restarts ? `<span class="chip chip--gold">v${s.restarts + 1}.0</span>` : '');
    if (chips.innerHTML !== html) chips.innerHTML = html;
    // a gentle "next goal" so the first minutes are obvious
    const income = Math.max(1e-9, totalIncome(s));
    const next = cityCost(s);
    let goal: string;
    if (ownedCityIds(s).length >= 40) goal = canRestart(s) ? 'All 40 cities. Ship Version 2.0 from Menu.' : 'All 40 cities. Keep driving.';
    else if (s.miles >= next) goal = 'Enough for a new city. Tap one on the globe.';
    else {
      const cab = vehicleCost(s, s.startCity, 'cab');
      goal = s.miles >= cab && ownedCityIds(s).length === 1 && fleetTotals(s).cab < 4
        ? 'Buy another Cybercab.'
        : `Next city in ${fmtTime((next - s.miles) / income)} · ${fmt(next)} mi`;
    }
    if (this.els.goal.textContent !== goal) this.els.goal.textContent = goal;
  }

  private updateCityTag() {
    const tag = this.els.tag;
    if (this.selected < 0 || this.mode === 'title') { tag.classList.add('is-hidden'); return; }
    const p = this.scene.project(this.selected);
    if (!p) { tag.classList.add('is-hidden'); return; }
    tag.classList.remove('is-hidden');
    const name = CITIES[this.selected].name;
    if (tag.textContent !== name) tag.textContent = name;
    tag.style.left = `${p.x}px`;
    tag.style.top = `${p.y}px`;
  }

  // ======================================================== persistence
  persist() {
    if (!this.state) return;
    save(SAVE_KEY, { v: 1, state: this.state, savedAt: Date.now() } satisfies SaveFile);
  }

  private applyOffline(savedAt: number) {
    const away = Math.min(2 * 3600, Math.max(0, (Date.now() - savedAt) / 1000));
    if (away < 30 || !this.state) return;
    const before = this.state.miles;
    let s = this.state;
    for (let t = 0; t < away; t += 10) s = tick(s, Math.min(10, away - t));
    this.state = s;
    setTimeout(() => this.toast(`You were gone. The fleet drove <b>${fmt(s.miles - before)}</b> miles anyway.`), 1500);
  }

  // ======================================================== test hooks
  private exposeDebug() {
    (window as unknown as { __rw: unknown }).__rw = {
      app: this,
      get state() { return (window as unknown as { __rw: { app: App } }).__rw.app.state; },
      get fps() { return (window as unknown as { __rw: { app: App } }).__rw.app.fps; },
      cityIndex: (id: string) => CITY_INDEX[id],
      purchaseCost: (p: Purchase) => (this.state ? purchaseCost(this.state, p) : Infinity),
      skillCost: (k: SkillId) => (this.state ? skillCost(this.state, k) : Infinity),
      project: (i: number) => this.scene.project(i),
    };
  }
}

function effectText(k: SkillId, L: number): string {
  const sk = BALANCE.skills;
  if (k === 'fleet') return `Now +${Math.round(sk.fleetEffect * L * 100)}% everywhere.`;
  if (k === 'highway') return `Now +${Math.round(sk.highwayEffect * L * 100)}% on corridors.`;
  return `Now +${Math.round(sk.traitEffect * L * 100)}% in ${TRAIT_INFO[k as Trait].label.toLowerCase()} cities.`;
}
