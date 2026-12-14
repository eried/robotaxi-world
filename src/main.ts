// The browser side: screens, input, sound and the frame loop. The rules live in sim/, untouched by any of this.
import './style.css';
import B from './balance.json';
import { audio, type Word } from './audio/audio';
import { CALL_WORDS, cutLine, NAMES, politeLine, RESULT, RULES, stolenLine, towedLine, walkedLine, pick } from './copy';
import { load, store } from './save';
import { act, suggest, type Mind } from './sim/bots';
import type { CityId } from './sim/map';
import { command, DT, impatience, newGame, rivalPos, snap, starsFor, step, type Kind, type Level, type State } from './sim/sim';
import type { Pt } from './sim/path';
import { View, type UiState } from './render/view';

const LEVELS = B.levels as unknown as Level[];
const CITY_NAME: Record<CityId, string> = { ny: 'New York', bangkok: 'Bangkok', london: 'London', mexico: 'Mexico City', tokyo: 'Tokyo' };
const CITY_BLURB: Record<CityId, string> = {
  ny: 'Yellow cabs. Right turns only, mostly.',
  bangkok: 'Tuk-tuks zigzag. Canals do not.',
  london: 'Black cabs know where I am.',
  mexico: 'Beetles. Straight, then straight back.',
  tokyo: 'Sedans on a timetable. Very polite. Very persistent.',
};
const CITY_ORDER: CityId[] = ['ny', 'bangkok', 'london', 'mexico', 'tokyo'];
const MAX_FLAGS = 8;
const IDLE_GO = 3; // seconds without a tap before a planned route just goes

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const ctx = canvas.getContext('2d')!;
const view = new View(ctx);
const screen = $('screen'), hud = $('hud'), dock = $('dock');
const statusEl = $('status'), goBtn = $<HTMLButtonElement>('go'), undoBtn = $<HTMLButtonElement>('undo');
const save = load();
audio.music = save.music; audio.sound = save.sound;

type Mode = 'title' | 'tour' | 'card' | 'play' | 'pause' | 'result' | 'credits';
let mode: Mode = 'title';
let level: Level = LEVELS[0];
let s: State = newGame(level);
let attract = true; // the title screen has a bot playing behind it
let mind: Mind = { rng: 7 };
const ui: UiState = { selected: -1, slow: false, cursor: null, calls: new Map() };
let flags: Pt[] = [];
let idle = 0;
let acc = 0;
let endTimer = -1;
let lastMe = 0, lastThem = 0;
let timeScale = 1; // only the browser test changes this, to play a level faster

// ---------- layout ----------

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const playing = !attract;
  const top = playing ? (innerWidth < 620 ? 58 : 70) : 0;
  const bottom = playing ? (innerWidth < 620 ? 62 : 72) : 0;
  view.layout(innerWidth, innerHeight, top, bottom, s.w, s.h, dpr);
}
addEventListener('resize', resize);

// ---------- screens ----------

function show(html: string, dim = true) {
  screen.innerHTML = html;
  screen.classList.toggle('is-dim', dim && html !== '');
  const first = screen.querySelector<HTMLElement>('[autofocus]') ?? screen.querySelector<HTMLElement>('button:not([disabled])');
  first?.focus({ preventScroll: true });
}
function on(sel: string, fn: () => void) {
  screen.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => { audio.unlock(); audio.click(); fn(); }));
}
const unlocked = (i: number) => i === 0 || (save.stars[LEVELS[i - 1].id] ?? 0) > 0;
const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

function titleScreen() {
  mode = 'title';
  startAttract();
  audio.playSong('title');
  show(`<div class="title">
    <h1>Cybercab<br>Turf</h1>
    <div class="tag">Loop the block. The block is mine.</div>
    <div class="row">
      <button class="btn" id="play" autofocus>Play</button>
      <button class="btn btn--plain" id="credits">Credits</button>
    </div>
    <div class="fine">Fan-made concept. Not affiliated with Tesla.</div>
    <div class="title__cars" id="tcars"></div>
  </div>`, false);
  $('tcars').append(View.icon('cab', 110, 4), View.icon('yellow', 64, 2));
  on('#play', tourScreen);
  on('#credits', creditsScreen);
}

function tourScreen() {
  mode = 'tour';
  if (!attract) startAttract();
  audio.playSong('title');
  const cities = CITY_ORDER.map((c) => {
    const list = LEVELS.map((l, i) => ({ l, i })).filter((x) => x.l.city === c);
    const open = list.some((x) => unlocked(x.i));
    const kinds = [...new Set(list.flatMap((x) => x.l.rivals.map((r) => r.kind)))];
    return `<section class="city${open ? '' : ' is-locked'}">
      <div class="city__icon" data-kinds="${kinds.join(',')}"></div>
      <h2>${CITY_NAME[c]}</h2>
      <p>${CITY_BLURB[c]}</p>
      <div class="city__levels">${list.map(({ l, i }) => {
        const st = save.stars[l.id] ?? 0;
        return `<button class="btn lvl" data-level="${i}" ${unlocked(i) ? '' : 'disabled'}>${l.name.replace(CITY_NAME[c] + ' ', '')}<span>${unlocked(i) ? starText(st) : 'locked'}</span></button>`;
      }).join('')}</div>
    </section>`;
  }).join('');
  show(`<div class="tour">
    <div class="tour__head"><button class="btn btn--icon" id="back" aria-label="Back">&lt;</button><h1>World tour</h1></div>
    <div class="cities">${cities}</div>
  </div>`);
  screen.querySelectorAll<HTMLElement>('.city__icon').forEach((el) => el.dataset.kinds!.split(',').forEach((k, i) => el.appendChild(View.icon(k as Kind, 40, i + 3))));
  on('#back', titleScreen);
  screen.querySelectorAll<HTMLElement>('[data-level]').forEach((el) => el.addEventListener('click', () => { audio.unlock(); audio.click(); cardScreen(Number(el.dataset.level)); }));
}

function cardScreen(i: number) {
  level = LEVELS[i];
  mode = 'card';
  begin(level);
  const kinds = [...new Set(level.rivals.map((r) => r.kind))];
  const first = i === 0;
  show(`<div class="card">
    <small>${CITY_NAME[level.city]}, level ${(i % 4) + 1}</small>
    <h1>${level.name}</h1>
    <p class="gag">${level.gag}</p>
    <div class="rules">${kinds.map((k) => `<div class="rule"><span data-icon="${k}"></span><div><b>${NAMES[k]}.</b> ${RULES[k]}</div></div>`).join('')}</div>
    <p>${first
      ? 'Tap a Cybercab, then tap the street to drop flags. Get back to the gold and the loop is mine, riders included. Old cabs that touch my trail cut it.'
      : `Serve ${level.target} riders before the old cabs take ${level.target}.`}</p>
    <div class="row"><button class="btn" id="drive" autofocus>Drive</button><button class="btn btn--plain" id="levels">Levels</button></div>
  </div>`);
  screen.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => el.appendChild(View.icon(el.dataset.icon as Kind, 44, 5)));
  on('#drive', () => { mode = 'play'; show(''); hud.hidden = false; dock.hidden = false; refreshDock(); });
  on('#levels', tourScreen);
}

function pauseScreen() {
  if (mode !== 'play') return;
  mode = 'pause';
  show(`<div class="card">
    <small>Paused</small>
    <h1>${level.name}</h1>
    <div class="row"><button class="btn" id="resume" autofocus>Resume</button><button class="btn btn--plain" id="restart">Restart</button><button class="btn btn--plain" id="levels">Levels</button></div>
    <div class="row"><button class="btn btn--small" id="music">Music: ${audio.music ? 'on' : 'off'}</button><button class="btn btn--small" id="sound">Sound: ${audio.sound ? 'on' : 'off'}</button></div>
  </div>`);
  on('#resume', () => { mode = 'play'; show(''); });
  on('#restart', () => cardScreen(LEVELS.indexOf(level)));
  on('#levels', tourScreen);
  on('#music', () => { audio.music = save.music = !audio.music; audio.apply(); store(save); mode = 'play'; pauseScreen(); });
  on('#sound', () => { audio.sound = save.sound = !audio.sound; audio.apply(); store(save); mode = 'play'; pauseScreen(); });
}

function resultScreen() {
  mode = 'result';
  const i = LEVELS.indexOf(level), won = s.phase === 'won';
  const stars = won ? starsFor(s) : 0;
  if (won && stars > (save.stars[level.id] ?? 0)) { save.stars[level.id] = stars; store(save); }
  const next = i + 1 < LEVELS.length && won ? i + 1 : -1;
  show(`<div class="card">
    <small>${won ? 'Cleared' : 'Not this time'}</small>
    <h1>${won ? pick(RESULT.won) : RESULT.lost[s.why ?? 'race']}</h1>
    ${won ? `<div class="stars">${[1, 2, 3].map((k) => `<span class="${k <= stars ? 'on' : ''}" style="animation-delay:${0.2 + k * 0.25}s">★</span>`).join('')}</div>` : ''}
    <p>I served ${s.served}. The old cabs took ${s.stolen}. ${won && stars < 3 ? `Three stars if they take ${Math.floor(level.target / 3)} or fewer.` : ''}</p>
    <div class="row">
      ${next >= 0 ? '<button class="btn" id="next" autofocus>Next</button>' : ''}
      <button class="btn ${next >= 0 ? 'btn--plain' : ''}" id="retry" ${next >= 0 ? '' : 'autofocus'}>Retry</button>
      <button class="btn btn--plain" id="levels">Levels</button>
    </div>
  </div>`);
  if (won) for (let k = 1; k <= stars; k++) setTimeout(() => audio.star(k), 200 + k * 250);
  on('#next', () => cardScreen(next));
  on('#retry', () => cardScreen(i));
  on('#levels', tourScreen);
}

function creditsScreen() {
  mode = 'credits';
  show(`<div class="card credits">
    <small>Credits</small>
    <h1>Who did what</h1>
    <ul>
      <li>Game, art, music and voices made for this game in code. No samples, no images, no fonts downloaded.</li>
      <li>Code by Erwin Ried, with help from Claude.</li>
      <li>Cars are my own doodles. No logos, no real taxi companies.</li>
    </ul>
    <p class="fine">Fan-made concept. Not affiliated with Tesla. Cybercab is a name I borrowed for a joke.</p>
    <div class="row"><button class="btn" id="back" autofocus>Back</button></div>
  </div>`);
  on('#back', titleScreen);
}

// ---------- game flow ----------

function startAttract() {
  attract = true;
  hud.hidden = true; dock.hidden = true;
  s = newGame(LEVELS[0], 11);
  mind = { rng: 99 };
  view.reset(); ui.selected = -1; ui.slow = false; ui.calls.clear();
  resize();
}

function begin(l: Level) {
  attract = false;
  s = newGame(l);
  flags = []; idle = 0; acc = 0; endTimer = -1; lastMe = 0; lastThem = 0;
  ui.selected = -1; ui.slow = false; ui.calls.clear(); ui.cursor = null;
  view.reset();
  hud.hidden = true; dock.hidden = true;
  $('name').textContent = l.name;
  $('goal').textContent = String(l.target);
  $('meIcon').replaceChildren(View.icon('cab', 28));
  $('themIcon').replaceChildren(View.icon(l.rivals[0].kind, 28, 2));
  audio.playSong(l.city);
  resize();
  refreshHud();
}

function select(id: number) {
  if (ui.selected === id) return finish();
  if (ui.selected >= 0) finish(false);
  ui.selected = id; ui.slow = true; flags = []; idle = 0;
  audio.select();
  refreshDock();
}

function finish(sound = true) {
  if (ui.selected < 0) return;
  if (sound && flags.length) audio.go();
  ui.selected = -1; ui.slow = false; flags = [];
  refreshDock();
}

function addFlag(p: Pt) {
  const cab = s.cabs.find((c) => c.id === ui.selected);
  if (!cab || flags.length >= MAX_FLAGS) return;
  const q = snap(s, p);
  const last = flags[flags.length - 1];
  if (last && Math.hypot(last.x - q.x, last.y - q.y) < 0.5) return;
  flags.push(q);
  command(s, cab.id, flags);
  idle = 0;
  audio.flag(flags.length - 1);
  if (flags.length >= MAX_FLAGS) finish();
  refreshDock();
}

function undo() {
  if (ui.selected < 0 || !flags.length) return;
  flags.pop();
  command(s, ui.selected, flags);
  idle = 0;
  audio.undo();
  refreshDock();
}

function nextCab() {
  if (!s.cabs.length) return;
  const i = s.cabs.findIndex((c) => c.id === ui.selected);
  select(s.cabs[(i + 1) % s.cabs.length].id);
}

/** A tap or click on the map, in board cells. */
function tapBoard(p: Pt) {
  if (mode !== 'play' || s.phase !== 'play') return;
  let near = -1, best = 1.1;
  for (const c of s.cabs) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < best) { best = d; near = c.id; } }
  if (p.x < 0 || p.y < 0 || p.x > s.w || p.y > s.h) { finish(); return; }
  if (near >= 0 && (ui.selected < 0 || near === ui.selected || !flags.length)) return select(near);
  if (ui.selected >= 0) return addFlag(p);
  if (near >= 0) return select(near);
  statusEl.textContent = 'Tap a Cybercab first.';
}

function refreshDock() {
  const sel = ui.selected >= 0;
  goBtn.hidden = !sel || !flags.length;
  undoBtn.hidden = !sel || !flags.length;
  statusEl.classList.toggle('is-slow', sel);
  statusEl.textContent = !sel ? 'Tap a Cybercab.'
    : !flags.length ? 'Slow motion. Tap the street to drop a flag.'
    : flags.length >= MAX_FLAGS ? 'That is enough flags.'
    : `Flag ${flags.length}. Another, or Go.`;
}

function refreshHud() {
  const me = $('me'), them = $('them');
  if (s.served !== lastMe) { me.textContent = String(s.served); me.classList.remove('bump'); void me.offsetWidth; me.classList.add('bump'); lastMe = s.served; }
  if (s.stolen !== lastThem) { them.textContent = String(s.stolen); them.classList.remove('bump'); void them.offsetWidth; them.classList.add('bump'); lastThem = s.stolen; }
  me.textContent = String(s.served); them.textContent = String(s.stolen);
  const n = s.cabs.length, left = Math.max(0, Math.ceil(s.level.timeLimit - s.tick * DT));
  $('cabs').textContent = `${n} cab${n === 1 ? '' : 's'}  ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

// ---------- what happened this tick ----------

function events() {
  for (const e of s.events) {
    switch (e.type) {
      case 'capture':
        view.captured(s, e.cells, e.x, e.y);
        if (!attract) audio.capture(e.cells.length, e.riders.length);
        if (e.riders.length) view.float(e.x, e.y, `+${e.riders.length}`, '#1d8f78', true);
        e.riders.forEach((cell, k) => {
          const x = (cell % s.w) + 0.5, y = Math.floor(cell / s.w) + 0.5;
          if (!attract) audio.say('yay', 300 + k * 40, audio.now + 0.15 + k * 0.12);
          setTimeout(() => view.float(x, y, 'yay!', '#d9467a'), 120 * k);
        });
        break;
      case 'cut': {
        view.shake();
        const r = s.rivals.find((k) => k.id === e.rival);
        if (r) { const p = rivalPos(r); view.bubble(p.x, p.y, cutLine(e.kind), r.id); }
        view.float(e.x, e.y, '-1', '#e2453a', true);
        if (!attract) { audio.cut(); audio.honk(e.kind); }
        break;
      }
      case 'towed':
        view.float(e.x, e.y, towedLine(), '#e2453a', true);
        if (!attract) audio.towed();
        if (ui.selected === e.cab) finish(false);
        break;
      case 'pop':
        view.pop(e.cab);
        view.float(e.x, e.y, 'New cab', '#1d8f78');
        if (!attract) audio.pop();
        break;
      case 'flag':
        if (!attract) audio.flag(0);
        break;
      case 'polite':
        view.bubble(e.x, e.y, politeLine(), e.rival);
        if (!attract) audio.polite();
        break;
      case 'rivalLand':
        view.float(e.x, e.y, 'Claimed.', '#4a5a80', true);
        if (!attract) audio.claim();
        break;
      case 'stolen':
        if (e.kind) { view.bubble(e.x, e.y, stolenLine(e.kind), e.rival); if (!attract) audio.stolen(); }
        else { view.bubble(e.x, e.y, walkedLine()); if (!attract) audio.stolen(); }
        break;
      case 'won':
      case 'lost':
        if (attract) break;
        finish(false);
        endTimer = 1.4;
        setTimeout(() => (s.phase === 'won' ? audio.win() : audio.lose()), 300);
        break;
    }
  }
}

// ---------- riders calling on the beat ----------

/** Each 16th note: maybe one rider shouts. Calm riders once a bar, worried ones every half bar, desperate ones every beat. */
function onStep(stepNo: number, time: number) {
  if (stepNo % 2 || (mode !== 'play' && !attract) || s.phase !== 'play') return;
  let who = -1, worst = -1;
  for (const r of s.riders) {
    const imp = impatience(s, r);
    const every = imp >= 0.8 ? 4 : imp >= 0.5 ? 8 : 16;
    const phase = ((r.id * 6) % 16) & ~1;
    if ((stepNo - phase) % every !== 0) continue;
    if (imp > worst) { worst = imp; who = r.id; }
  }
  if (who < 0) return;
  const r = s.riders.find((k) => k.id === who)!;
  const [word, text] = CALL_WORDS[(r.id + Math.floor(stepNo / 16)) % CALL_WORDS.length];
  const pitch = 170 + ((r.id * 53) % 160);
  const delay = Math.max(0, time - audio.now);
  if (!attract) audio.say(word as Word, pitch * (1 + worst * 0.15), time);
  ui.calls.set(r.id, { t: view.time + delay, word: worst >= 0.8 ? text.replace('!', '!!') : text });
}
audio.onStep = onStep;
let fakeStep = 0, fakeClock = 0; // keeps riders waving before sound is unlocked

// ---------- input ----------

canvas.addEventListener('pointerdown', (ev) => {
  audio.unlock();
  if (attract) return;
  ui.cursor = null;
  tapBoard(view.toBoard(ev.clientX, ev.clientY));
});
goBtn.addEventListener('click', () => { audio.unlock(); finish(); });
undoBtn.addEventListener('click', () => { audio.unlock(); undo(); });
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
  const k = ev.key;
  if (mode === 'play') {
    const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
    if (move[k]) { cursorMove(...move[k]); ev.preventDefault(); return; }
    if (k === 'Enter' && ui.cursor) { tapBoard(ui.cursor); ev.preventDefault(); return; }
    if (k === 'Tab') { nextCab(); ev.preventDefault(); return; }
    if (k === ' ') { finish(); ev.preventDefault(); return; }
    if (k === 'Backspace' || k === 'z') { undo(); ev.preventDefault(); return; }
    if (k === 'Escape' || k === 'p') { pauseScreen(); return; }
  } else if (k === 'Escape') {
    if (mode === 'pause') { mode = 'play'; show(''); }
    else if (mode === 'tour' || mode === 'credits') titleScreen();
    else if (mode === 'card' || mode === 'result') tourScreen();
  }
});

// gamepad: stick or d-pad moves the cursor, A taps, B undoes, X goes, RB next cab, Start pauses
const padWas: boolean[] = [];
let padMove = 0;
function pollPad(dt: number) {
  const pad = navigator.getGamepads?.().find((p) => p);
  if (!pad) return;
  const down = (i: number) => !!pad.buttons[i]?.pressed;
  const pressed = (i: number) => { const d = down(i), was = padWas[i]; padWas[i] = d; return d && !was; };
  if (mode === 'play') {
    const ax = Math.abs(pad.axes[0]) > 0.4 ? Math.sign(pad.axes[0]) : down(14) ? -1 : down(15) ? 1 : 0;
    const ay = Math.abs(pad.axes[1]) > 0.4 ? Math.sign(pad.axes[1]) : down(12) ? -1 : down(13) ? 1 : 0;
    padMove -= dt;
    if ((ax || ay) && padMove <= 0) { cursorMove(ax, ay); padMove = 0.12; }
    if (pressed(0) && ui.cursor) tapBoard(ui.cursor);
    if (pressed(1)) undo();
    if (pressed(2)) finish();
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
function frame(now: number) {
  const real = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  pollPad(real);
  const running = (mode === 'play' || attract) && s.phase === 'play' && mode !== 'pause';
  if (running) {
    if (ui.selected >= 0) { idle += real; if (idle > IDLE_GO && flags.length) finish(); }
    acc += real * timeScale * (ui.slow ? B.slowmo : 1);
    while (acc >= DT) {
      acc -= DT;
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
  if (endTimer > 0) { endTimer -= real; if (endTimer <= 0) { hud.hidden = true; dock.hidden = true; resultScreen(); } }
  if (!attract) refreshHud();
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  view.draw(s, ui, mode === 'pause' ? 0 : real * (ui.slow ? 0.5 : 1));
  requestAnimationFrame(frame);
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
$('loading').remove();
titleScreen();
requestAnimationFrame(frame);
