/**
 * Locate a Chrome binary Playwright can drive.
 *
 * The extension has to be tested in a real browser, and the pinned Playwright build
 * often wants a Chromium revision that isn't downloaded yet. Rather than force a
 * `playwright install` on every checkout, reuse whatever revision is already cached —
 * any recent Chromium runs this extension fine.
 *
 * Override with SP_CHROME=/path/to/binary.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'

function cachedRevisions() {
  const base =
    process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
      : process.platform === 'win32'
        ? path.join(os.homedir(), 'AppData/Local/ms-playwright')
        : path.join(os.homedir(), '.cache/ms-playwright')

  if (!fs.existsSync(base)) return []
  return fs
    .readdirSync(base)
    // headless_shell can't load extensions — full Chromium only.
    .filter((d) => /^chromium-\d+$/.test(d))
    .map((d) => ({ dir: path.join(base, d), rev: Number(d.split('-')[1]) }))
    .sort((a, b) => b.rev - a.rev)
}

function findBinary(dir) {
  const candidates = [
    'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
    'chrome-linux/chrome',
    'chrome-win/chrome.exe',
  ]
  for (const c of candidates) {
    const p = path.join(dir, c)
    if (fs.existsSync(p)) return p
  }
  return null
}

export function resolveChrome() {
  if (process.env.SP_CHROME) return process.env.SP_CHROME

  try {
    const p = chromium.executablePath()
    if (fs.existsSync(p)) return p
  } catch {
    // Not installed for this Playwright version — fall through to the cache scan.
  }

  for (const { dir } of cachedRevisions()) {
    const bin = findBinary(dir)
    if (bin) return bin
  }

  const local = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if (fs.existsSync(local)) return local

  throw new Error(
    'No Chrome binary found. Run `npx playwright install chromium`, or set SP_CHROME=/path/to/chrome.',
  )
}
