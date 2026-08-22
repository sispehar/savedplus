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

// ── Request rewriting ────────────────────────────────────
//
// Pure string surgery on a Rest.li parenthesised variables list, and the position of the
// field it touches decides whether the result is still valid — a strip that leaves `(,` or
// `,)` behind produces a request LinkedIn rejects. Worth testing directly, because the only
// other place this shows up is a live sweep quietly stopping after one page.

const { withPagination, withCursor, cursorFieldOf } = await import(
  path.join(HERE, '..', 'dist-test', 'apiCapture.js')
)

const vars = (v) => `https://www.linkedin.com/voyager/api/graphql?variables=(${v})&queryId=voyagerSearchDashClusters.abc123`
const varsOf = (url) => /variables=\(([^&]*)\)/.exec(url)?.[1] ?? '(unparseable)'

check('start is rewritten in place', varsOf(withPagination(vars('start:20,count:10'), 0, 25)) === 'start:0,count:25',
  varsOf(withPagination(vars('start:20,count:10'), 0, 25)))
check('start is inserted when absent', varsOf(withPagination(vars('origin:MY_ITEMS'), 5)) === 'start:5,origin:MY_ITEMS',
  varsOf(withPagination(vars('origin:MY_ITEMS'), 5)))

check('the cursor field is recognised', cursorFieldOf(vars('start:0,paginationToken:abc')) === 'paginationToken')
check('no cursor field reads as none', cursorFieldOf(vars('start:0,count:10')) === null)
// queryId also contains a dot-separated hash; the field matcher must not reach outside variables.
check('the query hash is not mistaken for a cursor', cursorFieldOf(vars('start:0')) === null)

// The name is discovered from the value's shape too, so a LinkedIn rename doesn't silently
// drop us back to start-only pagination. `base64("<urn>-<epoch ms>")` is the signature.
const realToken = Buffer.from('urn:li:activity:7476290065955123200-1782488844879', 'binary').toString('base64')
check('an unknown cursor field is found by its value shape',
  cursorFieldOf(vars(`start:0,someRenamedField:${encodeURIComponent(realToken)},count:10`)) === 'someRenamedField',
  String(cursorFieldOf(vars(`start:0,someRenamedField:${encodeURIComponent(realToken)},count:10`))))
check('an unknown field is rewritten under its own name, not ours',
  varsOf(withCursor(vars(`start:0,someRenamedField:${encodeURIComponent(realToken)}`), 'new')) === 'start:0,someRenamedField:new',
  varsOf(withCursor(vars(`start:0,someRenamedField:${encodeURIComponent(realToken)}`), 'new')))
check('an ordinary base64-ish value is not mistaken for a cursor',
  cursorFieldOf(vars(`start:0,origin:${Buffer.from('MY_ITEMS_SAVED_POSTS').toString('base64')}`)) === null)

// Stripping, in each position it can occupy.
for (const [label, before, after] of [
  ['last', 'start:0,count:10,paginationToken:abc%3D', 'start:0,count:10'],
  ['middle', 'start:0,paginationToken:abc%3D,count:10', 'start:0,count:10'],
  ['first', 'paginationToken:abc%3D,start:0,count:10', 'start:0,count:10'],
  ['only', 'paginationToken:abc%3D', ''],
]) {
  const got = varsOf(withCursor(vars(before), null))
  check(`stripping a ${label} cursor leaves valid variables`, got === after, `${got} (wanted ${after || '∅'})`)
}
check('stripping is a no-op when there is no cursor',
  varsOf(withCursor(vars('start:0,count:10'), null)) === 'start:0,count:10')

// Setting.
check('an existing cursor is replaced, not duplicated',
  varsOf(withCursor(vars('start:0,paginationToken:old,count:10'), 'new')) === 'start:0,paginationToken:new,count:10',
  varsOf(withCursor(vars('start:0,paginationToken:old,count:10'), 'new')))
check('a cursor is inserted when absent',
  varsOf(withCursor(vars('start:0,count:10'), 'new')) === 'paginationToken:new,start:0,count:10',
  varsOf(withCursor(vars('start:0,count:10'), 'new')))

// The token is base64: +, / and = all mean something else in a query string.
const b64 = 'Zm9vK2Jhci9iYXo='
const encoded = varsOf(withCursor(vars('start:0'), b64))
check('base64 +, / and = are percent-encoded',
  encoded === 'paginationToken:Zm9vK2Jhci9iYXo%3D,start:0' && !/[+/=]/.test(encoded.split(',')[0]),
  encoded)
// And a replace must not double-encode what it wrote last time.
check('re-setting a cursor does not double-encode',
  varsOf(withCursor(withCursor(vars('start:0'), b64), b64)) === `paginationToken:${encodeURIComponent(b64)},start:0`,
  varsOf(withCursor(withCursor(vars('start:0'), b64), b64)))

// The two rewrites have to compose, since every follow-up request applies both.
const both = varsOf(withCursor(withPagination(vars('start:0,count:10,paginationToken:old'), 25, 25), b64))
check('pagination and cursor compose', both === 'start:25,count:25,paginationToken:Zm9vK2Jhci9iYXo%3D', both)

const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
