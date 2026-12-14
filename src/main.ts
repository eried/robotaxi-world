import B from './balance.json';
import { CUT_LINES, TOWED_LINES, pick } from './lines';
import { INK, View } from './render';
import { command, DT, newGame, starsFor, step, type Level, type State } from './sim/sim';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const ctx = canvas.getContext('2d')!;
const view = new View(ctx);
const level = B.levels[0] as Level;

let s: State = newGame(level);
let selected = -1;
let running = false;
let acc = 0;
let last = performance.now();

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view.layout(innerWidth, innerHeight, $('hud').offsetHeight, $('status').offsetHeight + 24, s.w, s.h);
}
addEventListener('resize', resize);

function sheet(html: string, onGo: () => void) {
  $('card').innerHTML = html;
  $('sheet').hidden = false;
  const btn = $('card').querySelector('button')!;
  btn.focus();
  btn.addEventListener('click', () => { $('sheet').hidden = true; onGo(); }, { once: true });
}

function start() {
  s = newGame(level);
  selected = -1;
  acc = 0;
  view.reset();
  $('name').textContent = level.name;
  running = false;
  sheet(
    `<small>Cybercab Turf</small><h1>${level.name}</h1><p>${level.gag}</p><p class="rule">${level.rule}</p>
     <p>Tap a Cybercab, then tap where it goes. Leave my gold land, loop back, and everything inside is mine. Riders inside get a ride. Serve ${level.target}.</p>
     <button type="button">Start</button><p class="fine">Fan-made concept. Not affiliated with Tesla.</p>`,
    () => { running = true; last = performance.now(); },
  );
}

function finish() {
  running = false;
  const won = s.phase === 'won';
  const ev = s.events.find((e) => e.type === 'lost');
  const why = ev && ev.type === 'lost' && ev.why === 'time' ? 'Out of time. The meter kept running.' : 'Every cab got towed. The yellow cabs are honking in celebration.';
  const stars = won ? starsFor(s) : 0;
  sheet(
    `<small>${level.name}</small><h1>${won ? 'Block party.' : 'Towed.'}</h1>
     ${won ? `<div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>` : ''}
     <p>${won ? `Served ${s.served} riders in ${clock(s.tick * DT)}.` : why}</p>
     <button type="button">${won ? 'Play again' : 'Try again'}</button>`,
    start,
  );
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function hud() {
  $('riders').textContent = `${s.served}/${level.target} riders`;
  $('cabs').textContent = `${s.cabs.length} ${s.cabs.length === 1 ? 'cab' : 'cabs'}`;
  $('time').textContent = clock(Math.max(0, level.timeLimit - s.tick * DT));
  const st = $('status');
  st.textContent = selected >= 0 ? 'Tap where it should go.' : 'Tap a Cybercab.';
  st.classList.toggle('is-slow', selected >= 0);
}

function events() {
  for (const e of s.events) {
    if (e.type === 'capture') {
      view.pop(e.cab);
      view.float(e.x, e.y - 0.5, e.riders ? `+${e.riders} ${e.riders === 1 ? 'rider' : 'riders'}` : `+${e.cells} land`, e.riders ? '#1b7f75' : INK);
    } else if (e.type === 'cut') {
      view.bubble(e.x, e.y, pick(CUT_LINES));
      if (selected === e.cab) selected = -1;
    } else if (e.type === 'towed') {
      view.bubble(e.x, e.y, pick(TOWED_LINES));
      if (selected === e.cab) selected = -1;
    } else if (e.type === 'pop') {
      view.pop(e.cab);
      view.float(e.x, e.y - 1.2, 'New cab', '#1b7f75');
    }
  }
}

// one tap picks a cab, the next tap sends it
function tap(px: number, py: number) {
  if (!running || s.phase !== 'play') return;
  const p = view.toBoard(px, py);
  const reach = Math.max(1.4, 30 / view.cs);
  let best = -1, bd = reach;
  for (const c of s.cabs) {
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bd) { bd = d; best = c.id; }
  }
  if (best >= 0 && (selected < 0 || best !== selected)) { selected = best; return; }
  if (best >= 0 && best === selected && bd < 0.8) { selected = -1; return; }
  if (selected >= 0) { command(s, selected, p.x, p.y); selected = -1; }
}
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(e.clientX, e.clientY); });

addEventListener('keydown', (e) => {
  if (!running) return;
  const n = Number(e.key);
  if (n >= 1 && n <= 9 && s.cabs[n - 1]) selected = s.cabs[n - 1].id;
  else if (e.key === 'Escape') selected = -1;
  else if (e.key === 'Tab') {
    e.preventDefault();
    const k = s.cabs.findIndex((c) => c.id === selected);
    selected = s.cabs[(k + 1) % s.cabs.length]?.id ?? -1;
  }
});

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (running && s.phase === 'play') {
    acc += dt * (selected >= 0 ? B.slowmo : 1);
    while (acc >= DT && s.phase === 'play') {
      acc -= DT;
      step(s);
      events();
    }
    if (s.phase !== 'play') finish();
  }
  ctx.fillStyle = '#3b4057';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  view.draw(s, selected, selected >= 0 && running, running ? dt * (selected >= 0 ? B.slowmo : 1) : dt);
  hud();
  requestAnimationFrame(frame);
}

(window as unknown as { __game: unknown }).__game = { get s() { return s; }, view, tap, get selected() { return selected; } };
resize();
start();
requestAnimationFrame(frame);
