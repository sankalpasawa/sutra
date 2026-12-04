/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

/** End-to-end gate: runs the app's OWN api modules, hooks and screens against a REAL
 *  running Sutra Pro backend (set E2E_BASE, e.g. http://127.0.0.1:8781 for the beta or
 *  :8782 for the installed release). LIVE is forced on, and src/e2e/setup.ts points the
 *  global fetch at E2E_BASE. With no E2E_BASE the suites skip, so this never runs in the
 *  normal unit run (`npm test`). Run it with `npm run test:e2e` (needs the server open). */
export default defineConfig({
  plugins: [react()],
  define: {
    // force LIVE so the real wiring (not the !LIVE mock) is exercised
    'import.meta.env.VITE_SUTRA_LIVE': '"1"',
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/e2e/setup.ts'],
    include: ['src/e2e/**/*.e2e.{ts,tsx}'],
    css: true,
    testTimeout: 20000,
    hookTimeout: 20000,
  },
})
