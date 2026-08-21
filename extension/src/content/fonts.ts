/**
 * Font registration.
 *
 * `@font-face` declared inside a shadow root is ignored — font faces are only resolved
 * from the document scope. Verified in Chrome: the identical rule applied to the same
 * element measured 504.09px (i.e. the fallback) when declared in the shadow root and
 * 434.38px when declared on the document, with `document.fonts.size` staying 0 in the
 * first case. Loading `fonts.css` into the shadow root, as this extension used to, meant
 * the UI silently rendered in the system sans-serif.
 *
 * So we register the faces on the host document instead, with URLs resolved through
 * chrome.runtime.getURL (a relative url() inside our CSS would resolve against
 * linkedin.com and 404).
 */

import manropeUrl from '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url'
import jetbrainsUrl from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url'

// Latin + punctuation. Matches the subset these woff2 files actually contain, so the
// browser skips the download entirely for text outside it.
const LATIN_RANGE =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, ' +
  'U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, ' +
  'U+FEFF, U+FFFD'

type FaceSpec = {
  family: string
  url: string
  weight: string
}

const FACES: FaceSpec[] = [
  { family: 'Manrope Variable', url: manropeUrl, weight: '200 800' },
  { family: 'JetBrains Mono Variable', url: jetbrainsUrl, weight: '100 800' },
]

let registered = false

/** Register SavedPlus's fonts on the host document. Idempotent and safe to call on remount. */
export function ensureFonts(): void {
  if (registered) return
  registered = true

  for (const face of FACES) {
    try {
      // Already present (e.g. a previous mount in this document) — skip.
      let exists = false
      document.fonts.forEach((f) => {
        if (f.family === face.family) exists = true
      })
      if (exists) continue

      const ff = new FontFace(face.family, `url(${chrome.runtime.getURL(face.url)}) format('woff2-variations')`, {
        style: 'normal',
        weight: face.weight,
        display: 'swap',
        unicodeRange: LATIN_RANGE,
      })
      document.fonts.add(ff)
      // Kick the load so text doesn't sit in the fallback until first paint of a glyph.
      void ff.load().catch(() => { /* a missing font is cosmetic, never fatal */ })
    } catch {
      // FontFace construction can throw on a malformed source; the CSS stack falls back
      // to system sans/mono, which is a degraded look rather than a broken UI.
    }
  }
}
