import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config'

export default defineConfig({
  plugins: [react(), crx({ manifest, browser: 'chrome' })],
  build: {
    target: 'es2022',
    minify: true,
    // Rolldown (Vite 8) currently emits the source-map comment without a trailing
    // newline before CRXJS's IIFE-closing `})()`, which makes the entire closing
    // get commented out and the content script fails with "Unexpected end of input".
    // Hidden sourcemaps still produce .map files for debugging but omit the inline comment.
    sourcemap: 'hidden',
  },
  server: { port: 5173, strictPort: true, hmr: { port: 5174 } },
})
