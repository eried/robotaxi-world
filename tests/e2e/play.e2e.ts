// Plays New York 1 the way a person would: real taps on the cab and on the street.
// The bot only picks where to tap; every command goes through the page's own input handling.
import { expect, test, type Page } from '@playwright/test';

type Tap = { x: number; y: number };

async function nextPlan(page: Page): Promise<Tap[] | null> {
  return page.evaluate(() => {
    const g = (window as any).__game, s = g.state, v = g.view;
    const cab = s.cabs.find((c: any) => !c.path.length && !c.limp && s.owned[c.cell] && c.battery > 85);
    if (!cab) return null;
    const pts = g.plan(cab.id);
    if (!pts) return null;
    return [v.toScreen(cab.x, cab.y), ...pts.map((p: any) => v.toScreen(p.x, p.y))];
  });
}

test('serve riders and clear New York 1 with taps', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/');
  await expect(page.getByText('Not affiliated with Tesla')).toBeVisible();
  await page.locator('#play').tap();
  await page.locator('[data-level="0"]').tap();
  await expect(page.locator('.card h1')).toHaveText('New York 1');
  await page.locator('#drive').tap();
  await expect(page.locator('#hud')).toBeVisible();

  // frame rate over two seconds of normal play
  const fps = await page.evaluate(() => new Promise<number>((done) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else done(n / ((performance.now() - t0) / 1000)); };
    requestAnimationFrame(tick);
  }));
  console.log(`fps ${fps.toFixed(1)}`);
  expect(fps).toBeGreaterThan(30);

  await page.evaluate(() => { (window as any).__game.timeScale = 4; });
  let routes = 0;
  for (let i = 0; i < 400; i++) {
    const mode = await page.evaluate(() => (window as any).__game.state.phase);
    if (mode !== 'play') break;
    const plan = await nextPlan(page);
    if (plan) {
      // a cab left selected with no flags would take my first tap as "done"; Space clears it like a player would
      if (await page.evaluate(() => (window as any).__game.ui.selected >= 0)) await page.keyboard.press(' ');
      for (const p of plan) await page.touchscreen.tap(p.x, p.y);
      await page.locator('#go').tap({ timeout: 2000 }).catch(() => {});
      routes++;
    }
    await page.waitForTimeout(250);
  }
  const end = await page.evaluate(() => { const s = (window as any).__game.state; return { phase: s.phase, served: s.served, stolen: s.stolen }; });
  console.log(`routes ${routes}`, end);
  expect(routes).toBeGreaterThan(2);
  expect(end.phase).toBe('won');
  await expect(page.locator('.card small')).toHaveText('Cleared', { timeout: 5000 });
  await expect(page.locator('.stars .on').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('first load stays small', async ({ page }) => {
  let bytes = 0;
  page.on('response', async (r) => { const b = await r.body().catch(() => null); if (b) bytes += b.length; });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  console.log(`first load ${(bytes / 1024).toFixed(0)} KB`);
  expect(bytes).toBeLessThan(15 * 1024 * 1024);
});
