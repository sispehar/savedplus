/**
 * Unsaving from SavedPlus — the "Apply on LinkedIn" run.
 *
 * Every other write in this extension lands in our own IndexedDB. This one reaches into
 * LinkedIn and removes something, so it's built to be the most conservative code here:
 *
 * - It's a **two-step**. The list marks `pendingUnsave` and nothing else; this runs only
 *   when the user explicitly asks it to, and it says exactly what it's about to do first.
 * - It **confirms before it believes itself**. A post is only reported unsaved once the
 *   card is gone, its control has flipped to "Save", or LinkedIn has said "unsaved" —
 *   see `cardStillSaved`. An unconfirmed click leaves the post pending with a reason, and
 *   nothing is archived on a guess.
 * - It **clicks what a person would click**, at a person's pace, one post at a time.
 * - Its selectors are **verified against live LinkedIn** (Aug 2026) and scoped to the card
 *   being worked on, so a miss surfaces as "couldn't find the unsave control" for that post
 *   rather than as a click on a different post's menu. See the unsave section of
 *   scraper/selectors.ts for the markup this walks.
 *
 * On the live list, a successful unsave removes the card from the DOM within about a second,
 * which is the confirmation `cardStillSaved` reads.
 *
 * One precondition this cannot check for itself: **LinkedIn's own section has to stay laid
 * out** while the run works. Its card menus are Ember-rendered on open, and in a
 * `display: none` subtree they never render at all — the trigger's class flips to
 * `--is-open` and the menu stays empty, so every post would fail with 'no-menu-item'.
 * `App.onOpenUnsaveRunner` covers this by marking the native column busy, which puts the
 * layout in `shell-syncing` (hidden with `visibility`, still laid out) for the run. Verified
 * both ways against live LinkedIn: laid-out-but-hidden renders the menu, display:none
 * doesn't.
 */

import * as S from './scraper/selectors'

const BETWEEN_POSTS_MIN_MS = 600
const BETWEEN_POSTS_JITTER_MS = 400
const MENU_OPEN_TIMEOUT_MS = 2000
const CONFIRM_TIMEOUT_MS = 5000
/** How many "Show more results" clicks we'll spend looking for one card. */
const MAX_LOAD_CLICKS = 40
const LOAD_WAIT_MS = 8000

export type UnsaveFailure = {
  urn: string
  reason: 'not-in-list' | 'no-control' | 'no-menu-item' | 'unconfirmed' | 'no-list'
  message: string
}

export type UnsaveProgress = {
  done: number
  failed: number
  total: number
  /** URN currently being worked on, for the progress line. */
  current?: string
}

export type UnsaveOutcome = {
  /** Confirmed gone from LinkedIn. Only these may be archived. */
  unsaved: string[]
  failed: UnsaveFailure[]
  aborted: boolean
}

const REASON_TEXT: Record<UnsaveFailure['reason'], string> = {
  'not-in-list': 'not found in your LinkedIn saved list',
  'no-control': 'no unsave control on the card',
  'no-menu-item': 'the card menu had no unsave item',
  unconfirmed: 'clicked, but LinkedIn never confirmed it',
  'no-list': 'the saved-posts list is not on this page',
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function waitFor<T>(
  probe: () => T | null,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T | null> {
  const first = probe()
  if (first) return first
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (signal?.aborted) return null
    await sleep(120)
    const hit = probe()
    if (hit) return hit
  }
  return null
}

/**
 * Find a card, loading more of the list if it isn't rendered yet.
 *
 * LinkedIn renders the saved list in pages, so a post the user marked three months of
 * scrolling ago simply isn't in the DOM. This walks the pager the same way the DOM sync
 * source does, and gives up rather than looping forever.
 */
async function locateCard(urn: string, signal?: AbortSignal): Promise<HTMLLIElement | null> {
  const direct = S.findCardByUrn(urn)
  if (direct) return direct

  const ul = S.getPostListUl()
  if (!ul) return null

  for (let click = 0; click < MAX_LOAD_CLICKS; click++) {
    if (signal?.aborted) return null
    const btn = S.getLoadMoreButton()
    if (!btn || btn.disabled || btn.offsetParent === null) return null

    const before = ul.children.length
    try {
      btn.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
    } catch { /* not fatal — the click below is what matters */ }
    btn.click()
    await waitFor(() => (ul.children.length > before ? true : null), LOAD_WAIT_MS, signal)

    const found = S.findCardByUrn(urn)
    if (found) return found
  }
  return null
}

/** Escape, so a menu we opened and couldn't use doesn't sit over the page afterwards. */
function dismissMenu(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  document.body.click()
}

async function unsaveOne(
  urn: string,
  signal?: AbortSignal,
): Promise<UnsaveFailure['reason'] | null> {
  const li = await locateCard(urn, signal)
  if (!li) return 'not-in-list'

  // Some cards carry the toggle directly; only fall back to the overflow menu if not.
  let control = S.getCardSaveControl(li, 'unsave')
  if (!control) {
    const trigger = S.getCardMenuTrigger(li)
    if (!trigger) return 'no-control'
    try {
      li.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
    } catch { /* not fatal */ }
    trigger.click()
    control = await waitFor(() => S.findCardMenuAction(li, 'unsave'), MENU_OPEN_TIMEOUT_MS, signal)
    if (!control) {
      dismissMenu()
      return 'no-menu-item'
    }
  }

  control.click()

  const confirmed = await waitFor(
    () => (S.cardStillSaved(li) ? null : true),
    CONFIRM_TIMEOUT_MS,
    signal,
  )
  if (!confirmed) return 'unconfirmed'
  return null
}

/**
 * Work through a list of URNs. Never throws: a run that goes wrong reports per-post
 * failures, because the caller's next move — archiving — must only cover what really went.
 */
export async function applyUnsaves(
  urns: string[],
  options: { onProgress?: (p: UnsaveProgress) => void; signal?: AbortSignal } = {},
): Promise<UnsaveOutcome> {
  const { onProgress, signal } = options
  const outcome: UnsaveOutcome = { unsaved: [], failed: [], aborted: false }
  const total = urns.length
  const report = (current?: string) =>
    onProgress?.({ done: outcome.unsaved.length, failed: outcome.failed.length, total, current })

  report()

  if (!S.pageLooksLikeSavedPosts()) {
    for (const urn of urns) {
      outcome.failed.push({ urn, reason: 'no-list', message: REASON_TEXT['no-list'] })
    }
    report()
    return outcome
  }

  for (const urn of urns) {
    if (signal?.aborted) { outcome.aborted = true; break }
    report(urn)
    let reason: UnsaveFailure['reason'] | null
    try {
      reason = await unsaveOne(urn, signal)
    } catch (err) {
      console.error('[SavedPlus/unsave]', urn, err)
      reason = 'unconfirmed'
    }
    if (reason) outcome.failed.push({ urn, reason, message: REASON_TEXT[reason] })
    else outcome.unsaved.push(urn)
    report(urn)
    await sleep(BETWEEN_POSTS_MIN_MS + Math.floor(Math.random() * BETWEEN_POSTS_JITTER_MS))
  }

  console.info(
    `[SavedPlus/unsave] ${outcome.unsaved.length} unsaved, ${outcome.failed.length} failed` +
    (outcome.aborted ? ' (cancelled)' : ''),
  )
  return outcome
}
