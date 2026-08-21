/**
 * Reads the saved-posts list by driving LinkedIn's own "Show more results" button.
 *
 * Slower than the API source and dependent on the page being rendered, but it works
 * against whatever LinkedIn actually shows and needs no undocumented endpoint — so it
 * stays as the fallback that always works.
 */

import { extractCard } from '../scraper/extract'
import { expandTruncatedBodies } from '../scraper/expand'
import * as S from '../scraper/selectors'
import type { StoredPost } from '../../types/models'
import type { SyncSource } from './types'

const CLICK_INTERVAL_MIN_MS = 700
const CLICK_INTERVAL_JITTER_MS = 400
const NEW_CARD_WAIT_MS = 8000
const FINAL_SETTLE_WAIT_MS = 2000
const MAX_STABLE_ROUNDS = 3
const MAX_DURATION_MS = 10 * 60 * 1000

/** Marks a card as already harvested this run. */
const SEEN_ATTR = 'data-sp-harvested'

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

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
 * Extract every card not yet harvested in this run.
 *
 * The marker matters for more than tidiness: the previous implementation re-extracted the
 * entire list on every round, so a 1000-post sweep re-parsed ~50,000 cards, each with a
 * dozen querySelector calls and — on the URN fallback path — a full outerHTML
 * serialization of the card.
 */
async function harvestUnseen(runId: string, signal?: AbortSignal): Promise<StoredPost[]> {
  const all = S.getAllCardLis()
  const fresh = all.filter((li) => li.getAttribute(SEEN_ATTR) !== runId)
  if (fresh.length === 0) return []

  await expandTruncatedBodies(fresh, 800, signal)

  const now = Date.now()
  const out: StoredPost[] = []
  for (const li of fresh) {
    li.setAttribute(SEEN_ATTR, runId)
    const post = extractCard(li, now)
    if (post) out.push(post)
  }
  return out
}

function clearMarkers(): void {
  for (const li of S.getAllCardLis()) li.removeAttribute(SEEN_ATTR)
}

export function createDomSource(): SyncSource {
  return {
    id: 'dom',
    label: 'page scrape',

    isAvailable() {
      return !!S.getPostListUl()
    },

    async *pages(signal?: AbortSignal) {
      const log = (...args: unknown[]) => console.info('[SavedPlus/sync:dom]', ...args)
      const ul = S.getPostListUl()
      if (!ul) throw new Error('Could not find LinkedIn’s saved-posts list on this page.')

      // Unique per run so a second sync in the same page re-harvests everything.
      const runId = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`
      const start = Date.now()

      try {
        const first = await harvestUnseen(runId, signal)
        log('initial page:', first.length, 'cards')
        if (first.length > 0) yield first

        let stableRounds = 0
        let clicks = 0

        while (Date.now() - start < MAX_DURATION_MS) {
          if (signal?.aborted) { log('aborted'); return }
          if (stableRounds >= MAX_STABLE_ROUNDS) { log('stop: no new cards'); break }

          const btn = S.getLoadMoreButton()
          if (!btn) { log('stop: no load-more button'); break }
          if (btn.disabled) { log('stop: load-more disabled'); break }
          if (btn.offsetParent === null) { log('stop: load-more not visible'); break }

          const before = ul.children.length
          // Bring the button into view so LinkedIn's intersection-observer-based lazy
          // renderer treats the incoming cards as on-screen and actually renders them.
          try { btn.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }) } catch { /* noop */ }
          try { btn.click(); clicks += 1 } catch (e) { log('click threw:', e); break }

          await waitFor(() => ul.children.length > before, NEW_CARD_WAIT_MS, signal)
          await sleep(CLICK_INTERVAL_MIN_MS + Math.floor(Math.random() * CLICK_INTERVAL_JITTER_MS))

          const page = await harvestUnseen(runId, signal)
          if (page.length > 0) {
            stableRounds = 0
            log(`click ${clicks}: +${page.length} cards`)
            yield page
          } else {
            stableRounds += 1
          }
        }

        // One last sweep for a batch that landed after the final wait.
        await sleep(FINAL_SETTLE_WAIT_MS)
        const tail = await harvestUnseen(runId, signal)
        if (tail.length > 0) {
          log('settle: +' + tail.length + ' late cards')
          yield tail
        }
      } finally {
        clearMarkers()
      }
    },
  }
}
