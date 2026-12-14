import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.e2e.ts',
  timeout: 480_000, // a whole level at 3x, played tap by tap, with slow motion while it plans
  // the play test races in real time; on CI two parallel browsers fight for the CPU and slow the taps, so run one at a time there
  workers: process.env.CI ? 1 : undefined,
  use: { baseURL: 'http://localhost:5288/', hasTouch: true },
  webServer: { command: 'npx vite build && npx vite preview --port 5288 --strictPort --bypass-lock', url: 'http://localhost:5288/', reuseExistingServer: false, timeout: 60_000 },
  projects: [
    { name: 'car', use: { viewport: { width: 1920, height: 1200 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true } },
  ],
});
