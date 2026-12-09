import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Ship /assets as-is next to index.html so models can be swapped without a rebuild.
function copyAssets(): Plugin {
  return {
    name: 'copy-assets',
    apply: 'build',
    closeBundle() {
      cpSync(resolve(__dirname, 'assets'), resolve(__dirname, 'dist/assets'), { recursive: true });
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist', assetsDir: 'js', target: 'es2020', chunkSizeWarningLimit: 900,
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), models: resolve(__dirname, 'tools/models.html') } },
  },
  plugins: [copyAssets()],
});
