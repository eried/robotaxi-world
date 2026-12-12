// Plays the first Oslo wave the way a person would: build a charger, start the wave, tap riders.
// Saves screenshots, and records console errors, fps and load size.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

type Pt = { x: number; y: number };
interface Rw {
  fps: number;
  state: null | {
    phase: string; wave: number; trust: number; fares: number; cash: number;
    chargers: { pad: number }[];
    riders: { id: number; state: string; patience: number }[];
  };
  city: null | { padScreen(pad: number): Pt; riderScreen(id: number): Pt | null };
}
const rw = (page: Page) => page.evaluate(() => {
  const w = (window as unknown as { __rw: Rw }).__rw;
  return { fps: w.fps, state: w.state };
});

async function tap(page: Page, selector: string) {
  const el = page.locator(selector).first();
  if (test.info().project.use.hasTouch) await el.tap();
  else await el.click();
}

async function tapAt(page: Page, p: Pt) {
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

test('play the first Oslo wave', async ({ page }, info) => {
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

  // nothing but the title at boot: no empty side panel
  await expect(page.locator('.panel:visible')).toHaveCount(0);
  await page.screenshot({ path: `${out}/00-title.png` });

  // credits open on their own screen and come back
  await tap(page, '#credits');
  await expect(page.getByRole('heading', { name: 'Credits' })).toBeVisible();
  await tap(page, '#credits-back');
  await expect(page.locator('#play')).toBeVisible();

  await tap(page, '#play');
  await page.waitForFunction(() => (window as unknown as { __rw: Rw }).__rw.state?.phase === 'build', null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/01-oslo-build.png` });

  // build a second charger on the first free pad, through the pad sheet
  const pad = await page.evaluate(() => {
    const s = (window as unknown as { __rw: Rw }).__rw.state!;
    const used = new Set(s.chargers.map((c) => c.pad));
    // pad 2 sits near the station; fall back to any free pad
    return [2, 4, 7, 0, 1, 3, 5, 6, 8].find((i) => !used.has(i))!;
  });
  const padPt = await page.evaluate((i) => (window as unknown as { __rw: Rw }).__rw.city!.padScreen(i), pad);
  await tapAt(page, padPt);
  const build = page.locator('.sheet button', { hasText: 'Build' });
  await expect(build).toBeVisible();
  await page.screenshot({ path: `${out}/02-pad-sheet.png` });
  await tap(page, '.sheet button:has-text("Build")');
  await page.waitForFunction(() => (window as unknown as { __rw: Rw }).__rw.state!.chargers.length === 2, null, { timeout: 5000 });

  // start wave 1 and play it: tap the most impatient rider every so often
  await tap(page, '#start-wave');
  await page.waitForFunction(() => (window as unknown as { __rw: Rw }).__rw.state?.phase === 'wave', null, { timeout: 5000 });
  const fps: number[] = [];
  let taps = 0;
  let shot = 3;
  const start = Date.now();
  for (;;) {
    const { fps: f, state } = await rw(page);
    fps.push(f);
    if (!state || state.phase !== 'wave' || state.wave > 0) break;
    if ((Date.now() - start) / 1000 > 120) break;
    const target = await page.evaluate(() => {
      const w = (window as unknown as { __rw: Rw }).__rw;
      const r = w.state!.riders.filter((x) => x.state === 'waiting').sort((a, b) => a.patience - b.patience)[0];
      return r ? w.city!.riderScreen(r.id) : null;
    });
    if (target) { await tapAt(page, target); taps++; }
    if (taps === 4) await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-wave1.png` });
    await page.waitForTimeout(1500);
  }
  const after = (await rw(page)).state!;
  await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-after-wave1.png` });

  // the phone turns sideways and back without breaking anything
  if (info.project.use.hasTouch) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-landscape.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    await expect(page.locator('#start-wave')).toBeVisible();
  }

  const sorted = [...fps].filter((x) => x > 0).sort((a, b) => a - b);
  const summary = {
    project: info.project.name,
    readyMs,
    loadBytes,
    fpsAvg: sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length),
    fpsP5: sorted[Math.floor(sorted.length * 0.05)] ?? 0,
    taps,
    phase: after.phase,
    wave: after.wave,
    trust: after.trust,
    fares: after.fares,
    consoleErrors: errors,
  };
  writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  expect(errors, 'console errors').toEqual([]);
  expect(loadBytes, 'first load under 15 MB').toBeLessThan(15 * 1024 * 1024);
  expect(after.phase, 'survived wave 1').not.toBe('lost');
  expect(after.wave, 'wave 1 finished').toBeGreaterThanOrEqual(1);
  expect(after.fares, 'earned fares').toBeGreaterThan(0);
  expect(summary.fpsAvg, 'average fps').toBeGreaterThanOrEqual(30);
});
