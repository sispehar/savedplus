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
    //
    // Off for a store build (`npm run package`, which sets SP_RELEASE=1). The maps are
    // 1.3 MB of the 1.8 MB dist, CRXJS lists every one of them in
    // web_accessible_resources — i.e. they'd be *served* to linkedin.com, not merely
    // shipped — and they carry the full unminified source of the extension.
    sourcemap: process.env.SP_RELEASE ? false : 'hidden',
    // Vite's preload helper emits <link rel=modulepreload> hrefs resolved against the
    // page's base URL. In a content script that's https://www.linkedin.com/assets/… —
    // three 404s and a "strict MIME type checking" console error on every load, for
    // chunks that then load correctly from chrome-extension://. Nothing to preload here:
    // the chunks come from the extension, not the network.
    modulePreload: false,
  },
  server: { port: 5173, strictPort: true, hmr: { port: 5174 } },
})
