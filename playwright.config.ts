import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 6 * 60 * 1000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4317/',
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=default', '--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: {
    command: 'npx vite preview --port 4317 --strictPort',
    url: 'http://localhost:4317/',
    reuseExistingServer: true,
    timeout: 60 * 1000,
  },
  projects: [
    { name: 'car-1920x1200', use: { viewport: { width: 1920, height: 1200 } } },
    { name: 'phone-390x844', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ],
});
