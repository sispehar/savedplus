/**
 * A synchronous boot hint.
 *
 * The authoritative state lives in IndexedDB, but reading it costs a round trip we can't
 * spend before the first paint: until we know whether the user is onboarded we can't
 * decide whether to take over LinkedIn's column (returning user) or stay invisible so the
 * scraper can see it (first run). Guessing wrong means a visible flash either way.
 *
 * localStorage on the linkedin.com origin is synchronous and shared with the content
 * script, so it can answer that question at mount time — before React renders anything.
 * It is a cache, never the source of truth: every value here is re-derived from IndexedDB
 * a few milliseconds later.
 */

const KEY = 'sp.boot.v1'

export type BootHint = {
  onboarded: boolean
  postCount: number
}

const EMPTY: BootHint = { onboarded: false, postCount: 0 }

export function readBootHint(): BootHint {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return EMPTY
    const parsed = JSON.parse(raw) as Partial<BootHint>
    return {
      onboarded: !!parsed.onboarded,
      postCount: typeof parsed.postCount === 'number' ? parsed.postCount : 0,
    }
  } catch {
    // Private mode, blocked storage, or corrupt JSON — fall back to the safe answer,
    // which is "not onboarded" (stay out of LinkedIn's way).
    return EMPTY
  }
}

export function writeBootHint(hint: BootHint): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(hint))
  } catch {
    // Non-fatal: we just lose the fast path on the next load.
  }
}
