/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// relative base so the build runs from an itch.io zip.
// Run tests with `npm test` (scripts/test.mjs). On Windows, vitest started from a lowercase drive (d:\ instead of D:\)
// loads twice and every describe() fails with "reading 'config'"; the script fixes the drive letter first.
export default defineConfig({ base: './', server: { port: 5287 }, test: { pool: 'forks', include: ['tests/*.test.ts'] } });
