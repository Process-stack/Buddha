import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// `npm run offline` puts everything in one JS file so scripts/inline.mjs can fold the site into a single HTML page.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, outDir: mode === 'offline' ? 'dist-offline' : 'dist', assetsInlineLimit: 0, ...(mode === 'offline' ? { rollupOptions: { output: { inlineDynamicImports: true } } } : {}) },
}));
