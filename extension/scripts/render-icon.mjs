/**
 * Rasterises design/icon.svg into the two sets of PNGs the extension and the store need.
 *
 *   npm run icons
 *
 * Uses the Chrome that Playwright already depends on rather than adding an image
 * toolchain. Lives here rather than next to the SVG because node resolves `playwright`
 * from the script's own directory.
 *
 * Two outputs:
 *
 * - `public/icons/{16,32,48,128}.png` — the toolbar and manifest icons. Each size is laid
 *   out at its true CSS pixel size, so what lands in the PNG is what Chrome will draw.
 * - `../store/promo-440x280.png` — the Chrome Web Store's small promo tile. Optional in the
 *   sense that the store accepts a listing without one, but without it the listing is not
 *   eligible for any store surfacing, so it's cheap insurance. The mark sits left of the
 *   wordmark on the brand emerald, which is what the tile has room for at this size.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = join(HERE, '..', '..', 'design', 'icon.svg')
const ICON_DEST = join(HERE, '..', 'public', 'icons')
const STORE_DEST = join(HERE, '..', '..', 'store')
const SIZES = [16, 32, 48, 128]

const svg = await readFile(SRC, 'utf8')
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()

for (const size of SIZES) {
  await page.setContent(
    '<style>html,body{margin:0;background:transparent}svg{display:block}</style>' +
      svg.replace('width="128" height="128"', `width="${size}" height="${size}"`),
  )
  const buf = await page.locator('svg').screenshot({ omitBackground: true })
  await writeFile(join(ICON_DEST, `${size}.png`), buf)
  console.log(`icons/${size}.png`)
}

// ── Store promo tile ─────────────────────────────────────
// The tile is a fixed 440×280 canvas, so it's composed here rather than in the SVG: the
// mark is used at 128 (its designed size) and the type is set in the same Manrope the
// extension ships, falling back to the system sans if the font isn't installed locally.
await mkdir(STORE_DEST, { recursive: true })
await page.setViewportSize({ width: 440, height: 280 })
await page.setContent(`<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;800&display=swap">
<style>
  html, body { margin: 0; }
  body {
    width: 440px; height: 280px; overflow: hidden;
    background: #0e7c66;
    display: flex; align-items: center; gap: 24px;
    padding: 0 32px;
    font-family: 'Manrope', ui-sans-serif, -apple-system, sans-serif;
    color: #fff;
  }
  .mark { flex: none; }
  .mark svg { display: block; }
  .name { font-size: 40px; font-weight: 800; letter-spacing: -0.035em; line-height: 1; }
  .tag {
    font-size: 15px; font-weight: 500; line-height: 1.4;
    color: #b6e6d8; margin-top: 12px; max-width: 222px;
    /* Without this it breaks as "…your saved / posts", leaving one orphan word. */
    text-wrap: balance;
  }
</style></head>
<body>
  <div class="mark">${svg.replace(/<rect[^>]*fill="#0e7c66"\/>/, '')}</div>
  <div>
    <div class="name">SavedPlus</div>
    <div class="tag">Search and tag your saved posts</div>
  </div>
</body></html>`)
// The webfont has to have arrived before the shot, or the type renders in the fallback.
await page.evaluate(() => document.fonts.ready)
await writeFile(join(STORE_DEST, 'promo-440x280.png'), await page.screenshot())
console.log('../store/promo-440x280.png')

await browser.close()
