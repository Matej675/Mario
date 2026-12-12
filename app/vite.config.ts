import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The game is served by GitHub Pages straight from the repository root ("Deploy from a branch",
// folder "/ (root)"), so the build writes into the repo root.
//  - emptyOutDir is false: Vite must never wipe the repo root.
//  - stale hashed files are removed beforehand by scripts/clean-assets.mjs, which only ever
//    touches <repo>/assets/.
export default defineConfig({
  base: './',
  publicDir: 'public',
  build: {
    outDir: resolve(__dirname, '..'),
    emptyOutDir: false,
    assetsDir: 'assets',
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        controller: resolve(__dirname, 'controller.html'),
      },
    },
  },
  server: { host: true },
});
