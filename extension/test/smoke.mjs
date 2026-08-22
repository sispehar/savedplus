/**
 * End-to-end smoke test: loads the built extension into a real Chrome and drives it
 * against a LinkedIn-shaped fixture served at the real saved-posts URL.
 *
 *   npm run build && npm run test:smoke
 *
 * The fixture (test/fixture.html) reproduces just enough of LinkedIn's saved-posts DOM
 * for selectors.ts to bite on, plus a working "Show more results" pager whose batches
 * arrive asynchronously — which is what makes the see-more expansion race reproducible.
 */

import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolveChrome } from './chrome.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const EXT = path.resolve(HERE, '..', 'dist')
const FIXTURE = fs.readFileSync(path.join(HERE, 'fixture.html'), 'utf8')
const FEED_FIXTURE = fs.readFileSync(path.join(HERE, 'feed-fixture.html'), 'utf8')
const CHROME = resolveChrome()

if (!fs.existsSync(path.join(EXT, 'manifest.json'))) {
  console.error('No build found at ' + EXT + ' — run `npm run build` first.')
  process.exit(1)
}

const SAVED = 'https://www.linkedin.com/my-items/saved-posts/'
const FEED = 'https://www.linkedin.com/feed/'
// LinkedIn's interop frame. Navigating to saved-posts from inside the app loads the real,
// legacy saved-posts document from here into a full-viewport iframe rather than rendering
// it into the page — so this URL serves the same fixture the saved-posts URL does.
const PRELOAD = 'https://www.linkedin.com/preload/'

const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-profile-'))
const ctx = await chromium.launchPersistentContext(userDataDir, {
  executablePath: CHROME,
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
})

// The API source reads its CSRF token from this cookie, exactly as LinkedIn's own JS does.
await ctx.addCookies([{
  name: 'JSESSIONID', value: '"ajax:1234567890123456789"',
  domain: '.linkedin.com', path: '/',
}])

// Mirrors test/fixture.html's card generator, so the API and DOM routes describe exactly
// the same 30 saved posts and their results can be compared directly.
const AUTHORS = [
  ['Martin Fowler', 'Author of Refactoring, hosts martinfowler.com', '3rd+'],
  ['Addy Osmani', 'Engineering Leader at Google Chrome', '2nd'],
  ['Michael Hausenblas', 'OpenTelemetry practitioner', '2nd'],
  ['Luis V.', 'Sr. Network Security Engineer', '3rd+'],
]
const BASE_ID = 7460418594338758658n
const TOTAL_POSTS = 30

function apiEntity(i) {
  const [name, role, deg] = AUTHORS[i % AUTHORS.length]
  const id = (BASE_ID - BigInt(i) * 4194304n * 3600n * 7n).toString()
  const urn = `urn:li:activity:${id}`
  const long = i % 3 === 0
  const body = long
    ? `Post ${i}: ` + 'a fairly long body that LinkedIn clamps to three lines. '.repeat(6) + `TAIL_MARKER_${i}`
    : `Post ${i}: a short body about indexing and search.`
  const t = (text) => ({ text, $type: 'com.linkedin.voyager.dash.common.text.TextViewModel' })
  return {
    trackingUrn: urn,
    entityUrn: `urn:li:fsd_entityResultViewModel:(${urn},SEARCH_SRP,DEFAULT)`,
    title: t(name),
    primarySubtitle: t(role),
    badgeText: t(`• ${deg}`),
    summary: t(body),
    secondarySubtitle: t(`${(i % 9) + 1}d •  `),
    navigationUrl: `https://www.linkedin.com/feed/update/${urn}`,
    image: { attributes: [] },
    actorTrackingUrn: `urn:li:member:${1000 + i}`,
    $type: 'com.linkedin.voyager.dash.search.EntityResultViewModel',
  }
}

/** Post indices the user has "unsaved" — dropped from the API list as well as the DOM. */
const unsaved = new Set()

const btoaNode = (s) => Buffer.from(s, 'binary').toString('base64')
const atobNode = (s) => Buffer.from(s, 'base64').toString('binary')

/**
 * A page of the saved-items list.
 *
 * `offset` is resolved by the caller, because how it's arrived at is the whole point: real
 * LinkedIn does **not** honour `start` on this query — it advances on the opaque
 * `paginationToken` cursor from the previous response. The mock used to honour `start`, which
 * is why the suite was green while a live sweep stopped after 25 posts with "pagination is
 * not advancing".
 *
 * The token is the real shape: base64("<last-activity-urn>-<epoch ms>").
 */
function apiPage(offset, count, start) {
  const live = []
  for (let i = 0; i < TOTAL_POSTS; i++) if (!unsaved.has(i)) live.push(i)
  const window = live.slice(offset, offset + count)
  // A stuck cursor only shows itself across *full* pages — a short one is the ordinary
  // end-of-list signal — so pad the repeated page out to `count` when modelling one.
  if (apiMode === 'stuck') while (window.length < count) window.push(live[window.length % live.length])
  const slice = window.map(apiEntity)
  const last = window[window.length - 1]
  return {
    data: { data: { searchDashClustersByAll: {
      metadata: {
        totalResultCount: TOTAL_POSTS,
        // Points at the last row of this page, which is what makes it a keyset cursor.
        paginationToken: last === undefined
          ? undefined
          : btoaNode(`${apiEntity(last).trackingUrn}-${1782488844879 + offset}`),
      },
      paging: { start, count, total: live.length },
    } } },
    included: slice,
  }
}

/** Resolve a request's URL to a list offset, per the mode being modelled. */
function offsetFor(url) {
  const start = Number(/[(,]start:(\d+)/.exec(url)?.[1] ?? 0)
  if (apiMode === 'stuck') return 0
  if (apiMode === 'start') return start

  // 'cursor', the default and what live LinkedIn does: `start` is ignored entirely, and the
  // position comes from the token — decoded back to the URN it names, then looked up.
  const raw = /[(,]paginationToken:([^,)]*)/.exec(url)?.[1]
  if (!raw) return 0
  let decoded
  try { decoded = atobNode(decodeURIComponent(raw)) } catch { return 0 }
  const urn = /urn:li:activity:\d+/.exec(decoded)?.[0]
  if (!urn) return 0
  const live = []
  for (let i = 0; i < TOTAL_POSTS; i++) if (!unsaved.has(i)) live.push(i)
  const at = live.findIndex((i) => apiEntity(i).trackingUrn === urn)
  // The cursor names the last row already delivered, so the next page starts after it.
  return at === -1 ? 0 : at + 1
}

/** Set to false to force the DOM fallback. */
let apiEnabled = true
/**
 * How the mock paginates.
 *  - 'cursor' — what live LinkedIn does: honours paginationToken, ignores start.
 *  - 'start'  — an endpoint that honours start. Kept so the fallback path stays covered.
 *  - 'stuck'  — advances on neither, and keeps serving page one.
 */
let apiMode = 'cursor'
let apiRequests = 0
/** Every graphql URL served, so a test can assert what was actually sent. */
const apiUrls = []

async function serve(page) {
  await page.route('https://www.linkedin.com/**', async (route) => {
    const url = route.request().url()

    if (url.includes('/voyager/api/graphql')) {
      apiRequests += 1
      if (!apiEnabled) return route.fulfill({ status: 500, body: 'nope' })
      const start = Number(/[(,]start:(\d+)/.exec(url)?.[1] ?? 0)
      const count = Number(/[(,]count:(\d+)/.exec(url)?.[1] ?? 10)
      apiUrls.push(url)
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(apiPage(offsetFor(url), count, start)),
      })
    }
    if (url.startsWith(SAVED)) {
      return route.fulfill({ status: 200, contentType: 'text/html', body: FIXTURE })
    }
    if (url.startsWith(FEED)) {
      return route.fulfill({ status: 200, contentType: 'text/html', body: FEED_FIXTURE })
    }
    if (url.startsWith(PRELOAD)) {
      return route.fulfill({ status: 200, contentType: 'text/html', body: FIXTURE })
    }
    if (url.includes('licdn.com')) return route.fulfill({ status: 404, body: '' })
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>other</body></html>' })
  })
}

// ── 1. The feed must not load React ──────────────────────────
{
  const page = await ctx.newPage()
  const scripts = []
  page.on('request', (r) => {
    if (r.url().startsWith('chrome-extension://')) scripts.push(r.url().split('/').pop())
  })
  await serve(page)
  await page.goto(FEED, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)

  const loadedReact = scripts.some((s) => s.startsWith('jsx-runtime'))
  const loadedBootstrap = scripts.some((s) => s.startsWith('bootstrap'))
  check('feed does not load the React chunk', !loadedReact, `chunks: ${scripts.join(', ') || 'none'}`)
  check('feed does not load the app bundle', !loadedBootstrap)
  check('feed has no SavedPlus host', (await page.locator('#savedplus-root').count()) === 0)
  check('feed does load the save hook', scripts.some((s) => s.startsWith('saveHook')))
  await page.close()
}

// ── 1b. Save-time capture on the feed ────────────────────────
{
  const page = await ctx.newPage()
  const logs = []
  page.on('console', (m) => logs.push(m.text()))
  await serve(page)
  await page.goto(FEED, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__spFeedReady === true, null, { timeout: 10_000 })
  await page.waitForTimeout(600) // let the hook's dynamic import land

  const readDb = () => page.evaluate(async () => {
    const known = await indexedDB.databases()
    if (!known.some((d) => d.name === 'savedplus')) return []
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    if (!db.objectStoreNames.contains('posts')) { db.close(); return [] }
    const rows = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    db.close()
    return rows
  })

  check('nothing indexed before saving', (await readDb()).length === 0)

  // Open the first post's overflow menu and hit Save.
  const post = page.locator('.update').first()
  await post.locator('.more').click()
  await post.locator('[role="menuitem"]', { hasText: 'Save' }).first().click()
  await page.waitForTimeout(700)

  const afterSave = await readDb()
  check('saving a post from the feed indexes it immediately', afterSave.length === 1,
    `${afterSave.length} stored`)
  if (afterSave.length === 1) {
    const p0 = afterSave[0]
    check('captured post has the right URN and author',
      p0.urn === 'urn:li:activity:7489889203133001729' && p0.author === 'Martin Fowler',
      `${p0.urn} / ${p0.author}`)
    check('captured post has a real save timestamp, not a rank',
      typeof p0.savedAt === 'number' && Math.abs(Date.now() - p0.savedAt) < 60_000,
      `savedAt=${p0.savedAt}`)
    check('captured post has an exact postedAt from its URN', typeof p0.postedAt === 'number')
    check('captured body is flagged incomplete so a later sync can replace it',
      p0.bodyComplete === false && p0.body.includes('interview me for it'))
  }

  // The toast offers to tag it there and then.
  const toast = page.locator('#savedplus-toast .wrap')
  check('a tagging toast appears', await toast.count() === 1)
  await page.locator('#savedplus-toast .new input').fill('read-later')
  await page.locator('#savedplus-toast .new button').click()
  await page.waitForTimeout(500)
  const tagged = await readDb()
  check('tagging from the toast applies the tag',
    tagged[0]?.tagIds?.length === 1, `tagIds=${JSON.stringify(tagged[0]?.tagIds ?? [])}`)

  // Unsaving archives rather than deletes, keeping the tag.
  await post.locator('.more').click()
  await post.locator('[role="menuitem"]', { hasText: 'Unsave' }).first().click()
  await page.waitForTimeout(600)
  const afterUnsave = await readDb()
  check('unsaving archives the post and keeps its tag',
    afterUnsave.length === 1 && !!afterUnsave[0].archivedAt && afterUnsave[0].tagIds.length === 1,
    `archivedAt=${afterUnsave[0]?.archivedAt} tags=${afterUnsave[0]?.tagIds?.length}`)

  // A non-save menu item must not be mistaken for one.
  await post.locator('.more').click()
  await post.locator('[role="menuitem"]', { hasText: 'Not interested' }).click()
  await page.waitForTimeout(400)
  check('unrelated menu items are ignored', (await readDb()).length === 1)

  // Reset before the saved-posts blocks: this post isn't in the saved-posts fixture, so a
  // full sweep would archive it and every later count would be off by one.
  await page.evaluate(async () => {
    localStorage.clear()
    await new Promise((res) => {
      const r = indexedDB.deleteDatabase('savedplus')
      r.onsuccess = r.onerror = r.onblocked = () => res()
    })
  })
  await page.close()
}

// ── 2. First run: index the fixture, then the shell takes over ─
const page = await ctx.newPage()
const consoleErrors = []
/** Everything the extension logged, so a test can assert on which code path ran. */
const consoleAll = []
page.on('console', (m) => {
  consoleAll.push(m.text())
  if (m.type() === 'error') consoleErrors.push(m.text())
})
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message))
await serve(page)
await page.goto(SAVED, { waitUntil: 'domcontentloaded' })

const host = page.locator('#savedplus-root')
await host.waitFor({ state: 'attached', timeout: 10_000 })
check('mounts a shadow host on the saved-posts page', true)

check(
  'host starts invisible so the scraper can see LinkedIn',
  (await host.getAttribute('data-sp-mode')) === 'modal-only',
  `mode=${await host.getAttribute('data-sp-mode')}`,
)

// Onboarding overlay appears and indexing runs against the fixture pager.
await page.waitForFunction(
  () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.onboard-card') != null,
  null, { timeout: 10_000 },
)
check('shows the indexing overlay on first run', true)

// Wait for the index to finish and the shell to appear.
await page.waitForFunction(
  () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.sp-shell') != null,
  null, { timeout: 90_000 },
)
check('shell renders after the first index', true)

const indexed = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('savedplus')
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
  const posts = await new Promise((res, rej) => {
    const r = db.transaction('posts').objectStore('posts').getAll()
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
  return posts
})
check('indexed every fixture card', indexed.length === 30, `${indexed.length} posts stored`)

// The see-more race: long bodies must be stored expanded, not clamped.
const withTail = indexed.filter((p) => /TAIL_MARKER_\d+/.test(p.body)).length
const longExpected = indexed.filter((p) => p.body.startsWith('Post') && Number(p.body.match(/^Post (\d+)/)?.[1]) % 3 === 0).length
check(
  'long bodies are stored fully expanded (see-more race)',
  withTail === longExpected && withTail > 0,
  `${withTail}/${longExpected} long posts contain their tail marker`,
)

check(
  'native section is hidden once the shell owns the column',
  await page.evaluate(() => {
    const s = document.querySelector('section.grid__col--lg-12')
    if (!s) return false
    const cs = getComputedStyle(s)
    return cs.display === 'none' || cs.visibility === 'hidden'
  }),
)
check(
  'the ad rail is preserved',
  await page.evaluate(() => getComputedStyle(document.querySelector('aside.ad-rail')).display !== 'none'),
)
check(
  'fonts are registered on the document, not the shadow root',
  await page.evaluate(async () => {
    await document.fonts.ready
    // FontFaceSet reports family names quoted, so compare via check() not string equality.
    return document.fonts.check('700 20px "Manrope Variable"')
      && document.fonts.check('400 12px "JetBrains Mono Variable"')
  }),
)

// ── 2a. The index came from the API, not the page scrape ─────
check(
  'replays LinkedIn\'s own request instead of scraping',
  apiRequests > 1,
  `${apiRequests} API requests`,
)

// ── 2a′. …and paginates the way the endpoint actually does ───
//
// This is the check that was missing. The mock used to honour `start`, so the suite was green
// while a live sweep stopped after one page with "pagination is not advancing" — LinkedIn
// ignores `start` on this query and advances on the `paginationToken` cursor. The mock is now
// cursor-based, which means a start-only implementation cannot pass this section at all.
// `start:0` is a first page (a probe, or the head of a sweep); anything higher is a
// follow-up. Discriminating on that rather than on request order, because probes and sweeps
// interleave — the reconcile that runs after the first index issues its own start:0 request.
const hasCursor = (u) => /[(,]paginationToken:[^,)]+/.test(u)
const firstPages = apiUrls.filter((u) => /[(,]start:0[,)]/.test(u))
const followUps = apiUrls.filter((u) => /[(,]start:(?!0[,)])\d+/.test(u))

check(
  'follow-up requests send the pagination cursor, not just start:',
  followUps.length > 0 && followUps.every(hasCursor),
  `${followUps.filter(hasCursor).length}/${followUps.length} carried one`,
)
check(
  'the cursor is percent-encoded, so + / = survive the query string',
  followUps.every((u) => !/[(,]paginationToken:[^,)]*[+/=]/.test(u)),
  'no raw base64 padding in any request',
)
// A first page must carry no cursor at all: the captured template is often a mid-list
// request, and its cursor would otherwise decide where "page one" starts.
check(
  'a first page never inherits a cursor from the captured template',
  firstPages.length > 0 && !firstPages.some(hasCursor),
  `${firstPages.length} first-page requests, ${firstPages.filter(hasCursor).length} with a stale cursor`,
)
// Deliberately not "did we end up with 30 posts" — we would, either way. When the API stalls,
// `runFullSweep` finishes the job with the page scrape in the same run, so the totals come out
// right and the only symptom is a slow sweep and a console warning. That is exactly what a
// live user saw. So the assertion has to be that the API path *completed on its own*.
const stalled = consoleAll.filter((l) => /pagination is not advancing|sweep stalled/.test(l))
check(
  'the API sweep completes without falling back to the page scrape',
  stalled.length === 0 && indexed.length === 30,
  stalled.length ? stalled[0].slice(0, 120) : `${indexed.length} of 30 posts, no fallback`,
)
check(
  'API bodies arrive complete — no see-more clicking needed',
  indexed.every((p) => p.bodyComplete === true),
  `${indexed.filter((p) => p.bodyComplete).length}/${indexed.length} complete`,
)

// ── 2b. Data model: exact post dates decoded from the URN ────
const dated = indexed.filter((p) => typeof p.postedAt === 'number')
check(
  'every post has an exact postedAt decoded from its URN',
  dated.length === indexed.length,
  `${dated.length}/${indexed.length}`,
)
check(
  'decoded dates are plausible and ordered like the fixture',
  (() => {
    const byUrn = new Map(indexed.map((p) => [p.urn, p]))
    // The fixture spaces posts 7h apart descending from a known base id.
    const sorted = [...byUrn.values()].sort((a, b) => b.postedAt - a.postedAt)
    const spans = sorted.slice(1).map((p, i) => sorted[i].postedAt - p.postedAt)
    const allPositive = spans.every((d) => d > 0)
    const inRange = sorted.every((p) => p.postedAt > Date.UTC(2015, 0, 1) && p.postedAt < Date.now() + 864e5)
    return allPositive && inRange
  })(),
)
check(
  'savedOrder is a descending rank, newest save first',
  (() => {
    const orders = indexed.map((p) => p.savedOrder)
    return new Set(orders).size === orders.length && orders.every((o) => Number.isFinite(o))
  })(),
)

// ── 2c. A re-index must not destroy user data ────────────────
// Tag and mark-read through the real UI, then run a full sweep and check both survive.
{
  const sr = '#savedplus-root'
  const firstCard = page.locator(`${sr} article.post`).first()
  const markedUrn = await page.evaluate(() => {
    const posts = document.getElementById('savedplus-root').shadowRoot.querySelectorAll('article.post')
    return posts.length
  })
  check('shell rendered post cards to act on', markedUrn > 0, `${markedUrn} cards`)

  // `content-visibility: auto` means an off-screen card has no layout boxes at all, and
  // the sweep leaves the page scrolled to the bottom — so scroll back up first. force is
  // still needed because the action bar is pointer-events:none until hover.
  await page.evaluate(() => window.scrollTo(0, 0))
  await firstCard.scrollIntoViewIfNeeded()
  // Hover first: the action bar is opacity:0 / pointer-events:none until then, so a
  // hovered card lets us click normally instead of forcing past actionability checks.
  await firstCard.hover()
  await firstCard.locator('.post-action').first().click()
  // Add a tag via the tag popover. The read post just left the unread-only list, so
  // re-resolve against whatever is now first.
  const cardForTag = page.locator(`${sr} article.post`).first()
  await cardForTag.scrollIntoViewIfNeeded()
  await cardForTag.hover()
  await cardForTag.locator('.post-action').nth(1).click()
  await page.locator(`${sr} .tag-popover input`).fill('keepme')
  await page.locator(`${sr} .tag-popover-create`).click()
  // The popover stays open after a create (so you can add several) and its scrim would
  // swallow the next click.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  const before = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const posts = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const tagged = posts.filter((p) => p.tagIds.length > 0)
    return { read: posts.filter((p) => p.isRead).map((p) => p.urn), tagged: tagged.map((p) => p.urn), total: posts.length }
  })
  check('user marked a post read and tagged it', before.read.length === 1 && before.tagged.length === 1,
    `read=${before.read.length} tagged=${before.tagged.length}`)

  // Trigger the full sweep from the UI and accept its confirm dialog.
  page.once('dialog', (d) => d.accept())
  await page.locator(`${sr} .search-hint button`).click()
  await page.waitForFunction(
    () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.onboard-card') != null,
    null, { timeout: 15_000 },
  )
  await page.waitForFunction(
    () => {
      const sr2 = document.getElementById('savedplus-root')?.shadowRoot
      return sr2?.querySelector('.sp-shell') != null && sr2.querySelector('.onboard-card') == null
    },
    null, { timeout: 120_000 },
  )

  const after = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const posts = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    return { read: posts.filter((p) => p.isRead).map((p) => p.urn), tagged: posts.filter((p) => p.tagIds.length > 0).map((p) => p.urn), total: posts.length }
  })

  check(
    'full re-index preserves read marks',
    JSON.stringify(after.read) === JSON.stringify(before.read),
    `before=${before.read.length} after=${after.read.length}`,
  )
  check(
    'full re-index preserves tag assignments',
    JSON.stringify(after.tagged) === JSON.stringify(before.tagged),
    `before=${before.tagged.length} after=${after.tagged.length}`,
  )
  check('full re-index does not lose posts', after.total === before.total, `${before.total} → ${after.total}`)
}

// ── 2d. Unsaving on LinkedIn archives rather than deletes ────
{
  // Unsave the last 8 posts — from the API list and the rendered DOM alike, so both
  // sync routes agree they are gone.
  for (let i = TOTAL_POSTS - 8; i < TOTAL_POSTS; i++) unsaved.add(i)
  await page.evaluate(() => {
    const ul = document.querySelector('ul[role="list"]')
    const lis = Array.from(ul.children)
    for (const li of lis.slice(-8)) li.remove()
    document.querySelector('.scaffold-finite-scroll__load-button')?.remove()
  })
  page.once('dialog', (d) => d.accept())
  await page.locator('#savedplus-root .search-hint button').click()
  await page.waitForFunction(
    () => {
      const sr2 = document.getElementById('savedplus-root')?.shadowRoot
      return sr2?.querySelector('.sp-shell') != null && sr2.querySelector('.onboard-card') == null
    },
    null, { timeout: 120_000 },
  )
  const arch = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const posts = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    return {
      total: posts.length,
      archived: posts.filter((p) => p.archivedAt).length,
      archivedKeepTags: posts.filter((p) => p.archivedAt && p.tagIds.length > 0).length,
    }
  })
  check('unsaved posts are archived, not deleted', arch.total === 30 && arch.archived === 8,
    `total=${arch.total} archived=${arch.archived}`)
  // Expected = active (not archived) and unread, since the list defaults to unread-only.
  const expectedVisible = arch.total - arch.archived - 1
  const visible = await page.evaluate(() =>
    document.getElementById('savedplus-root').shadowRoot
      .querySelectorAll('article.post:not(.sk-post)').length)
  check(
    'archived posts drop out of the visible list',
    visible === expectedVisible,
    `${visible} visible, expected ${expectedVisible}`,
  )
}

// ── 2e. With the API broken, the DOM scrape takes over ───────
{
  apiEnabled = false
  const before = apiRequests
  page.once('dialog', (d) => d.accept())
  await page.locator('#savedplus-root .search-hint button').click()
  await page.waitForFunction(
    () => {
      const sr2 = document.getElementById('savedplus-root')?.shadowRoot
      return sr2?.querySelector('.sp-shell') != null && sr2.querySelector('.onboard-card') == null
    },
    null, { timeout: 120_000 },
  )
  const after = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const posts = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    db.close()
    return {
      total: posts.length,
      tagged: posts.filter((p) => p.tagIds.length > 0).length,
      archived: posts.filter((p) => p.archivedAt).length,
    }
  })
  check('a failing API is probed, not trusted', apiRequests > before, `${apiRequests - before} probe(s)`)
  check(
    'a starved sweep refuses to mass-archive',
    after.archived <= 8,
    `${after.archived} archived (8 were genuinely unsaved)`,
  )
  check(
    'the DOM scrape takes over and finds the same posts',
    after.total === 30,
    `${after.total} posts`,
  )
  check('user data survives the fallback path too', after.tagged === 1)
  apiEnabled = true
}

// ── 2f. An endpoint that stops paginating must not be ground on ──
//
// If LinkedIn ignores the `start` we send (or nests a second one, so withPagination rewrites
// the wrong occurrence), every page comes back identical. That used to run to MAX_PAGES:
// 400 requests re-fetching the same 25 posts, minutes of traffic, and a "hit the page
// ceiling" warning as the only clue — and, worse, nothing ever picked up the rest of the
// list: a stuck cursor was permanent, since choosing the API again next time got stuck at
// exactly the same place.
{
  apiMode = 'stuck'
  const before = apiRequests
  page.once('dialog', (d) => d.accept())
  await page.locator('#savedplus-root .search-hint button').click()
  await page.waitForFunction(
    () => {
      const sr2 = document.getElementById('savedplus-root')?.shadowRoot
      return sr2?.querySelector('.sp-shell') != null && sr2.querySelector('.onboard-card') == null
    },
    null, { timeout: 120_000 },
  )
  const spent = apiRequests - before
  check(
    'a stuck cursor stops the API sweep instead of running to the page ceiling',
    spent > 1 && spent < 10,
    `${spent} API requests (the ceiling is 400; >1 proves pagination was actually reached)`,
  )

  const survived = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const posts = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    db.close()
    return { total: posts.length, archived: posts.filter((p) => p.archivedAt).length }
  })
  check(
    'a stuck sweep archives nothing',
    survived.archived <= 8,
    `${survived.archived} archived (8 were genuinely unsaved)`,
  )
  check(
    'the DOM scrape finishes what the stuck API sweep started, in the same run',
    survived.total === 30,
    `${survived.total} posts`,
  )
  apiMode = 'cursor'
}

// ── 3. Returning visit: this is the load-time claim ──────────
// Hydration can finish inside a single poll interval, so polling can't observe the
// skeleton. Content scripts run in an isolated world with their own Element.prototype,
// so hooking attachShadow from here is useless — but the root is mode:'open', so the
// page can observe it directly once the host lands.
await page.addInitScript(() => {
  window.__spSawSkeleton = false
  const hook = () => {
    const host = document.getElementById('savedplus-root')
    if (!host || !host.shadowRoot || host.__spHooked) return
    host.__spHooked = true
    const root = host.shadowRoot
    const seen = () => {
      if (root.querySelector('[data-sp-skeleton]')) window.__spSawSkeleton = true
    }
    new MutationObserver(seen).observe(root, { childList: true, subtree: true })
    seen()
  }
  // addInitScript runs before <html> exists, so observe the Document node itself.
  new MutationObserver(hook).observe(document, { childList: true, subtree: true })
  hook()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(
  () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.sp-shell') != null,
  null, { timeout: 20_000 },
)
const sawSkeleton = await page.evaluate(() => window.__spSawSkeleton)
// Then the real shell replaces it.
await page.waitForFunction(
  () => {
    const sr = document.getElementById('savedplus-root')?.shadowRoot
    return sr?.querySelector('.sp-shell') != null && sr.querySelector('[data-sp-skeleton]') == null
  },
  null, { timeout: 20_000 },
)

const timing = await page.evaluate(() => {
  const m = Object.fromEntries(
    performance.getEntriesByType('measure').filter((e) => e.name.startsWith('sp:')).map((e) => [e.name, Math.round(e.duration)]),
  )
  const marks = Object.fromEntries(
    performance.getEntriesByType('mark').filter((e) => e.name.startsWith('sp:')).map((e) => [e.name, Math.round(e.startTime)]),
  )
  return { measures: m, marks }
})
console.log('   timing:', JSON.stringify(timing))

check(
  'returning visit paints the shell in under 400ms of boot',
  timing.measures['sp:boot→painted'] !== undefined && timing.measures['sp:boot→painted'] < 400,
  `sp:boot→painted = ${timing.measures['sp:boot→painted']}ms`,
)
const dbNow = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
  const posts = await new Promise((res, rej) => {
    const r = db.transaction('posts').objectStore('posts').getAll()
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
  db.close()
  return {
    total: posts.length,
    archived: posts.filter((p) => p.archivedAt).length,
    unreadActive: posts.filter((p) => !p.archivedAt && !p.isRead).length,
  }
})
const cardsFromCache = await page.evaluate(() =>
  document.getElementById('savedplus-root').shadowRoot
    .querySelectorAll('article.post:not(.sk-post)').length)
check(
  'returning visit renders every unread active post from cache',
  cardsFromCache === dbNow.unreadActive,
  `${cardsFromCache} cards; db has ${dbNow.total} total / ${dbNow.archived} archived / ${dbNow.unreadActive} unread-active`,
)
check('hydration skeleton paints before the data lands', sawSkeleton)
check(
  'no onboarding overlay on a returning visit',
  (await page.evaluate(() =>
    document.getElementById('savedplus-root').shadowRoot.querySelector('.onboard-card') == null)),
)

// ── 3b. Settings, theme, sort and grouping ───────────────────
{
  const sr = '#savedplus-root'
  await page.locator(`${sr} .posts-settings`).click()
  await page.locator(`${sr} .set-panel`).waitFor({ timeout: 5000 })
  check('settings panel opens', true)

  // Dark mode.
  await page.locator(`${sr} .set-seg-btn`, { hasText: 'Dark' }).first().click()
  await page.waitForTimeout(200)
  const dark = await page.evaluate(() => {
    const host = document.getElementById('savedplus-root')
    const card = host.shadowRoot.querySelector('.center-card')
    return { flag: host.dataset.spTheme, bg: getComputedStyle(card).backgroundColor }
  })
  check('dark mode applies to the shell', dark.flag === 'dark' && dark.bg !== 'rgb(255, 255, 255)',
    `flag=${dark.flag} card bg=${dark.bg}`)

  // Group by date renders the section headers the prototype styled and never used.
  await page.locator(`${sr} .set-row`, { hasText: 'Group by date' }).locator('.set-seg-btn', { hasText: 'On' }).click()
  await page.waitForTimeout(250)
  const headers = await page.evaluate(() =>
    Array.from(document.getElementById('savedplus-root').shadowRoot.querySelectorAll('.divider-label'))
      .map((el) => el.textContent))
  check('date grouping renders section headers', headers.length > 0, headers.slice(0, 4).join(' / '))

  await page.locator(`${sr} .set-close`).click()

  // Sort by author, via the header control.
  await page.locator(`${sr} .posts-sort select`).selectOption('author')
  await page.waitForTimeout(250)
  const authors = await page.evaluate(() =>
    Array.from(document.getElementById('savedplus-root').shadowRoot.querySelectorAll('.post-author-name'))
      .map((el) => el.textContent.trim()))
  const sortedCopy = [...authors].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
  check('sort by author reorders the list', JSON.stringify(authors) === JSON.stringify(sortedCopy),
    authors.slice(0, 3).join(', '))

  // Preferences survive a reload.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => {
      const s2 = document.getElementById('savedplus-root')?.shadowRoot
      return s2?.querySelector('.sp-shell') != null && s2.querySelector('[data-sp-skeleton]') == null
    }, null, { timeout: 20_000 },
  )
  const persisted = await page.evaluate(() => ({
    theme: document.getElementById('savedplus-root').dataset.spTheme,
    sort: document.getElementById('savedplus-root').shadowRoot.querySelector('.posts-sort select').value,
    grouped: document.getElementById('savedplus-root').shadowRoot.querySelectorAll('.divider-label').length > 0,
  }))
  check('preferences persist across a reload',
    persisted.theme === 'dark' && persisted.sort === 'author' && persisted.grouped,
    JSON.stringify(persisted))

  // Back to defaults so the later checks see a normal shell.
  await page.locator(`${sr} .posts-settings`).click()
  await page.locator(`${sr} .set-reset`).click()
  await page.waitForTimeout(250)
  await page.locator(`${sr} .set-close`).click()
}

// ── 5. Phase 6: notes, keyboard, bulk select, filters, cleanup, unsave ──
//
// Expected numbers are derived from IndexedDB and printed, rather than hardcoded. That habit
// is what caught the sweep that archived 28 of 30 posts.
{
  const sr = '#savedplus-root'

  const dbPosts = () => page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const posts = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    db.close()
    return posts
  })
  const dbTags = () => page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const tags = await new Promise((res, rej) => {
      const r = db.transaction('tags').objectStore('tags').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    db.close()
    return tags
  })
  const dbMeta = (key) => page.evaluate(async (k) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const row = await new Promise((res, rej) => {
      const r = db.transaction('meta').objectStore('meta').get(k)
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    db.close()
    return row?.value ?? null
  }, key)
  const cardIds = () => page.evaluate(() =>
    Array.from(document.getElementById('savedplus-root').shadowRoot
      .querySelectorAll('article.post:not(.sk-post)')).map((el) => el.dataset.spPostId))
  const focusedId = () => page.evaluate(() =>
    document.getElementById('savedplus-root').shadowRoot
      .querySelector('article.post.is-focused')?.dataset.spPostId ?? null)
  const blurAll = () => page.evaluate(() => {
    const root = document.getElementById('savedplus-root').shadowRoot
    if (root.activeElement instanceof HTMLElement) root.activeElement.blur()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })

  // ── 5a. Per-post notes, and finding a post by its note ─────
  await page.evaluate(() => window.scrollTo(0, 0))
  const firstCard = page.locator(`${sr} article.post`).first()
  await firstCard.scrollIntoViewIfNeeded()
  const notedUrn = await firstCard.getAttribute('data-sp-post-id')
  await firstCard.hover()
  await firstCard.locator('.post-action').nth(2).click()
  await page.locator(`${sr} .post-note-edit textarea`).fill('phase six note about tracing')
  await page.locator(`${sr} .post-note-btn.is-primary`).click()
  await page.waitForTimeout(350)

  const noted = (await dbPosts()).find((p) => p.urn === notedUrn)
  check('a note is stored on the post', noted?.notes === 'phase six note about tracing',
    `notes=${JSON.stringify(noted?.notes)}`)
  check('the note is folded into the search haystack',
    !!noted?.searchBlob?.includes('phase six note about tracing'))
  check('the note renders on the card', await page.locator(`${sr} .post-note-text`).count() === 1)

  await page.locator(`${sr} .search input`).fill('phase six')
  await page.waitForTimeout(300)
  const byNote = await cardIds()
  check('searching finds a post by its note alone',
    byNote.length === 1 && byNote[0] === notedUrn, `${byNote.length} results`)
  await page.locator(`${sr} .search-clear`).click()
  await page.waitForTimeout(250)

  // ── 5b. Keyboard navigation ────────────────────────────────
  // Opening the note editor above deliberately put the cursor on that card, so these are
  // relative moves rather than absolute positions.
  await blurAll()
  await page.keyboard.press('j')
  await page.waitForTimeout(150)
  const ids = await cardIds()
  const at = ids.indexOf(await focusedId())
  check('j focuses a card', at !== -1, `focus=${await focusedId()}`)
  await page.keyboard.press('j')
  await page.waitForTimeout(120)
  check('j moves down the list', (await focusedId()) === ids[at + 1],
    `${await focusedId()} vs ${ids[at + 1]}`)
  await page.keyboard.press('k')
  await page.waitForTimeout(120)
  check('k moves back up', (await focusedId()) === ids[at])

  await page.keyboard.press('e')
  await page.waitForTimeout(350)
  const afterE = (await dbPosts()).find((p) => p.urn === ids[at])
  check('e marks the focused post read', afterE?.isRead === true, `isRead=${afterE?.isRead}`)
  check('the cursor moves on when a post leaves the unread-only list',
    (await focusedId()) === ids[at + 1], `focus=${await focusedId()}`)

  await page.keyboard.press('?')
  await page.waitForTimeout(150)
  check('? opens the shortcut sheet', await page.locator(`${sr} .keys-card`).count() === 1)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  check('Escape closes the shortcut sheet', await page.locator(`${sr} .keys-card`).count() === 0)

  await page.keyboard.press('/')
  await page.waitForTimeout(120)
  check('/ focuses the search box', await page.evaluate(() =>
    document.getElementById('savedplus-root').shadowRoot.activeElement?.tagName === 'INPUT'))
  // Typing must win over the shortcuts once focus is in a field.
  await page.keyboard.type('jk')
  await page.waitForTimeout(200)
  check('bare letters type into the search box instead of navigating',
    await page.evaluate(() => document.getElementById('savedplus-root').shadowRoot
      .querySelector('.search input').value) === 'jk')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  check('Escape clears the query it just typed', await page.evaluate(() =>
    document.getElementById('savedplus-root').shadowRoot.querySelector('.search input').value) === '')

  await blurAll()
  await page.keyboard.press('x')
  await page.waitForTimeout(200)
  check('x enters select mode', await page.locator(`${sr} .sel-bar`).count() === 1)
  check('x selects the focused post',
    /1 selected/.test(await page.locator(`${sr} .sel-bar-count`).textContent()),
    await page.locator(`${sr} .sel-bar-count`).textContent())

  // ── 5c. Bulk select: shift-range, read, tag, stage unsave ──
  await page.locator(`${sr} .sel-bar-plain`, { hasText: 'Clear' }).click()
  const boxes = page.locator(`${sr} .post-select`)
  await boxes.nth(0).click()
  await boxes.nth(3).click({ modifiers: ['Shift'] })
  await page.waitForTimeout(200)
  check('shift-click selects a range',
    /4 selected/.test(await page.locator(`${sr} .sel-bar-count`).textContent()),
    await page.locator(`${sr} .sel-bar-count`).textContent())

  const selectedUrns = await page.evaluate(() =>
    Array.from(document.getElementById('savedplus-root').shadowRoot
      .querySelectorAll('article.post.is-selected')).map((el) => el.dataset.spPostId))

  const readBefore = new Set((await dbPosts()).filter((p) => p.isRead).map((p) => p.urn))
  await page.locator(`${sr} .sel-bar-btn`, { hasText: /^Read$/ }).click()
  await page.waitForTimeout(350)
  const readAfter = new Set((await dbPosts()).filter((p) => p.isRead).map((p) => p.urn))
  const newlyRead = [...readAfter].filter((u) => !readBefore.has(u))
  check('marking a selection read writes every one of them, and nothing else',
    selectedUrns.every((u) => readAfter.has(u)) &&
    newlyRead.every((u) => selectedUrns.includes(u)),
    `${readBefore.size} → ${readAfter.size} read; ${newlyRead.length} new, ${selectedUrns.length} selected`)

  // The cards just left the unread-only list; the selection must survive that.
  await page.locator(`${sr} .sel-bar-btn`, { hasText: /^Tag$/ }).click()
  await page.locator(`${sr} .sel-bar-tagwrap .tag-popover input`).fill('bulk')
  await page.locator(`${sr} .sel-bar-tagwrap .tag-popover-create`).click()
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')

  const bulkTag = (await dbTags()).find((t) => t.label === 'bulk')
  const bulkTagged = (await dbPosts()).filter((p) => bulkTag && p.tagIds.includes(bulkTag.id))
  check('bulk-tagging applies to every selected post even after they leave the view',
    !!bulkTag && bulkTagged.length === selectedUrns.length,
    `${bulkTagged.length} of ${selectedUrns.length} tagged`)

  page.once('dialog', (d) => d.accept())
  await page.locator(`${sr} .sel-bar-btn.is-warn`).click()
  await page.waitForTimeout(400)
  const staged = (await dbPosts()).filter((p) => p.pendingUnsave)
  check('bulk unsave stages the posts without touching LinkedIn',
    staged.length === selectedUrns.length && staged.every((p) => !p.archivedAt),
    `${staged.length} staged, ${staged.filter((p) => p.archivedAt).length} archived`)
  check('staging leaves select mode', await page.locator(`${sr} .sel-bar`).count() === 0)
  check('a banner reports what is staged',
    /staged to unsave/.test(await page.locator(`${sr} .sp-warn-pill`).textContent()))

  // ── 5d. Multi-tag AND/OR, untagged, author facet ───────────
  // Read posts are the interesting ones now, so drop the unread-only filter first.
  await page.locator(`${sr} .search-meta .filter-chip`).last().click()
  await page.waitForTimeout(250)

  const all = await dbPosts()
  const tags = await dbTags()
  const keepme = tags.find((t) => t.label === 'keepme')
  const bulk = tags.find((t) => t.label === 'bulk')
  const active = all.filter((p) => !p.archivedAt)

  await page.locator(`${sr} .tag-row`, { hasText: 'keepme' }).click()
  await page.locator(`${sr} .tag-row`, { hasText: /^bulk/ }).click()
  await page.waitForTimeout(300)
  const anyExpected = active.filter((p) =>
    p.tagIds.includes(keepme.id) || p.tagIds.includes(bulk.id)).length
  check('two tags in "any" mode show the union',
    (await cardIds()).length === anyExpected,
    `${(await cardIds()).length} shown, expected ${anyExpected}`)

  check('the any/all switch appears once two tags are picked',
    await page.locator(`${sr} .tag-mode`).count() === 1)
  await page.locator(`${sr} .tag-mode .set-seg-btn`, { hasText: 'All' }).click()
  await page.waitForTimeout(300)
  const allExpected = active.filter((p) =>
    p.tagIds.includes(keepme.id) && p.tagIds.includes(bulk.id)).length
  check('two tags in "all" mode show the intersection',
    (await cardIds()).length === allExpected,
    `${(await cardIds()).length} shown, expected ${allExpected}`)

  await page.locator(`${sr} .tag-row`, { hasText: 'Untagged' }).click()
  await page.waitForTimeout(300)
  const untaggedExpected = active.filter((p) => p.tagIds.length === 0).length
  check('the untagged view shows posts with no tags at all',
    (await cardIds()).length === untaggedExpected,
    `${(await cardIds()).length} shown, expected ${untaggedExpected}`)
  check('picking untagged drops the tag chips',
    await page.locator(`${sr} .search-meta .filter-chip`).filter({ hasText: 'keepme' }).count() === 0)

  const authorPanel = page.locator(`${sr} .tags-panel`).filter({ hasText: 'Authors' })
  const authorRow = authorPanel.locator('.tag-row').first()
  const authorName = (await authorRow.locator('.tag-row-label').textContent()).trim()
  await authorRow.click()
  await page.waitForTimeout(300)
  const authorExpected = active.filter((p) => p.author === authorName && p.tagIds.length === 0).length
  check('the author facet filters, and stacks with the tag filter',
    (await cardIds()).length === authorExpected,
    `${authorName}: ${(await cardIds()).length} shown, expected ${authorExpected}`)

  await page.locator(`${sr} .search-clear-all`).click()
  await page.waitForTimeout(300)
  check('clear all removes every chip',
    await page.locator(`${sr} .search-meta .filter-chip`).count() === 1,
    'only the unread/all toggle should remain')

  // ── 5e. Saved views ───────────────────────────────────────
  await page.locator(`${sr} .tag-row`, { hasText: /^bulk/ }).click()
  await page.waitForTimeout(200)
  const viewsPanel = page.locator(`${sr} .tags-panel`).filter({ hasText: 'Views' })
  await viewsPanel.locator('.tags-panel-hd-add').click()
  await viewsPanel.locator('.tag-create-form input').fill('Bulk stuff')
  await viewsPanel.locator('.tag-create-form-actions button').last().click()
  await page.waitForTimeout(350)
  check('a view is saved and listed',
    await viewsPanel.locator('.tag-row', { hasText: 'Bulk stuff' }).count() === 1)
  check('the view is persisted where a backup will carry it',
    (await dbMeta('savedViews'))?.[0]?.name === 'Bulk stuff',
    JSON.stringify(await dbMeta('savedViews'))?.slice(0, 120))

  const withView = (await cardIds()).length
  await page.locator(`${sr} .search-meta .filter-chip .filter-chip-x`).first().click()
  await page.waitForTimeout(250)
  check('the filter can be cleared away from the view',
    await page.locator(`${sr} .search-meta .filter-chip`).filter({ hasText: /^bulk/ }).count() === 0)
  await viewsPanel.locator('.tag-row', { hasText: 'Bulk stuff' }).click()
  await page.waitForTimeout(350)
  check('applying a saved view restores its filter',
    (await cardIds()).length === withView,
    `${(await cardIds()).length} shown, expected ${withView}`)

  await page.locator(`${sr} .search-meta .filter-chip .filter-chip-x`).first().click()
  await page.waitForTimeout(250)

  // ── 5f. Tag management: rename, recolour, reorder, merge ───
  const bulkRow = page.locator(`${sr} .tag-row`, { hasText: /^bulk/ })
  await bulkRow.hover()
  await bulkRow.locator('.tag-row-icon').click()
  await page.locator(`${sr} .tag-editor-name`).fill('bulk-renamed')
  await page.locator(`${sr} .tag-editor-save`).click()
  await page.waitForTimeout(350)
  const renamed = (await dbTags()).find((t) => t.id === bulk.id)
  check('renaming a tag rewrites the tag, not every post',
    renamed?.label === 'bulk-renamed' && renamed?.labelKey === 'bulk-renamed',
    `label=${renamed?.label}`)
  check('the renamed tag is not duplicated', (await dbTags()).length === tags.length)

  const renamedRow = page.locator(`${sr} .tag-row`, { hasText: 'bulk-renamed' })
  await renamedRow.hover()
  await renamedRow.locator('.tag-row-icon').click()
  await page.locator(`${sr} .tag-editor-row .tag-create-form-swatch`).nth(4).click()
  await page.waitForTimeout(250)
  await page.locator(`${sr} .tag-editor-btn`).nth(1).click()  // move down
  await page.waitForTimeout(300)
  const recoloured = (await dbTags()).find((t) => t.id === bulk.id)
  check('recolouring a tag persists', recoloured?.paletteIdx === 4, `paletteIdx=${recoloured?.paletteIdx}`)
  const ordered = (await dbTags()).slice().sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
  check('reordering writes an explicit order for every tag',
    (await dbTags()).every((t) => typeof t.order === 'number'),
    ordered.map((t) => `${t.label}:${t.order}`).join(' '))

  const beforeMerge = await dbPosts()
  const expectKeepme = beforeMerge.filter((p) =>
    p.tagIds.includes(bulk.id) || p.tagIds.includes(keepme.id)).length
  page.once('dialog', (d) => d.accept())
  await page.locator(`${sr} .tag-editor-merge select`).selectOption({ label: 'keepme' })
  await page.waitForTimeout(500)
  const afterMerge = await dbPosts()
  check('merging a tag moves its posts and deletes it',
    !(await dbTags()).some((t) => t.id === bulk.id) &&
    afterMerge.filter((p) => p.tagIds.includes(keepme.id)).length === expectKeepme,
    `${afterMerge.filter((p) => p.tagIds.includes(keepme.id)).length} carry keepme, expected ${expectKeepme}`)
  check('merging a tag removes it from every post',
    !afterMerge.some((p) => p.tagIds.includes(bulk.id)))
  check('merging a tag deletes no posts', afterMerge.length === beforeMerge.length)

  // ── 5g. Cleanup: duplicates and unavailable posts ─────────
  // Both conditions are made in storage rather than pretended at in the UI: a duplicate is
  // the same author and body under a second URN, and a dead post is what LinkedIn leaves
  // behind. The copy deliberately carries no tags or notes, so the row with the user's data
  // is unambiguously the one that must survive.
  const injected = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const rows = await new Promise((res, rej) => {
      const r = db.transaction('posts').objectStore('posts').getAll()
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const src = rows.find((p) => !p.archivedAt && p.body.length > 120 && p.tagIds.length > 0)
      ?? rows.find((p) => !p.archivedAt && p.body.length > 120)
    const make = (suffix, over) => {
      const urn = `urn:li:activity:900000000000000000${suffix}`
      return {
        ...src, urn, id: urn, tagIds: [], notes: undefined, isRead: false,
        archivedAt: undefined, duplicateOf: undefined, deletedOnLinkedIn: false,
        pendingUnsave: undefined, unsaveError: undefined, ...over,
      }
    }
    const copy = make('1', { savedOrder: src.savedOrder - 100000 })
    const dead = make('2', {
      body: 'This post is no longer available.',
      searchBlob: 'this post is no longer available.',
    })
    // A staged post that isn't in LinkedIn's list at all — the failure path for the runner.
    const ghost = make('3', {
      body: 'Ghost row, not in the rendered list.',
      searchBlob: 'ghost row, not in the rendered list.',
      pendingUnsave: Date.now(),
    })
    const tx = db.transaction('posts', 'readwrite')
    for (const row of [copy, dead, ghost]) tx.objectStore('posts').put(row)
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error) })
    db.close()
    return { src: src.urn, copy: copy.urn, dead: dead.urn, ghost: ghost.urn }
  })

  await page.locator(`${sr} .posts-cleanup`).click()
  await page.locator(`${sr} .set-panel`).waitFor({ timeout: 5000 })
  await page.locator(`${sr} .clean-btn`, { hasText: /Re-check now|Checking/ }).click()
  await page.waitForTimeout(900)
  const flagged = await dbPosts()
  check('the hygiene pass flags a post LinkedIn no longer shows',
    flagged.find((p) => p.urn === injected.dead)?.deletedOnLinkedIn === true)
  check('the hygiene pass flags the copy, not the row with the user data',
    flagged.find((p) => p.urn === injected.copy)?.duplicateOf === injected.src &&
    !flagged.find((p) => p.urn === injected.src)?.duplicateOf,
    `copy.duplicateOf=${flagged.find((p) => p.urn === injected.copy)?.duplicateOf}`)

  await page.locator(`${sr} .clean-btn`, { hasText: 'Review 1' }).nth(1).click()
  await page.waitForTimeout(400)
  const dupeScope = await cardIds()
  check('the duplicates view lists the copy',
    dupeScope.length === 1 && dupeScope[0] === injected.copy,
    `${dupeScope.length} shown`)

  await page.locator(`${sr} .posts-cleanup`).click()
  page.once('dialog', (d) => d.accept())
  await page.locator(`${sr} .clean-btn`, { hasText: 'Merge' }).click()
  await page.waitForTimeout(700)
  const merged = await dbPosts()
  check('merging duplicates removes the copy and keeps the original',
    !merged.some((p) => p.urn === injected.copy) && merged.some((p) => p.urn === injected.src),
    `copy gone=${!merged.some((p) => p.urn === injected.copy)}`)
  check('the surviving row keeps its tags',
    (merged.find((p) => p.urn === injected.src)?.tagIds.length ?? 0) ===
    (flagged.find((p) => p.urn === injected.src)?.tagIds.length ?? -1))

  page.once('dialog', (d) => d.accept())
  await page.locator(`${sr} .clean-btn.is-warn`).first().click()
  await page.waitForTimeout(700)
  check('deleting unavailable posts removes exactly those rows',
    !(await dbPosts()).some((p) => p.urn === injected.dead) &&
    (await dbPosts()).length === merged.length - 1,
    `${(await dbPosts()).length} rows left`)
  await page.locator(`${sr} .set-close`).click()
  await page.waitForTimeout(200)

  // ── 5h. Unsave on LinkedIn: the apply run ─────────────────
  const targets = (await dbPosts()).filter((p) => p.pendingUnsave && !p.archivedAt)
  const inList = await page.evaluate(() =>
    Array.from(document.querySelectorAll('ul[role="list"] > li'))
      .map((li) => (li.outerHTML.match(/urn:li:activity:\d+/) ?? [])[0]))
  const reachable = targets.filter((p) => inList.includes(p.urn))
  check('the run has both reachable and unreachable targets',
    reachable.length > 0 && reachable.length < targets.length,
    `${reachable.length} of ${targets.length} rendered in LinkedIn's list`)

  await page.locator(`${sr} .sp-warn-pill-btn`, { hasText: 'Apply on LinkedIn' }).click()
  await page.locator(`${sr} .onboard-card`).waitFor({ timeout: 5000 })
  check('applying asks first', /Unsave \d+ posts? on LinkedIn\?/.test(
    await page.locator(`${sr} .onboard-title`).textContent()))

  await page.locator(`${sr} .onboard-btn-primary`).click()
  await page.waitForFunction(
    () => /unsaved/.test(document.getElementById('savedplus-root')?.shadowRoot
      ?.querySelector('.onboard-title')?.textContent ?? ''),
    null, { timeout: 120_000 },
  )
  const summary = await page.locator(`${sr} .onboard-title`).textContent()
  check('the run reports what it did and did not do',
    summary.includes(`${reachable.length} unsaved`) &&
    summary.includes(`${targets.length - reachable.length} not`),
    summary)

  const clicked = await page.evaluate(() => window.__spUnsavedUrns ?? [])
  check('it clicked LinkedIn\'s own unsave item, once per post',
    clicked.length === reachable.length &&
    reachable.every((p) => clicked.includes(p.urn)),
    `${clicked.length} native unsaves`)

  const afterRun = await dbPosts()
  const confirmedRows = reachable.map((p) => afterRun.find((r) => r.urn === p.urn))
  check('confirmed posts are archived, not deleted, and keep their tags',
    confirmedRows.every((r) => r && r.archivedAt && !r.pendingUnsave) &&
    confirmedRows.every((r, i) => r.tagIds.length === reachable[i].tagIds.length),
    confirmedRows.map((r) => `${r?.archivedAt ? 'archived' : 'live'}/${r?.tagIds.length}tags`).join(' '))
  const ghostRow = afterRun.find((p) => p.urn === injected.ghost)
  check('a post it could not confirm stays staged and stays saved',
    !!ghostRow?.pendingUnsave && !ghostRow?.archivedAt && !!ghostRow?.unsaveError,
    `pending=${!!ghostRow?.pendingUnsave} archived=${!!ghostRow?.archivedAt} reason=${ghostRow?.unsaveError}`)
  check('the archived posts drop out of the list',
    !(await cardIds()).some((id) => reachable.some((p) => p.urn === id)))

  await page.locator(`${sr} .onboard-btn-primary`).click()   // Done
  await page.waitForTimeout(300)

  // Leave a clean slate for the SPA-navigation check below.
  await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('savedplus'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    const store = db.transaction('posts', 'readwrite').objectStore('posts')
    const rows = await new Promise((res, rej) => {
      const r = store.getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    for (const row of rows) {
      if (row.pendingUnsave) store.put({ ...row, pendingUnsave: undefined, unsaveError: undefined })
    }
    db.close()
  })
}

// ── 5b. Every action must be reachable without a mouse ───────
//
// Guards the fix for a real regression class: these surfaces were `role="button"` divs and
// spans with no tabIndex, so they announced as buttons and could not be focused or
// activated from the keyboard. Two of them nested one `role="button"` inside another, which
// hides the inner control from assistive tech entirely (a button's contents are
// presentational). Asserting on tag names rather than on behaviour is deliberate — it is the
// structure that regresses when someone reaches for a div again.
{
  const sr = '#savedplus-root'
  await page.goto(SAVED, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.sp-shell') != null,
    null, { timeout: 15_000 },
  )

  // Section 5 leaves filters and read marks behind, and those persist in prefs across a
  // navigation — so start from a stated position rather than whatever it happened to end on.
  await page.locator(`${sr} .tags-panel .tag-row-main`).first().click()   // "All saved"
  const unreadChip = page.locator(`${sr} .search-meta button.filter-chip[aria-pressed="true"]`)
  if (await unreadChip.count() > 0) await unreadChip.click()
  await page.waitForTimeout(300)

  // Give one card a tag and a note, so the chip and note surfaces actually render.
  // `.post-actions` is opacity:0 until the card is hovered, hence the hover before each click.
  await page.evaluate(() => window.scrollTo(0, 0))
  const firstCard = page.locator(`${sr} article.post`).first()
  await firstCard.scrollIntoViewIfNeeded()
  await firstCard.hover()
  await firstCard.locator('.post-action').nth(1).click()          // open the tag popover
  await page.locator(`${sr} .tag-popover-search`).fill('a11y-probe')
  await page.locator(`${sr} .tag-popover-create`).click()
  await page.keyboard.press('Escape')
  await firstCard.hover()
  await firstCard.locator('.post-action').nth(2).click()          // open the note editor
  await page.locator(`${sr} .post-note-edit textarea`).fill('a11y probe note')
  await page.locator(`${sr} .post-note-btn.is-primary`).click()
  await page.waitForTimeout(350)

  // Each entry: a selector, and what it has to be for a keyboard to reach it.
  const surfaces = [
    ['.post-tag-main', 'card tag chip — filter by tag'],
    ['.post-tag-x', 'card tag chip — remove tag'],
    ['.post-note', 'card note — open the editor'],
    ['.tags-panel .tag-row-main', 'tag row — filter'],
    ['.tags-panel .tag-row-icon', 'tag row — edit'],
    ['.see-more', 'body expander'],
  ]

  const tagNames = await page.evaluate((specs) => {
    const root = document.getElementById('savedplus-root').shadowRoot
    return specs.map(([sel]) => {
      const el = root.querySelector(sel)
      return el ? el.tagName : 'MISSING'
    })
  }, surfaces)

  for (let i = 0; i < surfaces.length; i++) {
    const [, label] = surfaces[i]
    check(`keyboard-reachable: ${label}`, tagNames[i] === 'BUTTON', tagNames[i])
  }

  // No interactive element may contain another — the ARIA violation that made the inner one
  // invisible. Covers both real buttons and anything still claiming the role.
  const nested = await page.evaluate(() => {
    const root = document.getElementById('savedplus-root').shadowRoot
    const sel = 'button, [role="button"], a[href]'
    return Array.from(root.querySelectorAll(sel))
      .filter((el) => el.querySelector(sel) !== null)
      .map((el) => `${el.tagName}.${el.className}`.slice(0, 60))
  })
  check('no interactive element nests another', nested.length === 0, nested.slice(0, 3).join(' | '))

  // The keyboard cursor has to be visible, or tabbing is a guessing game — the shell had no
  // focus style at all before these became buttons.
  //
  // Asserting the ring is *ours* rather than just "some outline exists": Chrome draws its own
  // default ring, whose computed width is non-zero, so a width check alone would pass just as
  // happily with our stylesheet deleted. The accent colour is the thing only our rule sets.
  // A real Tab first. `:focus-visible` keys off the last input modality, so after the clicks
  // above a scripted .focus() does *not* match it — Chrome draws its own default ring instead
  // and every measurement below reports that. An earlier version of this check missed the
  // distinction and passed on the UA default.
  await page.keyboard.press('Tab')
  const ring = await page.evaluate(() => {
    const root = document.getElementById('savedplus-root').shadowRoot
    const btn = root.querySelector('.tags-panel .tag-row-main')
    btn.focus()
    const s = getComputedStyle(btn)
    const probe = document.createElement('span')
    probe.style.color = getComputedStyle(root.host).getPropertyValue('--accent').trim()
    root.appendChild(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return {
      focusVisible: btn.matches(':focus-visible'),
      style: s.outlineStyle, color: s.outlineColor, accent, shadow: s.boxShadow,
    }
  })
  check(
    'focus is visible, in the accent colour',
    ring.focusVisible && ring.style === 'solid' && ring.color === ring.accent,
    `:focus-visible=${ring.focusVisible} ${ring.style} ${ring.color} vs accent ${ring.accent}`,
  )

  // Inside a card an outline is never painted — content-visibility: auto implies paint
  // containment — so those focus rings have to be inset shadows instead.
  const cardRing = await page.evaluate(() => {
    const root = document.getElementById('savedplus-root').shadowRoot
    const btn = root.querySelector('.post .post-tag-main')
    btn.focus()
    const s = getComputedStyle(btn)
    return {
      focusVisible: btn.matches(':focus-visible'),
      outline: s.outlineWidth, shadow: s.boxShadow,
    }
  })
  check(
    'focus inside a card uses an inset shadow, not a clipped outline',
    cardRing.focusVisible && cardRing.shadow.includes('inset') && parseFloat(cardRing.outline) === 0,
    `:focus-visible=${cardRing.focusVisible} outline ${cardRing.outline}, ` +
    `shadow ${cardRing.shadow.includes('inset') ? 'inset' : cardRing.shadow}`,
  )

  // Clean up so later sections see the library they expect.
  await page.locator(`${sr} .post-tag-x`).first().click()
}

// ── 4. SPA navigation must not force a reload ────────────────
{
  let reloaded = false
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) reloaded = true })
  await page.goto(FEED, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(500)
  reloaded = false
  const navsBefore = await page.evaluate(() => performance.getEntriesByType('navigation').length)
  await page.evaluate(() => history.pushState({}, '', '/my-items/saved-posts/'))
  await page.waitForFunction(
    () => {
      const sr = document.getElementById('savedplus-root')?.shadowRoot
      return sr?.querySelector('.sp-shell') != null && sr.querySelector('[data-sp-skeleton]') == null
    },
    null, { timeout: 15_000 },
  )
  const navsAfter = await page.evaluate(() => performance.getEntriesByType('navigation').length)
  check(
    'SPA navigation shows the shell without a page reload',
    navsAfter === navsBefore,
    `navigation entries ${navsBefore} → ${navsAfter}`,
  )

}

// ── 4b. …and must survive however the router tears the old route down ──
//
// The pushState above is only half of what LinkedIn's router does; it then swaps <main> for
// the new route's. Three shapes, all of which happen in the wild, and each of which broke
// the shell in its own way:
//
//  - remove + append   the host goes with the old <main>; a remount that reuses the React
//                      root renders into the detached container and comes back empty.
//  - hide + append     the host is left behind in a display:none <main>. It still exists,
//                      so "is there a host?" says everything is fine while the user sees
//                      nothing at all.
//  - insert ahead      same, and now querySelector('main') answers with the dead route.
//
// Every one of them looked identical from the outside: the extension "didn't load" until a
// page refresh. So these assert the shell is *visible*, not merely present.
{
  const SAVED_MAIN =
    '<div class="ember-view"></div>' +
    '<aside class="workflow__left-rail">My items</aside>' +
    '<section class="grid__col--lg-12"><h1>Saved posts</h1></section>' +
    '<aside class="ads">ad</aside>'

  const PATTERNS = [
    ['removing the old <main> and appending the new one', (html) => {
      document.querySelector('main')?.remove()
      const m = document.createElement('main')
      m.innerHTML = html
      document.body.appendChild(m)
    }],
    ['hiding the old <main> and appending the new one', (html) => {
      const old = document.querySelector('main')
      if (old) old.style.display = 'none'
      const m = document.createElement('main')
      m.innerHTML = html
      document.body.appendChild(m)
    }],
    ['inserting the new <main> ahead of the old one', (html) => {
      const old = document.querySelector('main')
      const m = document.createElement('main')
      m.innerHTML = html
      old?.parentElement?.insertBefore(m, old)
      if (old) old.style.display = 'none'
    }],
  ]

  for (const [shape, patch] of PATTERNS) {
    const p = await ctx.newPage()
    await serve(p)
    await p.goto(FEED, { waitUntil: 'domcontentloaded' })
    await p.waitForTimeout(500)
    await p.evaluate(() => history.pushState({}, '', '/my-items/saved-posts/'))
    await p.waitForFunction(
      () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.sp-shell') != null,
      null, { timeout: 15_000 },
    )

    await p.evaluate(patch, SAVED_MAIN)

    // Visible, and still visible a moment later: a remount can flash a skeleton first, and
    // a stranded host keeps a perfectly good shell inside a hidden subtree.
    const visibleShell = () => p.evaluate(() => {
      const host = document.getElementById('savedplus-root')
      return host?.shadowRoot?.querySelector('.sp-shell') != null && host.getClientRects().length > 0
    })
    let recovered = false
    try {
      await p.waitForFunction(() => {
        const host = document.getElementById('savedplus-root')
        return host?.shadowRoot?.querySelector('.sp-shell') != null && host.getClientRects().length > 0
      }, null, { timeout: 15_000 })
      await p.waitForTimeout(1000)
      recovered = await visibleShell()
    } catch { /* recovered stays false */ }
    check(`the shell stays visible when the router navigates by ${shape}`, recovered)
    await p.close()
  }
}

// ── 4c. …and must follow LinkedIn into its interop frame ──
//
// The shapes above all assume LinkedIn re-renders the route in place. Coming from inside
// the app it does something else entirely: it pushes the URL, hides the route the user was
// on, and loads the *real* saved-posts document into a full-viewport same-origin iframe at
// /preload/. The top document is left a husk holding exactly one <main>, hidden.
//
// That single hidden <main> is what made this so hard to see from the outside: pickMain()
// used to hand it back (only one candidate, so the laid-out filter never ran), the shell
// mounted inside it, and then rendered, painted and completed a sync at zero width. Every
// health check said the extension was up. The user saw LinkedIn's own list.
{
  const p = await ctx.newPage()
  await serve(p)
  await p.goto(FEED, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(500)

  await p.evaluate(() => {
    history.pushState({}, '', '/my-items/saved-posts/')
    const husk = document.querySelector('main')
    if (husk) husk.style.display = 'none'
    const f = document.createElement('iframe')
    f.src = '/preload/?_bprMode=vanilla'
    f.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:500'
    document.body.appendChild(f)
  })

  const shellInFrame = () => p.evaluate(() => {
    const d = document.querySelector('iframe[src*="/preload/"]')?.contentDocument
    const host = d?.getElementById('savedplus-root')
    return host?.shadowRoot?.querySelector('.sp-shell') != null && host.getClientRects().length > 0
  })

  let mounted = false
  try {
    await p.waitForFunction(() => {
      const d = document.querySelector('iframe[src*="/preload/"]')?.contentDocument
      const host = d?.getElementById('savedplus-root')
      return host?.shadowRoot?.querySelector('.sp-shell') != null && host.getClientRects().length > 0
    }, null, { timeout: 20_000 })
    await p.waitForTimeout(1000)
    mounted = await shellInFrame()
  } catch { /* mounted stays false */ }
  check('the shell follows LinkedIn into its interop frame', mounted)

  // And the husk must let go of it, or the same posts get synced twice over each other.
  const topHost = await p.evaluate(() => {
    const host = document.getElementById('savedplus-root')
    return host === null ? 'none' : `present rects=${host.getClientRects().length}`
  })
  check('the husk top document does not also hold a shell', topHost === 'none', topHost)

  await p.close()
}

// ── 4d. …and must not settle for being invisible if it can't ──
//
// Same husk, but with an interop frame we don't recognise — which is what a rename of
// /preload/ on LinkedIn's side would look like. Nothing can be mounted in that state, and
// the point is that the shell doesn't sit there hidden pretending otherwise: an entombed
// host reads as healthy to every check that only asks whether a host exists.
{
  const p = await ctx.newPage()
  await serve(p)
  await p.goto(FEED, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(500)
  await p.evaluate(() => history.pushState({}, '', '/my-items/saved-posts/'))
  await p.waitForFunction(
    () => document.getElementById('savedplus-root')?.shadowRoot?.querySelector('.sp-shell') != null,
    null, { timeout: 15_000 },
  )

  await p.evaluate(() => {
    const husk = document.querySelector('main')
    if (husk) husk.style.display = 'none'
    const f = document.createElement('iframe')
    f.src = '/some-other-interop-path/'
    f.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0'
    document.body.appendChild(f)
  })
  // Teardown lands on waitForLayout's outer deadline — it holds out for a <main> first.
  const hostState = () => p.evaluate(() => {
    const host = document.getElementById('savedplus-root')
    if (!host) return 'none'
    return host.checkVisibility() ? 'visible' : 'entombed'
  })
  let state = 'entombed'
  try {
    await p.waitForFunction(() => {
      const host = document.getElementById('savedplus-root')
      return !host || host.checkVisibility()
    }, null, { timeout: 12_000 })
    state = await hostState()
  } catch { /* state stays entombed */ }
  check('an unmountable shell is never left entombed in a hidden subtree', state !== 'entombed', state)
  await p.close()
}

const realErrors = consoleErrors.filter((e) => !/licdn|404|Failed to load resource/i.test(e))
check('no console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))

await ctx.close()
fs.rmSync(userDataDir, { recursive: true, force: true })

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
