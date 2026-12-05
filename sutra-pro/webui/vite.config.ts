/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// The Python server picks the first free port from 8780 (desktop/src/server.js).
// Override in dev with SUTRA_API_TARGET when it landed elsewhere.
const apiTarget = process.env.SUTRA_API_TARGET ?? 'http://127.0.0.1:8780'

export default defineConfig({
  plugins: [react()],
  // Relative base so the built bundle works wherever FastAPI mounts it (e.g. /ui/webui/).
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: true,
    // Keep the built index.html free of inline scripts so it passes the server's
    // strict CSP (script-src 'self' <hashes> only — see sutra_app/ui/boot.py, D82).
    modulePreload: { polyfill: false },
  },
  server: {
    port: 5273,
    // In dev, proxy the backend so the app can talk to real /api/* + the SSE stream.
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true, ws: true },
      '/ui': { target: apiTarget, changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: true,
  },
})
