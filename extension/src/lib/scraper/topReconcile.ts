import { putPostsBulk } from '../db'
import { extractCard } from './extract'
import type { StoredPost } from '../../types/models'
import * as S from './selectors'

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function harvestOnce(knownUrns: Set<string>): StoredPost[] {
  const lis = S.getAllCardLis()
  if (lis.length === 0) return []
  const now = Date.now()
  const fresh: StoredPost[] = []
  for (const li of lis) {
    const post = extractCard(li, now)
    if (!post) continue
    if (knownUrns.has(post.urn)) continue
    knownUrns.add(post.urn)
    fresh.push(post)
  }
  return fresh
}

/**
 * Lightweight subsequent-visit reconcile. LinkedIn often hasn't finished rendering
 * its saved-posts list when our content script runs at document_idle (it fetches
 * the fresh list shortly after). So we harvest multiple times with backoff to catch
 * posts that arrive in the DOM during the first ~3 seconds.
 *
 * `topSavedAt` is the highest savedAt among already-stored posts. Newly-found cards
 * (they appear at the top of LinkedIn's list — most recently saved) get savedAt values
 * strictly above `topSavedAt`, in DOM order, so they sort above the existing index.
 *
 * Returns the list of newly-stored posts.
 */
export async function reconcileVisible(
  knownUrns: Set<string>,
  topSavedAt: number,
): Promise<StoredPost[]> {
  const allFresh: StoredPost[] = []

  // Initial sweep.
  allFresh.push(...harvestOnce(knownUrns))

  // Retry sweeps to catch cards that arrive after LinkedIn's fetch completes.
  for (const delay of [400, 1000, 2000]) {
    await sleep(delay)
    const round = harvestOnce(knownUrns)
    if (round.length > 0) allFresh.push(...round)
  }

  if (allFresh.length > 0) {
    // First fresh post (top of LinkedIn list) gets the highest savedAt; each
    // subsequent fresh post gets one less. All stay strictly above topSavedAt.
    const anchor = topSavedAt + allFresh.length
    for (let i = 0; i < allFresh.length; i++) {
      allFresh[i].savedAt = anchor - i
    }
    await putPostsBulk(allFresh)
    console.info('[SavedPlus/reconcile] picked up', allFresh.length, 'new posts')
  } else {
    console.info('[SavedPlus/reconcile] no new posts (visible cards:', S.getAllCardLis().length, ')')
  }
  return allFresh
}
