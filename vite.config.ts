import { defineConfig } from 'vite';

// relative base so the build runs from an itch.io zip
export default defineConfig({ base: './', server: { port: 5287 } });
