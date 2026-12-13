// Plays a whole Oslo match by dragging routes with the mouse, round after round, until the city is won or lost.
// Saves screenshots, and records console errors, fps and load size.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

type Pt = { x: number; y: number };
interface Rw {
  fps: number;
  city: null | {
    busy: boolean;
    state: { round: number; phase: string; served: number; stolen: number; walked: number; zones: { owner: string | null }[] };
    routes: Map<number, number[]>;
    suggest(): Record<number, number[]>;
    cellScreen(c: number): Pt;
  };
}
const rw = (page: Page) => page.evaluate(() => {
  const c = (window as unknown as { __rw: Rw }).__rw.city!;
  return { fps: (window as unknown as { __rw: Rw }).__rw.fps, ...c.state, zones: c.state.zones.map((z) => z.owner) };
});

async function tap(page: Page, selector: string) {
  const el = page.locator(selector).first();
  if (test.info().project.use.hasTouch) await el.tap();
  else await el.click();
}

test('play Oslo to the end by drawing routes', async ({ page }, info) => {
  const out = `test-results/e2e/${info.project.name}`;
  mkdirSync(out, { recursive: true });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  const t0 = Date.now();
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __rwReady?: number }).__rwReady, null, { timeout: 60000 });
  const readyMs = Date.now() - t0;
  const loadBytes = await page.evaluate(() => {
    const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[];
    return entries.reduce((n, e) => n + (e.encodedBodySize || e.transferSize || 0), 0);
  });
  await page.locator('.screen.title:not(.is-hidden)').waitFor();
  await page.locator('#loading.is-hidden').waitFor({ state: 'attached' });
  await page.waitForTimeout(2000);
  await expect(page.locator('.panel:visible')).toHaveCount(0);
  await page.screenshot({ path: `${out}/00-title.png` });

  await tap(page, '#credits');
  await expect(page.getByRole('heading', { name: 'Credits' })).toBeVisible();
  await tap(page, '#credits-back');
  await expect(page.locator('#play')).toBeVisible();

  await tap(page, '#play');
  await page.waitForFunction(() => (window as unknown as { __rw: Rw }).__rw.city?.state.round === 1, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/01-oslo-round1.png` });
  await page.keyboard.press('f'); // fast playback

  const fps: number[] = [];
  let mismatches = 0, shot = 2;
  const misses: string[] = [];
  for (let round = 0; round < 30; round++) {
    const s = await rw(page);
    fps.push(s.fps);
    if (s.phase !== 'plan') break;
    // draw each suggested route with a mouse drag, like a player
    const plans = await page.evaluate(() => {
      const c = (window as unknown as { __rw: Rw }).__rw.city!;
      return Object.entries(c.suggest()).map(([id, cells]) => ({ id: Number(id), cells, pts: cells.map((x) => c.cellScreen(x)) }));
    });
    for (const p of plans) {
      if (p.cells.length < 2) continue;
      await tap(page, `.carchip[data-car="${p.id}"]`);
      await page.mouse.move(p.pts[0].x, p.pts[0].y);
      await page.mouse.down();
      for (const q of p.pts.slice(1)) await page.mouse.move(q.x, q.y, { steps: 3 });
      await page.mouse.up();
    }
    const drawn = await page.evaluate(() => [...(window as unknown as { __rw: Rw }).__rw.city!.routes.entries()]);
    for (const p of plans) {
      const got = drawn.find(([id]) => id === p.id)?.[1];
      if (p.cells.length > 1 && JSON.stringify(got) !== JSON.stringify(p.cells)) { mismatches++; misses.push(`round ${s.round} car ${p.id}: want ${p.cells} got ${got}`); }
    }
    if (round === 2 || round === 7) await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-round${s.round}-plan.png` });
    await tap(page, '#drive');
    await page.waitForTimeout(400);
    if (round === 2) await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-round${s.round}-driving.png` });
    await page.waitForFunction(() => !(window as unknown as { __rw: Rw }).__rw.city!.busy, null, { timeout: 30000 });
  }
  const end = await rw(page);
  await expect(page.locator('#retry')).toBeVisible();
  await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-result.png` });

  // the phone turns sideways and back without breaking anything
  if (info.project.use.hasTouch) {
    await tap(page, '#retry');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-landscape.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    await expect(page.locator('#drive')).toBeVisible();
  }

  const sorted = [...fps].filter((x) => x > 0).sort((a, b) => a - b);
  const summary = {
    project: info.project.name, readyMs, loadBytes,
    fpsAvg: sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length),
    fpsP5: sorted[Math.floor(sorted.length * 0.05)] ?? 0,
    phase: end.phase, round: end.round, served: end.served, stolen: end.stolen, walked: end.walked, zones: end.zones, mismatches, misses,
    consoleErrors: errors,
  };
  writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  expect(errors, 'console errors').toEqual([]);
  expect(loadBytes, 'first load under 15 MB').toBeLessThan(15 * 1024 * 1024);
  expect(mismatches, 'drawn routes match what was dragged').toBe(0);
  expect(['won', 'lost']).toContain(end.phase);
  expect(end.served, 'riders served').toBeGreaterThanOrEqual(5);
  expect(summary.fpsAvg, 'average fps').toBeGreaterThanOrEqual(30);
});
