/**
 * Capturing LinkedIn's own saved-items request.
 *
 * We never hardcode the endpoint. The `queryId` carries a build hash
 * (`voyagerSearchDashClusters.<hash>`) that rotates whenever LinkedIn ships, so a pinned
 * URL would be broken code with a countdown on it.
 *
 * Instead we read the request the page already made, out of the performance timeline. A
 * content script shares the document's timeline, and the buffer retains entries from
 * before we booted, so this works without patching fetch, without a MAIN-world script,
 * and without observing anything the page didn't do on its own.
 */

import { getMeta, setMeta } from '../db'

const TEMPLATE_KEY = 'apiTemplate'

/** LinkedIn's saved-items list is served by the search cluster query. */
const GRAPHQL_RE = /\/voyager\/api\/graphql\?/
const CLUSTER_QUERY_RE = /queryId=voyagerSearchDashClusters/i
/** Distinguishes the saved-posts variant from ordinary search, when the URL says so. */
const SAVED_HINT_RE = /MY_ITEMS|savedPostType|saved_posts/i

export type CapturedRequest = {
  url: string
  capturedAt: number
}

/** Scan the performance buffer for the saved-items request. Most recent wins. */
export function findSavedItemsRequest(): string | null {
  let entries: PerformanceEntry[]
  try {
    entries = performance.getEntriesByType('resource')
  } catch {
    return null
  }

  const candidates = entries
    .map((e) => e.name)
    .filter((url) => GRAPHQL_RE.test(url) && CLUSTER_QUERY_RE.test(url))

  if (candidates.length === 0) return null
  // Prefer one that explicitly names the saved-items intent; otherwise the newest cluster
  // query seen on this page, which — since we only look on /my-items/saved-posts/ — is it.
  const explicit = candidates.filter((url) => SAVED_HINT_RE.test(url))
  const pool = explicit.length > 0 ? explicit : candidates
  return pool[pool.length - 1]
}

export async function loadCapturedRequest(): Promise<CapturedRequest | null> {
  const stored = await getMeta<CapturedRequest>(TEMPLATE_KEY)
  return stored?.url ? stored : null
}

export async function storeCapturedRequest(url: string): Promise<CapturedRequest> {
  const captured: CapturedRequest = { url, capturedAt: Date.now() }
  await setMeta(TEMPLATE_KEY, captured)
  return captured
}

export async function forgetCapturedRequest(): Promise<void> {
  await setMeta(TEMPLATE_KEY, null)
}

/**
 * The freshest request template available: whatever this page just did, else what we
 * stored last time. Capturing also refreshes the stored copy, so the queryId keeps up
 * with LinkedIn's deploys on its own.
 */
export async function resolveRequestTemplate(): Promise<CapturedRequest | null> {
  const live = findSavedItemsRequest()
  if (live) return storeCapturedRequest(live)
  return loadCapturedRequest()
}

/**
 * LinkedIn's CSRF token is the JSESSIONID cookie value, quotes and all stripped. It's the
 * same thing the page's own JS reads before every voyager call.
 */
export function readCsrfToken(): string | null {
  const m = /JSESSIONID="?([^";]+)/.exec(document.cookie)
  return m ? m[1] : null
}

/**
 * Point a captured URL at a different offset.
 *
 * Variables use Rest.li's parenthesised encoding — `variables=(start:20,count:10,…)` — so
 * this is a targeted rewrite of the one field rather than a parse of the whole grammar.
 */
export function withPagination(url: string, start: number, count?: number): string {
  let next = url
  next = /[(,]start:\d+/.test(next)
    ? next.replace(/([(,])start:\d+/, `$1start:${start}`)
    : next.replace(/variables=\(/, `variables=(start:${start},`)

  if (count != null) {
    next = /[(,]count:\d+/.test(next)
      ? next.replace(/([(,])count:\d+/, `$1count:${count}`)
      : next.replace(/variables=\(/, `variables=(count:${count},`)
  }
  return next
}
