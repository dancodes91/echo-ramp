import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

import { widgetCsp } from './src/lib/csp.ts';

const csp = widgetCsp({
  frameAncestors: process.env.VITE_WIDGET_FRAME_ANCESTORS,
  apiOrigins: process.env.VITE_WIDGET_API_CONNECT_SRC,
});

export default defineConfig({
  plugins: [react(), nodePolyfills()],
  resolve: {
    alias: {
      '@solana-program/system': fileURLToPath(
        new URL('./src/shims/solana-program-system.ts', import.meta.url),
      ),
    },
  },
  base: './',
  build: {
    outDir: resolve(__dirname, '../dist/widget'),
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    headers: {
      'Content-Security-Policy': csp,
    },
  },
  preview: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    headers: {
      'Content-Security-Policy': csp,
    },
  },
});
