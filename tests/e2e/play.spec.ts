// Plays 3 minutes by script, saves a screenshot every 20 s, and records console errors, fps and load size.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const PLAY_SECONDS = Number(process.env.PLAY_SECONDS ?? 180);

async function tap(page: Page, selector: string) {
  const el = page.locator(selector).first();
  if (test.info().project.use.hasTouch) await el.tap();
  else await el.click();
}

test('play three minutes', async ({ page }, info) => {
  const out = `test-results/e2e/${info.project.name}`;
  mkdirSync(out, { recursive: true });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  let bytes = 0;
  let bytesAtReady = -1;
  page.on('response', async (r) => {
    try { bytes += (await r.body()).length; } catch { /* redirects etc. */ }
  });

  const t0 = Date.now();
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __rwReady?: number }).__rwReady, null, { timeout: 60000 });
  const readyMs = Date.now() - t0;
  // bytes fetched before the game was ready, from resource timing (response bodies may still be in flight)
  bytesAtReady = await page.evaluate(() => {
    const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[];
    return entries.reduce((n, e) => n + (e.encodedBodySize || e.transferSize || 0), 0);
  });
  // wait for the loader to fade and the title animation to settle before capturing the title
  await page.locator('.screen.title:not(.is-hidden)').waitFor();
  await page.locator('#loading.is-hidden').waitFor({ state: 'attached' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/00-title.png` });

  await tap(page, '#play');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/01-picker.png` });
  await tap(page, '#start-here');
  await page.waitForTimeout(1000);

  const fps: number[] = [];
  let shot = 2;
  const start = Date.now();
  let nextShot = 20;
  let bought = 0;
  // A simple human-like player: save for the next city and launch it from its panel,
  // otherwise buy the cheapest fleet button. Visit each other tab once.
  const visits: [number, string][] = [[95, 'stats'], [125, 'skills'], [150, 'codex']];
  while ((Date.now() - start) / 1000 < PLAY_SECONDS) {
    const elapsed = (Date.now() - start) / 1000;
    fps.push(await page.evaluate(() => (window as unknown as { __rw: { fps: number } }).__rw.fps));
    const visit = visits.find(([t]) => elapsed >= t && elapsed < t + 12);
    if (visit) {
      if (!(await page.locator(`[data-tab="${visit[1]}"].is-active`).count())) await tap(page, `[data-tab="${visit[1]}"]`);
    } else {
      const plan = await page.evaluate(() => {
        const rw = (window as unknown as { __rw: { app: { state: { miles: number; cities: Record<string, unknown> }; select(i: number): void }; purchaseCost(p: unknown): number; cityIndex(id: string): number } }).__rw;
        const ids = ['lax', 'las', 'den', 'mex', 'nyc', 'yyz', 'chi', 'mia', 'lon', 'par', 'ams', 'ber', 'tyo', 'sel', 'syd'];
        const next = ids.find((id) => !(id in rw.app.state.cities))!;
        const cost = rw.purchaseCost({ kind: 'city', city: next });
        if (rw.app.state.miles >= cost) { rw.app.select(rw.cityIndex(next)); return 'launch'; }
        // keep a reserve so the city is reached: only spend what exceeds 0 when the city is far away
        return rw.app.state.miles < cost * 0.5 ? 'fleet' : 'save';
      });
      if (plan === 'launch') {
        await page.waitForTimeout(400);
        const launch = page.locator('.panel .buy:not([disabled])', { hasText: 'Launch' }).first();
        if (await launch.count()) { await (info.project.use.hasTouch ? launch.tap() : launch.click()); bought++; }
      } else if (plan === 'fleet') {
        if (!(await page.locator('[data-tab="city"].is-active').count())) await tap(page, '[data-tab="city"]');
        const btn = page.locator('.panel .buy:not([disabled])').first();
        if (await btn.count()) { await (info.project.use.hasTouch ? btn.tap() : btn.click()).catch(() => {}); bought++; }
      }
    }
    if (elapsed >= nextShot) {
      await page.screenshot({ path: `${out}/${String(shot++).padStart(2, '0')}-t${Math.round(elapsed)}s.png` });
      nextShot += 20;
    }
    await page.waitForTimeout(700);
  }
  const final = await page.evaluate(() => {
    const s = (window as unknown as { __rw: { state: { cities: object; miles: number; totalMiles: number } } }).__rw.state;
    return { cities: Object.keys(s.cities).length, totalMiles: s.totalMiles };
  });
  const sorted = [...fps].filter((x) => x > 0).sort((a, b) => a - b);
  const summary = {
    project: info.project.name,
    readyMs,
    loadBytes: bytesAtReady,
    totalBytes: bytes,
    fpsAvg: sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length),
    fpsP5: sorted[Math.floor(sorted.length * 0.05)] ?? 0,
    fpsMin: sorted[0] ?? 0,
    purchases: bought,
    ...final,
    consoleErrors: errors,
  };
  writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  expect(errors, 'console errors').toEqual([]);
  expect(bytesAtReady, 'first load under 15 MB').toBeLessThan(15 * 1024 * 1024);
  expect(final.cities, 'reached more than one city').toBeGreaterThan(1);
});
