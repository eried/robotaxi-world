// Entry: shows the loading screen, picks a quality tier, then lazy-loads the 3D game.
import './style.css';
import { detectTier, qualityFor } from './core/quality';

const bar = document.getElementById('loading-bar') as unknown as SVGCircleElement;
const hint = document.getElementById('loading-hint')!;
const loading = document.getElementById('loading')!;
const CIRC = 2 * Math.PI * 52;

function progress(p: number, label: string) {
  bar.style.strokeDashoffset = String(CIRC * (1 - p));
  hint.textContent = label;
}

async function boot() {
  progress(0.05, 'Charging the fleet…');
  const quality = qualityFor(detectTier());
  document.documentElement.dataset.tier = quality.tier;
  const { App } = await import('./app');
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const app = new App(canvas, document.getElementById('ui')!, quality);
  await app.init(progress);
  progress(1, 'Ready');
  (window as unknown as { __rwReady: number }).__rwReady = performance.now();
  requestAnimationFrame(() => loading.classList.add('is-hidden'));
}

boot().catch((e) => {
  console.error(e);
  hint.textContent = 'Could not start: this browser needs WebGL 2. Try a recent Chrome, Edge, Safari or Firefox.';
});
