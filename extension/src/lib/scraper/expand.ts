/**
 * Batch-expand truncated post bodies before harvesting.
 *
 * LinkedIn clamps long posts to three lines behind a "see more" button. Clicking it
 * rewrites the paragraph asynchronously, so reading `textContent` on the next synchronous
 * line (as extractCard used to) captures the still-truncated text — which silently
 * degrades every later search over that post.
 *
 * We click every truncated card in one pass, then wait once for the batch to settle.
 * That's both correct and far cheaper than awaiting each card individually.
 */

import * as S from './selectors'

const SETTLE_POLL_MS = 50
const DEFAULT_TIMEOUT_MS = 800

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Click "see more" on every truncated card in `lis`, then wait until they've all expanded
 * or `timeoutMs` elapses. Returns the number of cards that actually expanded.
 *
 * Cards that fail to expand keep their truncated body — callers should mark those posts
 * as incomplete rather than treating the text as final.
 */
export async function expandTruncatedBodies(
  lis: HTMLElement[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<number> {
  const clicked: HTMLElement[] = []

  for (const li of lis) {
    if (!S.isBodyTruncated(li)) continue
    const btn = S.getSeeMoreButton(li)
    if (!btn) continue
    try {
      btn.click()
      clicked.push(li)
    } catch {
      // Some cards gate the handler; we keep the truncated body for those.
    }
  }

  if (clicked.length === 0) return 0

  const settled = () => clicked.every((li) => !S.isBodyTruncated(li))
  const start = Date.now()
  while (!settled() && Date.now() - start < timeoutMs) {
    if (signal?.aborted) break
    await sleep(SETTLE_POLL_MS)
  }

  return clicked.filter((li) => !S.isBodyTruncated(li)).length
}
