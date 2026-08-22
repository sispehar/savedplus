/**
 * Reads the saved-posts list by replaying LinkedIn's own request.
 *
 * Same endpoint, same session, same cookies as the page itself — just paginated by us
 * instead of by a click. In exchange for that we get the complete post body (the DOM only
 * ever exposes a three-line clamp), an exact page cursor, and a sweep measured in seconds
 * rather than minutes.
 *
 * It is also the fragile one: the response shape is undocumented and the queryId rotates
 * on every LinkedIn deploy. Everything here is written to fail loudly and early so the
 * engine can fall back to `domSource`, which always works.
 */

import { parseSavedItemsPage } from './parseApi'
import {
  cursorFieldOf, readCsrfToken, resolveRequestTemplate, withCursor, withPagination,
} from './apiCapture'
import type { StoredPost } from '../../types/models'
import type { SyncSource } from './types'

const PAGE_SIZE = 25
const MAX_PAGES = 400
/** Politeness gap between requests. LinkedIn's own UI is far burstier than this. */
const PAGE_DELAY_MS = 250

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Just the pagination arguments of a request, for logging.
 *
 * The rest of the URL carries a queryId and profile identifiers that have no business in a
 * console log. Two `start:` values showing up here is itself the diagnosis: `withPagination`
 * rewrites the first one it finds, and if LinkedIn nests another one it rewrites the wrong
 * one and every page comes back identical.
 */
function paginationOf(url: string): string {
  const parts = url.match(/[(,](?:start|count):\d+/g)?.map((s) => s.slice(1)) ?? []
  return parts.length > 0 ? parts.join(', ') : 'no start/count in the request'
}

function buildHeaders(csrf: string): HeadersInit {
  return {
    'csrf-token': csrf,
    // The normalized+json variant is what produces the flat `included[]` array the
    // parser expects; without it the response is deeply nested instead.
    accept: 'application/vnd.linkedin.normalized+json+2.1',
    'x-restli-protocol-version': '2.0.0',
  }
}

export type ApiProbe =
  | { ok: true; url: string; firstPage: StoredPost[]; cursor: string | null }
  | { ok: false; reason: string }

/**
 * One real request, to find out whether this route works at all right now.
 *
 * The engine uses this as a health gate: anything other than a page of parseable posts
 * means we don't touch the API for this sync.
 */
export async function probeApi(signal?: AbortSignal): Promise<ApiProbe> {
  const template = await resolveRequestTemplate()
  if (!template) return { ok: false, reason: 'no saved-items request seen on this page yet' }

  const csrf = readCsrfToken()
  if (!csrf) return { ok: false, reason: 'no JSESSIONID cookie (not signed in?)' }

  // Cursor stripped, not just start:0. The captured template is often a mid-list request —
  // the page fetches more as the user scrolls — and its cursor would otherwise decide where
  // "page one" begins.
  const url = withCursor(withPagination(template.url, 0, PAGE_SIZE), null)
  let res: Response
  try {
    res = await fetch(url, { credentials: 'include', headers: buildHeaders(csrf), signal })
  } catch (err) {
    return { ok: false, reason: `request failed: ${(err as Error).message}` }
  }
  if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` }

  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    return { ok: false, reason: 'response was not JSON' }
  }

  const page = parseSavedItemsPage(payload)
  if (page.posts.length === 0) {
    return { ok: false, reason: 'response contained no recognisable posts' }
  }
  return { ok: true, url: template.url, firstPage: page.posts, cursor: page.paginationToken ?? null }
}

export function createApiSource(): SyncSource {
  let probed: ApiProbe | null = null

  const source: SyncSource = {
    id: 'api',
    label: 'LinkedIn API',
    truncated: false,

    async isAvailable() {
      probed = await probeApi()
      if (!probed.ok) {
        console.info('[SavedPlus/sync:api] unavailable —', probed.reason)
      }
      return probed.ok
    },

    async *pages(signal?: AbortSignal) {
      const log = (...args: unknown[]) => console.info('[SavedPlus/sync:api]', ...args)
      source.truncated = false

      const probe = probed ?? (await probeApi(signal))
      if (!probe.ok) throw new Error(`API source unavailable: ${probe.reason}`)

      const csrf = readCsrfToken()
      if (!csrf) throw new Error('API source unavailable: no CSRF token')

      // The probe already paid for page one; don't fetch it twice.
      log(
        `page 1: ${probe.firstPage.length} posts` +
        (probe.cursor ? '' : ' (no pagination cursor in the response — falling back to start:)'),
      )
      yield probe.firstPage

      let start = probe.firstPage.length
      let lastCount = probe.firstPage.length
      // The cursor LinkedIn actually advances on. Null means the response carried none, and
      // all we can do is send `start` and hope this deploy honours it.
      let cursor = probe.cursor
      // Everything yielded so far, so we can tell a moving cursor from a stuck one.
      const seen = new Set(probe.firstPage.map((p) => p.urn))

      for (let pageNo = 2; pageNo <= MAX_PAGES; pageNo += 1) {
        if (signal?.aborted) return
        // A short page means we've reached the end of the list.
        if (lastCount < PAGE_SIZE) {
          log('end of list')
          return
        }

        await sleep(PAGE_DELAY_MS)
        // Both: `start` is what LinkedIn echoes back in `paging`, the cursor is what it
        // actually moves on. Sending the cursor as null strips whatever the captured
        // template came with, so a stale one can never pin the sweep in place.
        const url = withCursor(withPagination(probe.url, start, PAGE_SIZE), cursor)
        const res = await fetch(url, { credentials: 'include', headers: buildHeaders(csrf), signal })
        if (!res.ok) throw new Error(`API page ${pageNo} failed: HTTP ${res.status}`)

        const parsed = parseSavedItemsPage(await res.json())
        if (parsed.posts.length === 0) {
          log('empty page, stopping')
          return
        }

        /*
         * A page that repeats posts we have already seen, in full, means we aren't advancing.
         *
         * This used to run all the way to MAX_PAGES — 400 requests re-fetching the same 25
         * posts, ~2 minutes of continuous traffic, for nothing. Partial overlap is normal
         * (the list shifts under us when something is saved mid-sweep), so only a page with
         * *nothing* new counts as stuck.
         *
         * The message names which mechanism was in play, because the two failures need
         * different fixes: no cursor at all means the response shape moved, and a cursor that
         * didn't advance means the field name is wrong for this deploy.
         */
        if (!parsed.posts.some((p) => !seen.has(p.urn))) {
          const how = cursor
            ? `cursor ${cursorFieldOf(url) ?? 'paginationToken'}:…${cursor.slice(-8)}`
            : 'no cursor — only start:, which this endpoint ignores'
          console.warn(
            `[SavedPlus/sync:api] pagination is not advancing — page ${pageNo} returned ` +
            `nothing that earlier pages hadn't (sent ${paginationOf(url)}; ${how}). Stopping ` +
            `at ${seen.size} posts; the sweep counts as incomplete and the DOM route will ` +
            'cover the rest.',
          )
          source.truncated = true
          return
        }
        for (const p of parsed.posts) seen.add(p.urn)

        log(`page ${pageNo}: ${parsed.posts.length} posts (start=${start}, cursor=${!!cursor})`)
        yield parsed.posts

        lastCount = parsed.posts.length
        start += parsed.posts.length
        // Keep the last good cursor if a response omits one, rather than silently reverting
        // to start-only pagination mid-sweep.
        cursor = parsed.paginationToken ?? cursor
      }

      console.warn(
        `[SavedPlus/sync:api] hit the page ceiling at ${MAX_PAGES} pages; stopping with ` +
        `${seen.size} posts. The sweep is not complete.`,
      )
      source.truncated = true
    },
  }

  return source
}
