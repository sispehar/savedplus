/**
 * Unit test for the saved-items API parser, run against a fixture taken verbatim from a
 * real `searchDashClustersByAll` response.
 *
 *   npm run build && npm run test:parse
 *
 * The parser is bundled ESM, so this loads it out of dist/ the same way the extension
 * does, rather than re-implementing it.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const payload = JSON.parse(fs.readFileSync(path.join(HERE, 'api-fixture.json'), 'utf8'))

// atob exists in Node 16+, but the parser targets the browser; make sure it's there.
if (typeof globalThis.atob !== 'function') {
  globalThis.atob = (b64) => Buffer.from(b64, 'base64').toString('binary')
}

const { parseSavedItemsPage, savedAtFromToken } = await import(
  path.join(HERE, '..', 'dist-test', 'parseApi.js')
)

const results = []
const check = (name, pass, detail = '') => {
  results.push(pass)
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const page = parseSavedItemsPage(payload, Date.UTC(2026, 7, 3))

check('parses every entity result', page.posts.length === 3, `${page.posts.length} posts, ${page.skipped} skipped`)
check('ignores save-state and profile entities', page.skipped === 0)

const [bruno, splunk, ziga] = page.posts

check('reads the activity URN', bruno.urn === 'urn:li:activity:7476339527410765824', bruno.urn)
check('reads the author', bruno.author === 'Bruno Skvorc', bruno.author)
check('reads the headline', bruno.role === 'Staff Software Engineer | Lindy.ai')
check('reads the network degree', bruno.network === '2nd', String(bruno.network))
check(
  'body is the complete post, not a three-line clamp',
  bruno.bodyComplete === true && bruno.body.includes('https://lnkd.in/d8trTjhg'),
  `${bruno.body.length} chars`,
)
check('decodes postedAt from the URN', typeof bruno.postedAt === 'number' && bruno.postedAt > Date.UTC(2026, 0, 1))
check('reads the relative time', bruno.relativeTimeAtScrape === '1mo', bruno.relativeTimeAtScrape)
check('reads the permalink', bruno.permalink.startsWith('https://www.linkedin.com/feed/update/urn:li:activity:7476339527410765824'))
check(
  'resolves an absolute avatar URL',
  bruno.avatar.src?.startsWith('https://media.licdn.com/'),
  bruno.avatar.src?.slice(0, 60),
)
check('reads the link preview', bruno.linkPreview?.title === 'Migrating from Claude to DeepSeek | Lindy' && bruno.linkPreview?.site === 'lindy.ai')
check(
  'builds a thumbnail URL by joining rootUrl and segment',
  bruno.thumbnail?.src === 'https://media.licdn.com/dms/image/sync/v2/D4D27AQHtH7y7cTyJpw/articleshare-shrink_480/B4DZ8FLIA0GkAY-/0/1782498230797?e=1786395600',
  bruno.thumbnail?.src?.slice(-40),
)
check('search blob is populated and lowercased', bruno.searchBlob.includes('bruno skvorc') && bruno.searchBlob.includes('deepseek'))

check('detects a company post', splunk.isCompany === true && splunk.network === undefined)
check('company avatar resolves', splunk.avatar.src?.includes('company-logo'))
check('handles an empty embedded object', splunk.linkPreview === undefined && splunk.thumbnail === undefined)

check('handles 1st-degree', ziga.network === '1st', String(ziga.network))
check('handles a missing image block', ziga.avatar.src === undefined && ziga.avatar.initials.length > 0)

check('reads paging', page.paging?.start === 20 && page.paging?.count === 10, JSON.stringify(page.paging))
check('carries the pagination token', typeof page.paginationToken === 'string')
check(
  'decodes a real save time from the pagination token',
  page.lastSavedAt === 1782488844879,
  new Date(page.lastSavedAt ?? 0).toISOString(),
)
check('rejects a nonsense token', savedAtFromToken(btoa('urn:li:activity:1-5')) === undefined)
check('rejects a malformed token', savedAtFromToken('!!!not base64!!!') === undefined)

// A truncated / unrecognised payload must yield nothing rather than throw.
check('empty payload yields no posts', parseSavedItemsPage({}).posts.length === 0)
check('garbage payload yields no posts', parseSavedItemsPage({ included: [1, 'x', null] }).posts.length === 0)

const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
