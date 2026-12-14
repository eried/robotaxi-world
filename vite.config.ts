/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// relative base so the build runs from an itch.io zip.
// Tests run in forked processes: the default pool sometimes lost its runner state when both files started together.
export default defineConfig({ base: './', server: { port: 5287 }, test: { pool: 'forks', include: ['tests/*.test.ts'] } });
