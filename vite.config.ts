/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// relative base so the build runs from an itch.io zip.
// Run tests with `npm test`. On Windows, `npx vitest` from a lowercase drive (d:\ instead of D:\) loads vitest twice
// and every describe() fails with "reading 'config'"; npm normalises the path, CI runs on Linux.
export default defineConfig({ base: './', server: { port: 5287 }, test: { pool: 'forks', include: ['tests/*.test.ts'] } });
