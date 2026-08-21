/**
 * Rasterises design/icon.svg into public/icons/{16,32,48,128}.png.
 *
 *   npm run icons
 *
 * Uses the Chrome that Playwright already depends on rather than adding an image
 * toolchain for four files. Each size is laid out at its true CSS pixel size, so what
 * lands in the PNG is what Chrome will draw in the toolbar. Lives here rather than next
 * to the SVG because node resolves `playwright` from the script's own directory.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = join(HERE, '..', '..', 'design', 'icon.svg')
const DEST = join(HERE, '..', 'public', 'icons')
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
  await writeFile(join(DEST, `${size}.png`), buf)
  console.log(`icons/${size}.png`)
}

await browser.close()
