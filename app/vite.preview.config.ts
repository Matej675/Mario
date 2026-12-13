import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Builds the stand-alone car viewer into <repo>/preview/ for review on the live site before a change
// goes into the game. It reuses the site's env/ and libs/ files and ships its own copy of the car.
export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: resolve(__dirname, '../preview'),
    emptyOutDir: false,
    assetsDir: 'assets',
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { index: resolve(__dirname, 'carview.html') } },
  },
});
