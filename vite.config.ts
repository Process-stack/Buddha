import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run offline` puts everything in one JS file so scripts/inline.mjs can fold the site into a single HTML page.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, outDir: mode === 'offline' ? 'dist-offline' : 'dist', assetsInlineLimit: 0, ...(mode === 'offline' ? { rollupOptions: { output: { inlineDynamicImports: true } } } : {}) },
}));
