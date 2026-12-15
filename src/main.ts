// The browser side: screens, input, sound and the frame loop. The rules live in sim/, untouched by any of this.
import '@fontsource-variable/fredoka/wght.css';
import '@fontsource/patrick-hand/400.css';
import './style.css';
import B from './balance.json';
import { audio, type Word } from './audio/audio';
import { CALL_WORDS, cutLine, NAMES, politeLine, RESULT, RULES, stolenLine, towedLine, walkedLine, pick } from './copy';
import { load, store } from './save';
import { act, suggest, type Mind } from './sim/bots';
import { cityMap, type CityId } from './sim/map';
import { paintCity } from './render/board';
import { command, forecast, hold, preview, DT, impatience, newGame, rivalPos, snap, starsFor, step, type Kind, type Level, type State } from './sim/sim';
import type { Pt } from './sim/path';
import { View, type UiState } from './render/view';

const LEVELS = B.levels as unknown as Level[];
// rush hour is hidden: only an address ending in ?rush shows it, for testing
const RUSH = (B as unknown as { rush: Level }).rush;
const RUSH_ON = new URLSearchParams(location.search).has('rush');
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const CITY_NAME: Record<CityId, string> = { ny: 'New York', bangkok: 'Bangkok', london: 'London', mexico: 'Mexico City', oslo: 'Oslo', tokyo: 'Tokyo' };
const CITY_BLURB: Record<CityId, string> = {
  ny: 'Yellow cabs. Right turns only, mostly.',
  bangkok: 'Tuk-tuks zigzag, and grab anyone waiting on a corner.',
  london: 'Black cabs know where I am. The red crosshair says which of me.',
  mexico: 'Beetles. Straight, then straight back. My turf is a wall.',
  oslo: 'Trams on rails. They never steer and never stop for me.',
  tokyo: 'Sedans on a timetable. Very polite. Very persistent.',
};
const CITY_ORDER: CityId[] = ['ny', 'bangkok', 'london', 'mexico', 'oslo', 'tokyo'];
const MAX_FLAGS = 4; // a move is up to 4 flags, and the last one goes back in my gold

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const ctx = canvas.getContext('2d')!;
const view = new View(ctx);
const screen = $('screen'), hud = $('hud'), dock = $('dock');
const statusEl = $('status');
const save = load();
audio.music = save.music; audio.sound = save.sound;
const LOCK = '<svg class="lock" viewBox="0 0 20 20" aria-label="Locked"><rect x="4" y="9" width="12" height="9"/><path d="M7 9V6a3 3 0 0 1 6 0v3"/></svg>';

type Mode = 'title' | 'tour' | 'card' | 'play' | 'pause' | 'result' | 'credits';
let mode: Mode = 'title';
let level: Level = LEVELS[0];
let s: State = newGame(level);
let attract = true; // the title screen has a bot playing behind it
let mind: Mind = { rng: 7 };
const ui: UiState = { selected: -1, slow: false, cursor: null, calls: new Map(), hint: null, forecast: new Map(), nudge: [] };
let hintClock = 0;
let flags: Pt[] = [];
let acc = 0;
let endTimer = -1;
let lastMe = 0, lastThem = 0;
let statusHold = 0;
let timeScale = 1; // only the browser test changes this, to play a level faster

// ---------- layout ----------

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const playing = !attract;
  const compact = innerWidth < 620 || innerHeight < 500;
  const big = innerWidth >= 1600 && innerHeight >= 1000; // matches the car-screen media query in style.css
  const short = innerHeight < 500; // a phone on its side: the bars shrink to match style.css
  const top = playing ? (short ? 46 : compact ? 54 : big ? 96 : 74) : 0;
  const bottom = playing ? (short ? 46 : compact ? 58 : big ? 92 : 76) : 0;
  document.body.classList.toggle('compact', compact);
  view.layout(innerWidth, innerHeight, top, bottom, s.w, s.h, dpr);
}
addEventListener('resize', resize);
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
view.calm = calmQuery.matches;
calmQuery.addEventListener('change', () => { view.calm = calmQuery.matches; });

// ---------- screens ----------

/** Timers that belong to the screen on show; leaving it cancels them, so chimes never spill onto the next card. */
let screenTimers: number[] = [];
const later = (fn: () => void, ms: number) => { screenTimers.push(window.setTimeout(fn, ms)); };
let lastPress = { t: 0, x: -99, y: -99 };
function show(html: string, dim = true) {
  screenTimers.forEach(clearTimeout); screenTimers = [];
  screen.innerHTML = html;
  screen.classList.remove('is-title');
  screen.classList.toggle('is-dim', dim && html !== '');
  if (!keyed) return;
  const first = screen.querySelector<HTMLElement>('button:not([disabled]):not(#back)');
  first?.focus({ preventScroll: true });
}
function on(sel: string, fn: () => void) {
  screen.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', (ev) => {
    // a second tap on the same spot right after the first is a double tap, not a press on the new screen's button
    const t = performance.now(), same = Math.hypot(ev.clientX - lastPress.x, ev.clientY - lastPress.y) < 60;
    if (t - lastPress.t < 350 && same) return;
    lastPress = { t, x: ev.clientX, y: ev.clientY }; audio.unlock(); audio.click(); fn(); }));
}
// a level I already have stars on stays open, so a city added mid-tour never locks one I reached
const unlocked = (i: number) => i === 0 || (save.stars[LEVELS[i - 1].id] ?? 0) > 0 || (save.stars[LEVELS[i].id] ?? 0) > 0;
const starText = (n: number) => [1, 2, 3].map((k) => `<i class="${k <= n ? 'on' : ''}">★</i>`).join('');

function titleScreen() {
  mode = 'title';
  startAttract();
  audio.playSong('title');
  show(`<div class="title">
    <h1>Cybercab<br>Turf</h1>
    <div class="tag">Loop the block. The block is mine.</div>
    <div class="row">
      <button class="btn" id="play">Play</button>
      ${RUSH_ON ? '<button class="btn btn--plain" id="rush">Rush hour</button>' : ''}
      <button class="btn btn--plain" id="credits">Credits</button>
    </div>
    <div class="fine">Fan-made concept. Not affiliated with Tesla.</div>
    <div class="title__cars" id="tcars"></div>
  </div>`, false);
  screen.classList.add('is-title');
  $('tcars').append(View.icon('cab', 110, 4), View.icon('yellow', 64, 2));
  on('#play', tourScreen);
  on('#rush', rushCard);
  on('#credits', creditsScreen);
}

function tourScreen() {
  endTimer = -1;
  mode = 'tour';
  if (!attract) startAttract();
  audio.playSong('title');
  const cities = CITY_ORDER.map((c) => {
    const list = LEVELS.map((l, i) => ({ l, i })).filter((x) => x.l.city === c);
    const open = list.some((x) => unlocked(x.i));
    const kinds = [...new Set(list.flatMap((x) => x.l.rivals.map((r) => r.kind)))];
    return `<section class="city${open ? '' : ' is-locked'}" data-city="${c}">
      <div class="city__pin">You are here</div>
      <div class="city__map" data-map="${c}"></div>
      <div class="city__icon" data-kinds="${kinds.join(',')}"></div>
      <h2>${CITY_NAME[c]}</h2>
      <p>${CITY_BLURB[c]}</p>
      ${open ? '' : `<div class="city__stamp">${LOCK} Play to unlock</div>`}
      <div class="city__levels"${open ? '' : ' hidden'}>${list.map(({ l, i }) => {
        const st = save.stars[l.id] ?? 0;
        return `<button class="btn lvl" data-level="${i}" ${unlocked(i) ? '' : 'disabled'}>${l.name.replace(CITY_NAME[c] + ' ', '')}<span>${unlocked(i) ? starText(st) : LOCK}</span></button>`;
      }).join('')}</div>
    </section>`;
  }).join('');
  show(`<div class="tour">
    <div class="tour__head"><button class="btn btn--icon" id="back" aria-label="Back"><svg viewBox="0 0 20 20"><path d="M13 3l-7 7 7 7"/></svg></button><h1>World tour</h1></div>
    <div class="cities" id="cities">${cities}</div>
    <div class="route__nav">
      <button class="btn btn--icon" id="prev" aria-label="Previous city"><svg viewBox="0 0 20 20"><path d="M13 3l-7 7 7 7"/></svg></button>
      <button class="btn btn--icon" id="next" aria-label="Next city"><svg viewBox="0 0 20 20"><path d="M7 3l7 7-7 7"/></svg></button>
    </div>
  </div>`);
  // a postcard of each city's real streets
  screen.querySelectorAll<HTMLElement>('[data-map]').forEach((el) => {
    const cv = paintCity(cityMap(el.dataset.map as CityId), 12, 1, 0);
    el.appendChild(cv);
  });
  // the route runs sideways: start on the city I am up to, wheel and arrows move along it
  const track = $('cities');
  const here = CITY_ORDER.findIndex((c) => LEVELS.some((l, i) => l.city === c && unlocked(i) && !save.stars[l.id]));
  const at = here < 0 ? CITY_ORDER.length - 1 : here;
  const card = track.children[at] as HTMLElement | undefined;
  card?.classList.add('is-here');
  requestAnimationFrame(() => { if (card) track.scrollLeft = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2; });
  track.addEventListener('wheel', (ev) => { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) { track.scrollBy({ left: ev.deltaY * 1.5 }); ev.preventDefault(); } }, { passive: false });
  const count = () => {
    const mid = track.scrollLeft + track.clientWidth / 2;
    let k = 0, bd = Infinity;
    [...track.children].forEach((el, i) => { const e = el as HTMLElement, d = Math.abs(e.offsetLeft + e.offsetWidth / 2 - mid); if (d < bd) { bd = d; k = i; } });
    // no way back from the first stop, no way on from the last
    $('prev').style.visibility = k === 0 ? 'hidden' : '';
    $('next').style.visibility = k === CITY_ORDER.length - 1 ? 'hidden' : '';
  };
  track.addEventListener('scroll', count, { passive: true });
  requestAnimationFrame(() => requestAnimationFrame(count));
  const page = (d: number) => { const w = (track.children[0] as HTMLElement).offsetWidth + 28; track.scrollBy({ left: d * w, behavior: 'smooth' }); };
  on('#prev', () => page(-1));
  on('#next', () => page(1));
  screen.querySelectorAll<HTMLElement>('.city__icon').forEach((el) => el.dataset.kinds!.split(',').forEach((k, i) => el.appendChild(View.icon(k as Kind, 40, i + 3))));
  on('#back', titleScreen);
  if (keyed) {
    const next = LEVELS.findIndex((l, i) => unlocked(i) && !save.stars[l.id]);
    screen.querySelector<HTMLElement>(`[data-level="${next < 0 ? 0 : next}"]`)?.focus();
  }
  screen.querySelectorAll<HTMLElement>('[data-level]').forEach((el) => el.addEventListener('click', (ev) => {
    lastPress = { t: performance.now(), x: ev.clientX, y: ev.clientY }; // it is a press too, for the double-tap guard
    audio.unlock(); audio.click(); cardScreen(Number(el.dataset.level));
  }));
}

function rushCard() {
  endTimer = -1;
  level = RUSH;
  mode = 'card';
  begin(level);
  const best = Number(localStorage.getItem('cybercab-rush-best') ?? 0);
  show(`<div class="card">
    <h1>${level.name}</h1>
    <p class="gag">${level.gag}</p>
    <p><b>They need ${level.target} riders.</b>${best ? ` Best: ${clock(best)}.` : ''}</p>
    <div class="row"><button class="btn" id="drive">Drive</button><button class="btn btn--plain" id="back">Back</button></div>
  </div>`);
  on('#drive', () => { mode = 'play'; show(''); hud.hidden = false; dock.hidden = false; refreshDock(); });
  on('#back', titleScreen);
}

function rushResult() {
  mode = 'result';
  const lasted = s.tick * DT, best = Number(localStorage.getItem('cybercab-rush-best') ?? 0);
  if (lasted > best) localStorage.setItem('cybercab-rush-best', String(Math.floor(lasted)));
  show(`<div class="card result">
    <small>${lasted > best ? 'New best' : 'Rush hour'}</small>
    <h1>Lasted ${clock(lasted)}</h1>
    <p>${s.served} riders, ${s.rivals.length} yellow cabs.${lasted > best || !best ? '' : ` Best: ${clock(best)}.`}</p>
    <div class="row"><button class="btn" id="retry">Again</button><button class="btn btn--plain" id="back">Back</button></div>
  </div>`);
  if (lasted > best && best) later(() => audio.roadster(), 600);
  on('#retry', rushCard);
  on('#back', titleScreen);
}

function cardScreen(i: number) {
  endTimer = -1;
  level = LEVELS[i];
  mode = 'card';
  begin(level);
  const kinds = [...new Set(level.rivals.map((r) => r.kind))];
  const first = i === 0;
  show(`<div class="card">
    <h1>${level.name}</h1>
    <p class="gag">${level.gag}</p>
    <div class="rules">${kinds.map((k) => `<div class="rule"><span data-icon="${k}"></span><div><b>${NAMES[k]}.</b> ${RULES[k]}</div></div>`).join('')}</div>
    ${first ? '<p>Tap a Cybercab, drop up to 4 flags. A flag in my gold sends it.</p><p>If they touch my line, that cab is wrecked.</p><p>Blue is theirs. Drive over their trail to snap it.</p>' : ''}
    <p><b>First to ${level.target} riders.</b></p>
    <div class="row"><button class="btn" id="drive">Drive</button><button class="btn btn--plain" id="levels">Back</button></div>
  </div>`);
  screen.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => el.appendChild(View.icon(el.dataset.icon as Kind, 44, 5)));
  on('#drive', () => { mode = 'play'; show(''); hud.hidden = false; dock.hidden = false; refreshDock(); });
  on('#levels', tourScreen);
}

function pauseScreen() {
  if (mode !== 'play' || s.phase !== 'play') return;
  mode = 'pause';
  dock.hidden = true;
  show(`<div class="card">
    <small>Paused</small>
    <h1>${level.name}</h1>
    <div class="row"><button class="btn" id="resume">Resume</button><button class="btn btn--plain" id="restart">Restart</button><button class="btn btn--plain" id="levels">Levels</button></div>
    <div class="row"><button class="btn btn--small" id="music">Music: ${audio.music ? 'on' : 'off'}</button><button class="btn btn--small" id="sound">Sound: ${audio.sound ? 'on' : 'off'}</button></div>
  </div>`);
  on('#resume', () => { mode = 'play'; show(''); dock.hidden = false; });
  on('#restart', () => (level === RUSH ? rushCard() : cardScreen(LEVELS.indexOf(level))));
  on('#levels', tourScreen);
  on('#music', () => { audio.music = save.music = !audio.music; audio.apply(); store(save); mode = 'play'; pauseScreen(); });
  on('#sound', () => { audio.sound = save.sound = !audio.sound; audio.apply(); store(save); mode = 'play'; pauseScreen(); });
}

function resultScreen() {
  if (level === RUSH) return rushResult();
  mode = 'result';
  const i = LEVELS.indexOf(level), won = s.phase === 'won';
  const stars = won ? starsFor(s) : 0;
  const best = save.stars[level.id] ?? 0, newBest = won && stars > best;
  if (newBest) { save.stars[level.id] = stars; store(save); }
  if (won && i === LEVELS.length - 1) return finaleScreen();
  const next = i + 1 < LEVELS.length && won ? i + 1 : -1;
  const pct = (n: number) => Math.min(100, (n / level.target) * 100);
  show(`<div class="card result">
    <small>${won ? 'Cleared' : 'Not this time'}</small>
    <h1>${won ? pick(RESULT.won) : RESULT.lost[s.why ?? 'race']}</h1>
    ${won ? `<div class="stars">${[1, 2, 3].map((k) => `<span class="${k <= stars ? 'on' : ''}" style="animation-delay:${0.9 + k * 0.25}s">★</span>`).join('')}${newBest && best ? '<b class="stamp">New best</b>' : ''}</div>` : ''}
    <div class="bars">
      <div class="bar bar--me"><span>Me</span><i style="--w:${pct(s.served)}%"></i><b data-count="${s.served}">0</b></div>
      <div class="bar bar--them"><span>Them</span><i style="--w:${pct(s.stolen)}%"></i><b data-count="${s.stolen}">0</b></div>
    </div>
    <p class="fine">Theirs: ${s.taken} picked up, ${s.walked} walked off waiting. Wrecked: ${s.wrecked}.${won && stars < 3 ? ` Three stars if they get ${level.stars[0]} or fewer.` : ''}</p>
    ${!newBest && best && best !== stars ? `<p class="best">Best ${[1, 2, 3].map((k) => `<i class="${k <= best ? '' : 'off'}">★</i>`).join('')}</p>` : ''}
    <div class="row">
      ${next >= 0 ? '<button class="btn btn--big" id="next">Next</button>' : ''}
      <button class="btn ${next >= 0 ? 'btn--plain' : ''}" id="retry">Retry</button>
      <button class="btn btn--plain" id="levels">Levels</button>
    </div>
  </div>`);
  // count the two totals up together, ticking as they go
  screen.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
    const to = Number(el.dataset.count);
    for (let n = 1; n <= to; n++) later(() => { el.textContent = String(n); if (el.closest('.bar--me')) audio.flag(Math.min(9, n >> 1)); }, 150 + n * (700 / Math.max(1, to)));
  });
  if (won) for (let k = 1; k <= stars; k++) later(() => audio.star(k), 900 + k * 250);
  if (newBest && best) later(() => audio.roadster(), 1800);
  on('#next', () => cardScreen(next));
  on('#retry', () => cardScreen(i));
  on('#levels', tourScreen);
}

function finaleScreen() {
  mode = 'result';
  const total = LEVELS.reduce((n, l) => n + (save.stars[l.id] ?? 0), 0);
  show(`<div class="card result">
    <small>World tour done</small>
    <h1>Six cities. Every block mine.</h1>
    <div class="stars"><span class="on" style="animation-delay:.3s">★</span><b class="total">${total} of ${LEVELS.length * 3}</b></div>
    <p class="gag">The old cabs have formed a union. I have formed a slightly larger union.</p>
    <p class="fine">${total < LEVELS.length * 3 ? 'Some stops still have a star or two left in them.' : 'Every star. The taxis would like a word.'}</p>
    <div class="row"><button class="btn btn--big" id="credits">Credits</button><button class="btn btn--plain" id="levels">Levels</button></div>
  </div>`);
  audio.win();
  on('#credits', creditsScreen);
  on('#levels', tourScreen);
}

function creditsScreen() {
  mode = 'credits';
  show(`<div class="card credits">
    <small>Credits</small>
    <h1>Who did what</h1>
    <ul>
      <li>Game, art, music and voices made for this game in code. No samples, no images.</li>
      <li>Fredoka font by Milena Brandão and Hafontia, and Patrick Hand by Patrick Wagesreiter, both SIL Open Font License.</li>
      <li>Code by Erwin Ried, with help from Claude.</li>
      <li>Cars are my own doodles. No logos, no real taxi companies.</li>
    </ul>
    <p class="fine">Fan-made concept. Not affiliated with Tesla. Cybercab is a name I borrowed for a joke.</p>
    <div class="row"><button class="btn" id="back">Back</button></div>
  </div>`);
  on('#back', titleScreen);
}

// ---------- game flow ----------

function startAttract() {
  attract = true; endTimer = -1; clearBoard();
  hud.hidden = true; dock.hidden = true;
  s = newGame(LEVELS[0], 11);
  mind = { rng: 99 };
  view.reset(); ui.selected = -1; ui.slow = false; ui.calls.clear();
  resize();
}

function begin(l: Level) {
  attract = false;
  s = newGame(l);
  flags = []; acc = 0; endTimer = -1; lastMe = 0; lastThem = 0; clearBoard();
  ui.selected = -1; ui.slow = false; ui.calls.clear(); ui.cursor = null;
  ui.hint = LEVELS.indexOf(l) === 0 ? { cab: s.cabs[0].id, pts: [], pulse: true } : null;
  hintClock = 0;
  view.reset();
  hud.hidden = true; dock.hidden = true;
  $('name').textContent = l.name;
  $('goal').textContent = String(l.target);
  $('goal').parentElement!.firstChild!.textContent = l.rush ? 'they need' : 'first to';
  $('meIcon').replaceChildren(View.icon('cab', 28));
  $('themIcon').replaceChildren(...[...new Set(l.rivals.map((r) => r.kind))].slice(0, 2).map((k, n) => View.icon(k, 28, 2 + n)));
  audio.playSong(l.city);
  resize();
  refreshHud();
}

function select(id: number) {
  if (s.phase !== 'play') return;
  if (ui.selected === id) return finish();
  if (flags.length) return; // flags are for keeps: this cab's move is finished in my gold, not swapped
  // a cab on its way is on its way: no new orders until it is home, or wrecked
  if (s.cabs.find((c) => c.id === id)?.path.length) { statusEl.textContent = 'On its way. Wait till it is home.'; statusHold = 1.5; audio.undo(); return; }
  if (ui.selected >= 0) finish(false);
  ui.selected = id; ui.slow = true; flags = [];
  hold(s, id, true);
  if (ui.hint) ui.hint.pulse = false;
  audio.select();
  refreshDock();
}

/** Lets the selected cab go once its last flag is in my gold. Before the first flag, it just puts the cab down.
 *  In between, nothing lets go of it: flags are for keeps. A wreck (force) ends it whatever. */
function finish(sound = true, force = false) {
  if (ui.selected < 0) return;
  const cab = s.cabs.find((c) => c.id === ui.selected);
  const sent = !!cab && cab.path.length > 0 && !!s.owned[(() => { const w = cab.path[cab.path.length - 1]; return Math.floor(w.y) * s.w + Math.floor(w.x); })()];
  if (flags.length && !sent && !force && cab) { statusEl.textContent = 'Flags stay. Finish in my gold.'; statusHold = 1.5; audio.undo(); return; }
  if (sound && flags.length) audio.go();
  hold(s, ui.selected, false);
  ui.selected = -1; ui.slow = false; flags = [];
  refreshDock();
}

function addFlag(p: Pt) {
  const cab = s.cabs.find((c) => c.id === ui.selected);
  if (!cab || flags.length >= MAX_FLAGS) return;
  if (cab.air) { statusEl.textContent = 'In the air. Plan when it lands.'; statusHold = 1.5; return; }
  // keep the raw tap: a tap on a roof is how a Roadster is told to hop
  const q = snap(s, p), last = flags[flags.length - 1];
  if (last && Math.hypot(snap(s, last).x - q.x, snap(s, last).y - q.y) < 0.5) return;
  // a roof tap snaps to the street, except for a Roadster, which hops over it
  const hop = cab.roadster && cab.hops > 0 && !!s.map.blocked[Math.floor(p.y) * s.w + Math.floor(p.x)];
  const home = !hop && !!s.owned[Math.floor(q.y) * s.w + Math.floor(q.x)];
  // a move has to leave my gold: from home, the first flag goes outside it
  if (!flags.length && home && s.owned[cab.cell]) {
    statusEl.textContent = 'First flag goes outside my gold.'; statusHold = 1.8;
    view.float(q.x, q.y, 'Outside', '#a8740c');
    audio.undo();
    return;
  }
  // the last flag of a move has to go home: a tap outside my gold is refused
  if (flags.length === MAX_FLAGS - 1 && !home) {
    statusEl.textContent = 'Last flag goes in my gold.'; statusHold = 1.8;
    view.float(q.x, q.y, 'In the gold', '#a8740c');
    audio.undo();
    return;
  }
  flags.push({ x: p.x, y: p.y });
  command(s, cab.id, flags);
  audio.flag(flags.length - 1);
  if (home) return finish(); // a flag in my gold means go
  refreshDock();
}

function nextCab() {
  if (!s.cabs.length || s.phase !== 'play') return;
  const i = s.cabs.findIndex((c) => c.id === ui.selected);
  select(s.cabs[(i + 1) % s.cabs.length].id);
}

/** A tap or click on the map, in board cells. */
function tapBoard(p: Pt) {
  if (mode !== 'play' || s.phase !== 'play') return;
  if (p.x < 0 || p.y < 0 || p.x > s.w || p.y > s.h) { finish(); return; }
  // generous reach (at least 26 px) for the cab I mean; a tight one for switching, so flags near other cabs still land
  const reach = Math.max(1.1, 26 / view.cs);
  const dist = (id: number) => { const c = s.cabs.find((k) => k.id === id); return c ? Math.hypot(c.x - p.x, c.y - p.y) : 99; };
  let near = -1, best = 99;
  for (const c of s.cabs) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < best) { best = d; near = c.id; } }
  if (ui.selected >= 0) {
    // tapping the selected cab again means done; keep that target tight so a flag right next to it still lands
    // a tap on another cell (a roof next to a Roadster, say) is a flag, not "done"; only the cab's own cell gets the wide reach
    const me = s.cabs.find((k) => k.id === ui.selected);
    const ownCell = !!me && Math.floor(p.x) + Math.floor(p.y) * s.w === me.cell;
    const roofHop = !!me && me.roadster && me.hops > 0 && !!s.map.blocked[Math.floor(p.x) + Math.floor(p.y) * s.w];
    if (!roofHop && dist(ui.selected) < (flags.length || !ownCell ? Math.max(0.5, 10 / view.cs) : reach)) {
      // tapping the selected cab again puts it down, but only before the first flag
      return finish(false);
    }
    // before the first flag a tap on another cab switches to it; after that every tap is a flag
    if (!flags.length && near >= 0 && near !== ui.selected && best < reach) return select(near);
    return addFlag(p);
  }
  if (near >= 0 && best < reach) return select(near);
  statusEl.textContent = 'Tap a Cybercab first.';
  statusHold = 1.5;
}

function refreshDock() {
  const sel = ui.selected >= 0;
  statusEl.classList.toggle('is-slow', sel);
  const narrow = innerWidth < 620;
  statusEl.textContent = !sel ? (ui.hint?.pulse ? 'Tap the circled Cybercab.' : 'Tap a Cybercab.')
    : !flags.length && s.cabs.find((c) => c.id === ui.selected)?.roadster && (s.cabs.find((c) => c.id === ui.selected)?.hops ?? 0) > 0
      ? (narrow ? 'Street, or a roof to hop.' : 'Roadster. Tap the street, or a roof to hop over it.')
    : !flags.length ? (narrow ? 'Up to 4 flags. End in gold.' : 'Up to 4 flags. The last one in my gold, and I go.')
    : flags.length === MAX_FLAGS - 1 ? (narrow ? 'Last one: my gold.' : 'Last flag goes in my gold.')
    : narrow ? `Flag ${flags.length} of 4.` : `Flag ${flags.length} of 4. A flag in my gold and I go.`;
}

function refreshHud() {
  const me = $('me'), them = $('them');
  if (s.served !== lastMe) { me.textContent = String(s.served); me.classList.remove('bump'); void me.offsetWidth; me.classList.add('bump'); lastMe = s.served; }
  if (s.stolen !== lastThem) { them.textContent = String(s.stolen); them.classList.remove('bump'); void them.offsetWidth; them.classList.add('bump'); lastThem = s.stolen; }
  me.textContent = String(s.served); them.textContent = String(s.stolen);
  const n = s.cabs.length, left = Math.max(0, Math.ceil(s.level.timeLimit - s.tick * DT));
  $('cabs').textContent = `${n} Cybercab${n === 1 ? '' : 's'}`;
  // the meter only shows when it matters: the last minute, red in the last 20 s
  const time = $('time');
  if (s.level.rush) { time.hidden = false; time.textContent = clock(s.tick * DT); time.classList.remove('is-low'); return; }
  time.hidden = left > 60;
  if (left <= 60) { time.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; time.classList.toggle('is-low', left <= 20); }
}

// ---------- what happened this tick ----------

const bonkAt = new Map<number, number>();
/** Delayed labels belong to the board they were made on; a new board cancels them. */
let boardTimers: number[] = [];
const soon = (fn: () => void, ms: number) => { boardTimers.push(window.setTimeout(fn, ms)); };
function clearBoard() { boardTimers.forEach(clearTimeout); boardTimers = []; bonkAt.clear(); }
let lastBonk = 0, lastBonkFloat = 0;

function events() {
  for (const e of s.events) {
    switch (e.type) {
      case 'capture':
        if (!attract) ui.hint = null;
        view.captured(s, e.cells, e.x, e.y);
        if (!attract) audio.capture(e.cells.length, e.riders.length);
        if (e.riders.length) view.float(e.x, e.y, `+${e.riders.length}`, '#a8740c', true); // gold means mine
        const quiet = s.events.some((k) => k.type === 'roadster');
        e.riders.forEach((cell, k) => {
          const x = (cell % s.w) + 0.5, y = Math.floor(cell / s.w) + 0.5;
          if (!attract) audio.say('yay', audio.chordNote(k, 1), audio.now + 0.15 + k * 0.12, 0.8);
          if (!quiet) soon(() => view.float(x, y, 'yay!', '#d9467a'), 120 * k);
        });
        break;
      case 'cut': {
        view.shake();
        const r = s.rivals.find((k) => k.id === e.rival);
        if (r) { const p = rivalPos(r); view.bubble(p.x, p.y, cutLine(e.kind), r.id); }
        if (!attract) { audio.cut(); audio.honk(e.kind); }
        break;
      }
      case 'towed':
        view.float(e.x, e.y, towedLine(), '#e2453a', true);
        if (!attract) audio.towed();
        if (ui.selected === e.cab) { flags = []; finish(false, true); }
        break;
      case 'pop':
        view.pop(e.cab);
        soon(() => view.float(e.x, e.y, 'New cab', '#1d8f78'), 400);
        if (!attract) audio.pop();
        break;
      case 'roadster':
        view.pop(e.cab);
        view.float(e.x, e.y, 'Roadster!', '#4f7fae', true);
        if (!attract) { statusEl.textContent = `Roadster! Select it, then tap a roof to hop. ${B.roadster.hops} hops.`; statusHold = 4; }
        if (!attract) audio.roadster();
        break;
      case 'fly':
        view.float(e.x + view.up.x * 1.2, e.y + view.up.y * 1.2, e.hops ? `Hop! ${e.hops} left` : 'Last hop!', '#4f7fae');
        if (!attract) audio.fly();
        break;
      case 'flag':
        // a flag the cab just reached is done; replanning must not send it back there
        if (e.cab === ui.selected && flags.length) { flags.shift(); refreshDock(); }
        if (!attract) audio.flag(0);
        break;
      case 'bonk': {
        // a lesson, not a drum track: each beetle bonks out loud once every 4 s, and the sound at most once a second
        const now = performance.now();
        if (attract || now - (bonkAt.get(e.rival) ?? -1e9) < 12000) break;
        bonkAt.set(e.rival, now);
        if (now - lastBonkFloat > 2000) { view.float(e.x, e.y, 'bonk', '#4a5a80'); lastBonkFloat = now; }
        if (now - lastBonk > 1000) { audio.bonk(); lastBonk = now; }
        break;
      }
      case 'polite':
        view.bubble(e.x, e.y, politeLine(), e.rival);
        if (!attract) audio.polite();
        break;
      case 'rivalLand':
        view.float(e.x, e.y, e.mine ? `Took ${e.mine} of mine` : 'Claimed', '#4a5a80', true);
        if (e.riders) soon(() => view.float(e.x, e.y + 1.4, `+${e.riders} for them`, '#4a5a80', true), 500);
        if (!attract) { audio.claim(); if (e.mine) view.shake(); }
        break;
      case 'snip':
        view.float(e.x, e.y, 'Snip', '#1d8f78', true);
        if (!attract) audio.undo();
        break;
      case 'arrive':
        view.float(e.x, e.y, 'One more', '#a8740c', true);
        if (!attract) audio.honk(e.kind);
        break;
      case 'stolen':
        if (e.kind) { view.bubble(e.x, e.y, stolenLine(e.kind), e.rival); if (!attract) audio.stolen(); }
        else { view.float(e.x, e.y, walkedLine(), '#4a5a80'); soon(() => view.float(e.x, e.y + 1.2, '+1 for them', '#4a5a80'), 300); if (!attract) audio.stolen(); }
        break;
      case 'won':
      case 'lost':
        if (attract) break;
        flags = []; finish(false, true);
        endTimer = 1.4;
        setTimeout(() => (s.phase === 'won' ? audio.win() : audio.lose()), 300);
        break;
    }
  }
}

// ---------- riders calling on the beat ----------

/** On each beat at most one rider shouts. Calm riders every two bars, worried ones every bar, desperate ones every other beat.
 *  Voices land on tones of the chord that is playing, so the street sings along instead of yelling over it. */
function onStep(stepNo: number, time: number) {
  if (stepNo % 4 || (mode !== 'play' && !attract) || s.phase !== 'play') return;
  let who = -1, worst = -1;
  for (const r of s.riders) {
    const imp = impatience(s, r);
    const every = imp >= 0.8 ? 8 : imp >= 0.5 ? 16 : 32;
    const phase = (r.id * 12) % every;
    if ((stepNo - phase) % every !== 0) continue;
    if (imp > worst) { worst = imp; who = r.id; }
  }
  if (who < 0) return;
  const r = s.riders.find((k) => k.id === who)!;
  const [word, text] = CALL_WORDS[(r.id + Math.floor(stepNo / 32)) % CALL_WORDS.length];
  const delay = Math.max(0, time - audio.now);
  if (!attract && worst >= 0.5) audio.say(word as Word, audio.voiceTone(r.id + (worst >= 0.8 ? 1 : 0), stepNo), time, 0.45 + worst * 0.6);
  ui.calls.set(r.id, { t: view.time + delay, word: worst >= 0.8 ? text.replace('!', '!!') : text });
}
audio.onStep = onStep;
let fakeStep = 0, fakeClock = 0; // keeps riders waving before sound is unlocked

// ---------- input ----------

// the title sits over the canvas, so any first touch anywhere unlocks sound and starts the title song
document.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pauseScreen(); audio.sleep(true); } else audio.sleep(false);
});
let keyed = false; // focus rings only after a key or pad press, never on touch

canvas.addEventListener('pointerdown', (ev) => {
  audio.unlock();
  if (attract) return;
  ui.cursor = null;
  keyed = false;
  tapBoard(view.toBoard(ev.clientX, ev.clientY));
});
$('pause').addEventListener('click', () => { audio.unlock(); audio.click(); pauseScreen(); });

function cursorMove(dx: number, dy: number) {
  if (mode !== 'play') return;
  const c = ui.cursor ?? (() => { const cab = s.cabs.find((k) => k.id === ui.selected) ?? s.cabs[0]; return cab ? { x: cab.x, y: cab.y } : { x: s.w / 2, y: s.h / 2 }; })();
  // the arrows move across the screen, so turn them with the board
  const [bx, by] = view.rot ? [dy, -dx] : [dx, dy];
  ui.cursor = { x: Math.max(0.5, Math.min(s.w - 0.5, c.x + bx)), y: Math.max(0.5, Math.min(s.h - 0.5, c.y + by)) };
}

addEventListener('keydown', (ev) => {
  audio.unlock();
  if (!keyed && ev.isTrusted) { keyed = true; if (mode !== 'play') screen.querySelector<HTMLElement>('button:not([disabled]):not(#back)')?.focus(); }
  const k = ev.key;
  if (mode === 'play') {
    const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
    if (move[k]) { cursorMove(...move[k]); ev.preventDefault(); return; }
    if (k === 'Enter' && ui.cursor) { tapBoard(ui.cursor); ev.preventDefault(); return; }
    if (k === 'Tab') { nextCab(); ev.preventDefault(); return; }
    if (k === ' ') { finish(false); ev.preventDefault(); return; }
    if (k === 'Escape' || k === 'p') { pauseScreen(); return; }
  } else if (k === 'Escape') {
    if (mode === 'pause') { mode = 'play'; show(''); dock.hidden = false; }
    else if (mode === 'tour' || mode === 'credits') titleScreen();
    else if (mode === 'card' || mode === 'result') tourScreen();
  }
});

// gamepad: stick or d-pad moves the cursor, A taps, B or X puts the cab down (before its first flag), RB next cab, Start pauses
const padWas: boolean[] = [];
let padMove = 0;
function pollPad(dt: number) {
  const pad = navigator.getGamepads?.().find((p) => p);
  if (!pad) return;
  if (!keyed && pad.buttons.some((b) => b.pressed)) { keyed = true; screen.querySelector<HTMLElement>('button:not([disabled])')?.focus(); }
  const down = (i: number) => !!pad.buttons[i]?.pressed;
  const pressed = (i: number) => { const d = down(i), was = padWas[i]; padWas[i] = d; return d && !was; };
  if (mode === 'play') {
    const ax = Math.abs(pad.axes[0]) > 0.4 ? Math.sign(pad.axes[0]) : down(14) ? -1 : down(15) ? 1 : 0;
    const ay = Math.abs(pad.axes[1]) > 0.4 ? Math.sign(pad.axes[1]) : down(12) ? -1 : down(13) ? 1 : 0;
    padMove -= dt;
    if ((ax || ay) && padMove <= 0) { cursorMove(ax, ay); padMove = 0.12; }
    if (pressed(0) && ui.cursor) tapBoard(ui.cursor);
    if (pressed(1) || pressed(2)) finish(false);
    if (pressed(5)) nextCab();
    if (pressed(9)) pauseScreen();
  } else {
    // menus: A presses whatever button has focus, d-pad walks the buttons
    const btns = [...screen.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
    const at = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (pressed(0) && at >= 0) btns[at].click();
    if (pressed(15) || pressed(13)) btns[(at + 1) % btns.length]?.focus();
    if (pressed(14) || pressed(12)) btns[(at - 1 + btns.length) % btns.length]?.focus();
    if (pressed(1) || pressed(9)) dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  }
}

// ---------- frame loop ----------

let last = performance.now();
let fcState: State | null = null, fcTick = 0;
// slow motion eases in and out instead of snapping: 0 is full speed, 1 is fully slowed
let slowEase = 0, wasSlow = false;
let idleFor = 0; // seconds with a cab ready at home and nothing picked
const smooth = (k: number) => k * k * (3 - 2 * k);
function frame(now: number) {
  const real = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  pollPad(real);
  const running = (mode === 'play' || attract) && s.phase === 'play' && mode !== 'pause';
  // about half a second into slow motion, a third of a second back out, with a whoosh each way
  // a long, slow sink into slow motion and a long climb back out, so it reads as a whoosh
  slowEase = ui.slow ? Math.min(1, slowEase + real / 1.1) : Math.max(0, slowEase - real / 0.9);
  // cabs ready at home and nothing picked for a while: circle them until I tap one
  const ready = mode === 'play' && !attract && ui.selected < 0 && s.phase === 'play' ? s.cabs.filter((c) => !c.path.length && !c.limp && s.owned[c.cell]).map((c) => c.id) : [];
  idleFor = ready.length ? idleFor + real : 0;
  ui.nudge = idleFor > 3 ? ready : [];
  if (ui.slow !== wasSlow) { wasSlow = ui.slow; if (mode === 'play' && !attract) audio.whoosh(ui.slow); }
  if (running) {
    acc += real * timeScale * (1 + (B.slowmo - 1) * smooth(slowEase));
    while (acc >= DT) {
      acc -= DT;
      remember();
      if (attract) act(s, 'smart', mind);
      step(s);
      events();
      if (attract && s.phase !== 'play') { startAttract(); break; }
    }
    if (!audio.ctx) {
      fakeClock += real;
      const sd = 60 / 110 / 4;
      while (fakeClock >= sd) { fakeClock -= sd; onStep(fakeStep++, 0); }
    }
  }
  // the old taxis' next few seconds, redrawn a few times a second (and at once for a new game)
  if (s !== fcState || s.tick - fcTick >= 6 || s.tick < fcTick) { fcState = s; fcTick = s.tick; ui.forecast = s.phase === 'play' ? forecast(s, B.forecast) : new Map(); }
  if (endTimer > 0 && mode === 'play') { endTimer -= real; if (endTimer <= 0) { hud.hidden = true; dock.hidden = true; resultScreen(); } }
  if (!attract) refreshHud();
  if (ui.hint && mode === 'play' && (hintClock -= real) <= 0) { // refresh the suggested first loop every few seconds
    hintClock = 3;
    const c = s.cabs.find((k) => k.id === ui.hint!.cab) ?? s.cabs[0];
    if (c) {
      ui.hint.cab = c.id;
      const pts = !c.path.length && s.owned[c.cell] ? suggest(s, c.id, { rng: 5 }) : null;
      ui.hint.pts = pts ? preview(s, c.id, pts) : [];
    }
  }
  audio.duck(mode === 'pause' || mode === 'result' ? 0.3 : Math.round((1 - 0.3 * smooth(slowEase)) * 50) / 50); // the music sinks with the slow-down
  audio.thin = ui.slow && mode === 'play';
  audio.tension = !attract && mode === 'play' && s.phase === 'play' && s.stolen >= s.level.target - 3;
  audio.ahead = attract || s.served >= s.stolen;
  audio.closing = !attract && mode === 'play' && s.phase === 'play' && s.served >= s.level.target - 2;
  if (statusHold > 0 && (statusHold -= real) <= 0) refreshDock();
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  view.draw(between(running ? Math.min(1, acc / DT) : 1), ui, mode === 'pause' ? 0 : real * (ui.slow ? 0.5 : 1));
  requestAnimationFrame(frame);
}

// ---------- smooth motion between ticks ----------
// In slow motion the sim ticks only a few times a second; the cars are drawn part way between the last two ticks.
const prevCab = new Map<number, { x: number; y: number; h: number }>();
const prevRival = new Map<number, Pt>();
function remember() {
  prevCab.clear(); prevRival.clear();
  for (const c of s.cabs) prevCab.set(c.id, { x: c.x, y: c.y, h: c.heading });
  for (const r of s.rivals) prevRival.set(r.id, rivalPos(r));
}
function between(a: number): State {
  if (a >= 1 || (!prevCab.size && !prevRival.size)) return s;
  const lerp = (p: number, q: number) => p + (q - p) * a;
  const cabs = s.cabs.map((c) => {
    const p = prevCab.get(c.id);
    if (!p || Math.hypot(c.x - p.x, c.y - p.y) > 2) return c; // a new cab, or one that jumped: no smear
    const dh = Math.atan2(Math.sin(c.heading - p.h), Math.cos(c.heading - p.h));
    return { ...c, x: lerp(p.x, c.x), y: lerp(p.y, c.y), heading: p.h + dh * a };
  });
  const rivals = s.rivals.map((r) => {
    const p = prevRival.get(r.id), q = rivalPos(r);
    if (!p || Math.hypot(q.x - p.x, q.y - p.y) > 2) return r;
    // put it at the blended point: a car sitting exactly on a cell with no move left to make
    const x = lerp(p.x, q.x) - 0.5, y = lerp(p.y, q.y) - 0.5;
    return { ...r, x, y, nx: x, ny: y, t: 0 };
  });
  return { ...s, cabs, rivals };
}

// a test hook: lets the browser test find the cabs and ask the bot for a good route
declare global { interface Window { __game: unknown } }
window.__game = {
  get state() { return s; }, get mode() { return mode; }, view, ui,
  set timeScale(v: number) { timeScale = v; },
  levels: LEVELS,
  plan: (cabId: number) => suggest(s, cabId, { rng: s.tick + 1 }),
};

resize();
// canvas text only uses a web font once it has loaded, so ask for it before the first frame
void document.fonts?.load('600 20px "Fredoka Variable"');
void document.fonts?.load('400 20px "Patrick Hand"');
$('loading').remove();
titleScreen();
requestAnimationFrame(frame);
