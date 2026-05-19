import { putPostsBulk } from '../db'
import type { StoredPost } from '../../types/models'
import type { IndexingEvent } from '../../types/indexing'
import { extractCard } from './extract'
import * as S from './selectors'

const CLICK_INTERVAL_MIN_MS = 700
const CLICK_INTERVAL_JITTER_MS = 400
const NEW_CARD_WAIT_MS = 8000
const FINAL_SETTLE_WAIT_MS = 2500
const MAX_STABLE_CLICKS = 5
const MAX_DURATION_MS = 10 * 60 * 1000

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function emit(bus: EventTarget, detail: IndexingEvent): void {
  bus.dispatchEvent(new CustomEvent<IndexingEvent>('indexing', { detail }))
}

type ScrapeResult = {
  posts: StoredPost[]
  fresh: StoredPost[] // new ones not yet seen this run
}

/** Extract all visible cards and dedupe against the seenUrns set. */
function harvestVisible(seenUrns: Set<string>, now: number): ScrapeResult {
  const lis = S.getAllCardLis()
  const posts: StoredPost[] = []
  const fresh: StoredPost[] = []
  for (const li of lis) {
    const post = extractCard(li, now)
    if (!post) continue
    posts.push(post)
    if (!seenUrns.has(post.urn)) {
      seenUrns.add(post.urn)
      fresh.push(post)
    }
  }
  return { posts, fresh }
}

/** Assign savedAt as a monotonic-descending sort key based on DOM rank during the scrape.
 *  fresh is in DOM order (top → bottom); top of LinkedIn list = most recently saved =
 *  highest savedAt. `baseRank` is the count of fresh posts already ranked in this run. */
function assignSavedAtByRank(fresh: StoredPost[], anchor: number, baseRank: number): void {
  for (let i = 0; i < fresh.length; i++) {
    fresh[i].savedAt = anchor - (baseRank + i)
  }
}

/** Wait until predicate returns true, the timeout fires, or AbortSignal triggers. */
async function waitFor(
  predicate: () => boolean,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<boolean> {
  if (predicate()) return true
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (signal?.aborted) return false
    await sleep(150)
    if (predicate()) return true
  }
  return false
}

/**
 * Run the first-time full index. Clicks "Show more results" in a loop, extracts every
 * new card, batches into IndexedDB. Emits progress events on `bus` so the UI can show
 * an onboarding overlay with live stage + count.
 *
 * Returns the total number of unique posts indexed (or throws on fatal error).
 */
export async function runFullIndex(bus: EventTarget, signal?: AbortSignal): Promise<number> {
  const log = (...args: unknown[]) => console.info('[SavedPlus/scrape]', ...args)
  emit(bus, { kind: 'start' })
  log('start')

  const ul = S.getPostListUl()
  if (!ul) {
    log('FAIL: no post-list <ul> found')
    emit(bus, { kind: 'error', message: 'Could not find post list container.' })
    throw new Error('post list missing')
  }

  const seenUrns = new Set<string>()
  const allFresh: StoredPost[] = []
  const start = Date.now()
  // Anchor for savedAt rank assignment. Fresh posts are encountered in DOM order
  // (top → bottom). We assign anchor, anchor-1, anchor-2, … so sort-by-savedAt-desc
  // reproduces LinkedIn's own save-time order.
  const savedAtAnchor = start

  // Initial pass on whatever's already rendered.
  emit(bus, { kind: 'progress', done: 0, stage: 'scan' })
  {
    const now = Date.now()
    const first = harvestVisible(seenUrns, now)
    log('initial harvest:', first.fresh.length, 'new of', first.posts.length, 'visible')
    if (first.fresh.length > 0) {
      assignSavedAtByRank(first.fresh, savedAtAnchor, allFresh.length)
      await putPostsBulk(first.fresh)
      allFresh.push(...first.fresh)
      emit(bus, { kind: 'progress', done: allFresh.length, stage: 'extract' })
    }
  }

  let stableClicks = 0
  let clickCount = 0

  while (Date.now() - start < MAX_DURATION_MS) {
    if (signal?.aborted) { log('aborted'); break }
    if (stableClicks >= MAX_STABLE_CLICKS) {
      log('stop: ', stableClicks, 'stable clicks in a row')
      break
    }

    const btn = S.getLoadMoreButton()
    if (!btn) {
      log('stop: load-more button not in DOM')
      break
    }
    if (btn.disabled) {
      log('stop: load-more button disabled')
      break
    }
    if (btn.offsetParent === null) {
      log('stop: load-more button not visible (offsetParent null)')
      break
    }

    const beforeCount = seenUrns.size
    const beforeChildren = ul.children.length
    // Bring the button into view so LinkedIn's intersection-observer-based lazy renderer
    // considers the new cards "in viewport" and actually renders their content.
    try { btn.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }) } catch { /* noop */ }
    try {
      btn.click()
      clickCount += 1
      log('click #' + clickCount, '(seen=' + beforeCount + ', children=' + beforeChildren + ')')
    } catch (e) {
      log('click threw:', e)
      break
    }

    // Wait for new cards to render (or timeout).
    const arrived = await waitFor(
      () => ul.children.length > beforeChildren,
      NEW_CARD_WAIT_MS,
      signal,
    )
    log('  after wait: children=' + ul.children.length, 'arrived=' + arrived)

    // Yield to let LinkedIn finish appending all cards in this batch.
    await sleep(CLICK_INTERVAL_MIN_MS + Math.floor(Math.random() * CLICK_INTERVAL_JITTER_MS))

    const now = Date.now()
    const round = harvestVisible(seenUrns, now)
    if (round.fresh.length > 0) {
      assignSavedAtByRank(round.fresh, savedAtAnchor, allFresh.length)
      await putPostsBulk(round.fresh)
      allFresh.push(...round.fresh)
      stableClicks = 0
      log('  +', round.fresh.length, 'new, total indexed:', allFresh.length)
      emit(bus, { kind: 'progress', done: allFresh.length, stage: 'extract' })
    } else {
      stableClicks += 1
      log('  no new cards this round (stableClicks=' + stableClicks + ')')
    }
  }

  // Final settle harvest: after we exit the loop (button gone, stable, or other reason),
  // give LinkedIn a moment to flush any final batch that was mid-flight, then sweep one
  // last time to catch posts that arrived after our last per-round wait.
  log('settling final batch…')
  await sleep(FINAL_SETTLE_WAIT_MS)
  {
    const now = Date.now()
    const final = harvestVisible(seenUrns, now)
    if (final.fresh.length > 0) {
      assignSavedAtByRank(final.fresh, savedAtAnchor, allFresh.length)
      await putPostsBulk(final.fresh)
      allFresh.push(...final.fresh)
      log('  final settle: +', final.fresh.length, 'late arrivals')
    }
  }

  emit(bus, { kind: 'progress', done: allFresh.length, stage: 'index' })
  emit(bus, { kind: 'done', total: allFresh.length })
  log('done. indexed', allFresh.length, 'new posts in', clickCount, 'clicks')

  if (clickCount === 0 && allFresh.length === 0) {
    emit(bus, { kind: 'error', message: 'No saved posts found.' })
  }

  return allFresh.length
}
