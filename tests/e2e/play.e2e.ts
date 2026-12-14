// Plays New York 1 the way a person would: real taps on the cab and on the street.
// The bot only picks where to tap; every command goes through the page's own input handling.
import { expect, test, type Page } from '@playwright/test';

type Tap = { x: number; y: number };

/** A cab worth moving: at home, charged, nothing planned. Where to tap it, or null. */
async function readyCab(page: Page): Promise<(Tap & { id: number }) | null> {
  return page.evaluate(() => {
    const g = (window as any).__game, s = g.state, v = g.view;
    const cab = s.cabs.find((c: any) => !c.path.length && !c.limp && s.owned[c.cell] && c.battery > 85);
    return cab ? { id: cab.id, ...v.toScreen(cab.x, cab.y) } : null;
  });
}

/** With the cab picked (and the game in slow motion), where to drop the flags, or null if nothing looks safe. */
async function flagsFor(page: Page, id: number): Promise<Tap[] | null> {
  return page.evaluate((id) => {
    const g = (window as any).__game, v = g.view;
    const pts = g.plan(id);
    return pts ? pts.map((p: any) => v.toScreen(p.x, p.y)) : null;
  }, id);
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
  // a player reads the card before tapping Drive; a tap within 350 ms on the same spot is a double tap and is ignored
  await page.waitForTimeout(400);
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

  // 3x, not faster: the player looks every 250 ms of real time, so a faster game makes it slower to send cabs than a person
  await page.evaluate(() => { (window as any).__game.timeScale = 3; });
  let routes = 0;
  for (let i = 0; i < 400; i++) {
    const mode = await page.evaluate(() => (window as any).__game.state.phase);
    if (mode !== 'play') break;
    const cab = await readyCab(page);
    if (cab) {
      // a cab left selected would take my first tap as "put it down"; Space clears it like a player would
      if (await page.evaluate(() => (window as any).__game.ui.selected >= 0)) await page.keyboard.press(' ');
      // like a player: pick the cab first, which slows the game, then plan from what the board shows now
      await page.touchscreen.tap(cab.x, cab.y);
      const flags = await flagsFor(page, cab.id);
      if (flags) {
        // the plan's last flag is in my gold, which sends the cab: there is no Go button
        for (const p of flags) await page.touchscreen.tap(p.x, p.y);
        routes++;
      } else await page.keyboard.press(' ');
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
