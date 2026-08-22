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
 *
 * Note that `start` alone does not move this endpoint — see `withCursor`. It is still sent,
 * because it's what LinkedIn echoes back in `paging` and it costs nothing to be right about.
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

// ── The pagination cursor ────────────────────────────────
//
// `start` is echoed back in `paging` but not honoured: a live sweep sending start:25 got the
// same 25 rows back as start:0, and reported "pagination is not advancing". What this query
// actually advances on is `metadata.paginationToken` from the previous response — an opaque
// base64 keyset cursor, `base64("<last-activity-urn>-<epoch ms>")`.
//
// Stripping it matters as much as setting it. `resolveRequestTemplate` captures whatever
// request the page made *most recently*, and the saved-posts page fetches more as the user
// scrolls — so the template is routinely a mid-list request that already carries a cursor.
// Reusing it verbatim for "page one" pinned the whole sweep to wherever the user happened to
// have scrolled to, which is the other half of the same bug.

/**
 * Cursor field names we know by name, in preference order.
 *
 * `paginationToken` is what the *response* calls it. The request-side name is not something
 * we can read off the response, so it isn't guessed twice: `cursorFieldOf` also detects the
 * field by the shape of its value, which means whatever LinkedIn's own scrolled request
 * carries is what we rewrite — even if this list is wrong.
 */
const CURSOR_NAMES = ['paginationToken', 'cursor'] as const

/** Values run to the next structural comma or closing paren; Rest.li reserves `,()`:` so a
 *  percent-encoded base64 value can't contain any of them. */
function cursorRe(name: string): RegExp {
  return new RegExp(`[(,]${name}:[^,)]*`)
}

/**
 * Does this value decode to a keyset cursor?
 *
 * The token is `base64("<last-activity-urn>-<epoch ms>")` — verified against a real capture,
 * where the timestamp sat 40 minutes after that post's publication, i.e. it's the save time.
 * That is a specific enough signature to identify the field without knowing its name.
 */
function looksLikeCursorValue(raw: string): boolean {
  if (raw.length < 16) return false
  try {
    return /urn:li:\w+:\d+-\d{10,}/.test(atob(decodeURIComponent(raw)))
  } catch {
    return false
  }
}

/**
 * The cursor field the captured request carries, if it carries one.
 *
 * By name first — cheap, and the ordinary case. Then by value shape, so a LinkedIn deploy
 * that renames the field is a non-event rather than a silent regression to start-only
 * pagination. Returns null when the template has no cursor at all, which is the normal state
 * of a first-page request.
 */
export function cursorFieldOf(url: string): string | null {
  const known = CURSOR_NAMES.find((name) => cursorRe(name).test(url))
  if (known) return known

  const vars = /variables=\(([^&]*)\)/.exec(url)?.[1]
  if (!vars) return null
  for (const [, name, value] of vars.matchAll(/([A-Za-z]\w*):([^,()]+)/g)) {
    if (looksLikeCursorValue(value)) return name
  }
  return null
}

/** Remove a field wherever it sits, without leaving a dangling comma behind. */
function stripField(url: string, name: string): string {
  return url
    // First of several: take the trailing comma with it.
    .replace(new RegExp(`(\\()${name}:[^,)]*,`), '$1')
    // Middle or last: take the leading comma with it.
    .replace(new RegExp(`,${name}:[^,)]*`), '')
    // The only field.
    .replace(new RegExp(`(\\()${name}:[^,)]*(\\))`), '$1$2')
}

/**
 * Set the cursor on a captured URL, or strip it when `token` is null.
 *
 * Always call this before issuing a request built from the template — with the real cursor
 * for page two onwards, and with null for page one, so a mid-list capture can't decide where
 * the sweep begins.
 */
export function withCursor(url: string, token: string | null): string {
  const existing = cursorFieldOf(url)
  if (token == null) return existing ? stripField(url, existing) : url

  // encodeURIComponent is exactly right for base64: it escapes `+`, `/` and `=`, all three of
  // which the query-string parser would otherwise reinterpret ( `+` as a space, worst of all).
  const encoded = encodeURIComponent(token)
  const name = existing ?? CURSOR_NAMES[0]
  return existing
    ? url.replace(cursorRe(existing), (m) => `${m[0]}${name}:${encoded}`)
    : url.replace(/variables=\(/, `variables=(${name}:${encoded},`)
}
