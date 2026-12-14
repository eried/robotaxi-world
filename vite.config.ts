/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// relative base so the build runs from an itch.io zip.
// Tests run in forked processes: the default pool sometimes lost its runner state when both files started together.
// The on-disk module cache is off: twice in a row it served a stale module ("reading 'config'" at describe) and an
// uncached run passed at once. Likely, not proven; the suite takes seconds either way.
export default defineConfig({ base: './', server: { port: 5287 }, test: { pool: 'forks', fsModuleCache: false, include: ['tests/*.test.ts'] } });
