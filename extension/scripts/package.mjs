/**
 * Build a Chrome Web Store upload.
 *
 *   npm run package     →  release/savedplus-<version>.zip
 *
 * Not just `zip -r dist`. Three things have to be true of the artifact that goes to the
 * store and are not true of an ordinary `npm run build`:
 *
 * 1. **No source maps.** They are 1.3 MB of the 1.8 MB dist, they carry the whole
 *    unminified source, and CRXJS lists every emitted `.map` in
 *    `web_accessible_resources` — so shipping them doesn't just bloat the upload, it
 *    serves the source to any page on linkedin.com. `SP_RELEASE=1` turns them off at
 *    the Vite level so they are never emitted and never listed.
 * 2. **The manifest version matches package.json.** The store rejects a re-upload of a
 *    version it already has, so this is the number to bump before every submission.
 * 3. **Nothing stray.** The zip is built from an explicit walk of dist/, so a leftover
 *    file from an earlier build can't ride along.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const DIST = join(ROOT, 'dist')
const OUT_DIR = join(ROOT, 'release')

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const zipPath = join(OUT_DIR, `savedplus-${pkg.version}.zip`)

// ── Build, with sourcemaps off ────────────────────────────
rmSync(DIST, { recursive: true, force: true })
execFileSync('npm', ['run', 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, SP_RELEASE: '1' },
})

// ── Verify what we're about to ship ───────────────────────
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

const files = walk(DIST).map((f) => relative(DIST, f))

const maps = files.filter((f) => f.endsWith('.map'))
if (maps.length > 0) {
  throw new Error(`source maps in the build: ${maps.join(', ')} — SP_RELEASE did not take`)
}

const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'))
if (manifest.version !== pkg.version) {
  throw new Error(`manifest version ${manifest.version} != package.json ${pkg.version}`)
}
for (const size of ['16', '32', '48', '128']) {
  if (!files.includes(join('icons', `${size}.png`))) {
    throw new Error(`missing icons/${size}.png — run \`npm run icons\``)
  }
}
const warned = JSON.stringify(manifest.web_accessible_resources ?? [])
if (warned.includes('.map')) {
  throw new Error('web_accessible_resources still lists source maps')
}

// ── Zip ──────────────────────────────────────────────────
mkdirSync(OUT_DIR, { recursive: true })
rmSync(zipPath, { force: true })
// -X drops the extra file attributes (mtimes, uids) that make two builds of identical
// content produce different bytes.
execFileSync('zip', ['-r', '-X', '-q', zipPath, ...files], { cwd: DIST, stdio: 'inherit' })

const kb = (statSync(zipPath).size / 1024).toFixed(0)
console.log(`\n${relative(ROOT, zipPath)}  —  ${files.length} files, ${kb} KB`)
console.log(`version ${pkg.version}\n`)
console.log('Upload at https://chrome.google.com/webstore/devconsole')
