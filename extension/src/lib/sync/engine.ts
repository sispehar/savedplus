/**
 * The sync orchestrator.
 *
 * Consumes pages from a SyncSource, folds them into storage without destroying user data,
 * and owns the one thing only it can know: where each post sits in LinkedIn's save order.
 *
 * Two modes:
 *  - `incremental` walks from the top and stops as soon as it has seen a run of posts it
 *    already knows. LinkedIn lists most-recently-saved first, so everything new is at the
 *    top; a refresh normally costs zero or one page.
 *  - `full` exhausts the list. Only a full sweep has the standing to say a post is gone,
 *    so it's also the only mode that archives.
 */

import { archiveMissing, getAllPosts, putPostsBulk, upsertPosts } from '../db'
import { computeHygiene } from '../hygiene'
import type { StoredPost } from '../../types/models'
import type { IndexingEvent } from '../../types/indexing'
import type { SyncMode, SyncResult, SyncSource } from './types'

/**
 * In-page guard: stop scanning a page once this many consecutive posts are already known.
 *
 * The primary stop rule is "a whole page with nothing new" (see below). This is just so a
 * source that returns one enormous page doesn't get scanned end to end.
 */
const STOP_AFTER_KNOWN = 25

/**
 * Guard rails on archiving.
 *
 * A "complete" sweep is only as trustworthy as the source that produced it, and the DOM
 * source can honestly believe it finished when LinkedIn simply hadn't rendered the
 * load-more button yet. Caught in the harness: a sweep that saw a couple of cards
 * reported complete and archived 28 of 30 posts — nothing was deleted, but the user's
 * whole library would have dropped out of the list.
 *
 * So a sweep has to have seen a credible share of what we already hold before it's
 * allowed to declare anything gone.
 */
const ARCHIVE_MIN_COVERAGE = 0.5
const ARCHIVE_MIN_SEEN = 5

export type SyncOptions = {
  mode: SyncMode
  source: SyncSource
  bus?: EventTarget
  signal?: AbortSignal
  /** Test seam. Defaults to reading every stored post. */
  loadKnown?: () => Promise<StoredPost[]>
}

function emit(bus: EventTarget | undefined, detail: IndexingEvent): void {
  bus?.dispatchEvent(new CustomEvent<IndexingEvent>('indexing', { detail }))
}

export async function runSync(opts: SyncOptions): Promise<SyncResult> {
  const { mode, source, bus, signal } = opts
  const startedAt = Date.now()
  const log = (...args: unknown[]) => console.info(`[SavedPlus/sync:${mode}]`, ...args)

  const result: SyncResult = {
    mode,
    sourceId: source.id,
    added: 0,
    updated: 0,
    archived: 0,
    scanned: 0,
    complete: false,
    aborted: false,
    durationMs: 0,
  }

  emit(bus, { kind: 'start' })
  emit(bus, { kind: 'progress', done: 0, stage: 'scan' })

  const known = await (opts.loadKnown ?? getAllPosts)()
  const knownByUrn = new Map(known.map((p) => [p.urn, p]))
  const maxKnownOrder = known.reduce((m, p) => (p.savedOrder > m ? p.savedOrder : m), 0)

  // A full sweep sees the whole list, so it can restate every position from scratch and
  // repair any drift. An incremental one only knows that what it finds is newer than
  // everything stored, so it stacks on top of the current maximum.
  const fullAnchor = Date.now()
  const seenUrns = new Set<string>()

  try {
    let rank = 0
    let consecutiveKnown = 0
    let stoppedEarly = false

    for await (const page of source.pages(signal)) {
      if (signal?.aborted) { result.aborted = true; break }

      const batch: StoredPost[] = []
      consecutiveKnown = 0
      for (const post of page) {
        // A source can legitimately re-emit a post (LinkedIn re-renders cards); position
        // is taken from the first sighting.
        if (seenUrns.has(post.urn)) continue
        seenUrns.add(post.urn)

        const existing = knownByUrn.get(post.urn)
        // An archived post reappearing at the top means it was re-saved, so it counts as
        // new: it needs re-ranking and un-archiving, and it must not end the sync.
        const isKnownActive = !!existing && !existing.archivedAt

        if (mode === 'incremental' && isKnownActive) {
          consecutiveKnown += 1
          // Keep its stored position — an incremental pass has no authority to reorder.
          if (consecutiveKnown >= STOP_AFTER_KNOWN) {
            log(`stop: ${consecutiveKnown} consecutive known posts`)
            stoppedEarly = true
            break
          }
          continue
        }

        consecutiveKnown = 0
        post.savedOrder =
          mode === 'full'
            ? fullAnchor - rank
            // Stacked above everything already stored, newest first. The gap leaves room
            // for many future incremental syncs before it could collide.
            : maxKnownOrder + 1_000_000 - rank
        rank += 1
        batch.push(post)
      }

      // Write before honouring the early stop, or the last page's new posts are lost.
      if (batch.length > 0) {
        const written = await upsertPosts(batch, { applyOrder: mode === 'full' })
        result.added += written.added
        result.updated += written.updated
      }
      result.scanned = seenUrns.size
      emit(bus, { kind: 'progress', done: result.added + result.updated, stage: 'extract' })

      // The real stop rule for an incremental sync: new saves always land at the top of
      // LinkedIn's list, so a page with nothing new means there is nothing new at all.
      // In the common case — no new posts since the last visit — this costs zero clicks.
      if (mode === 'incremental' && batch.length === 0) {
        log('stop: first page had nothing new')
        stoppedEarly = true
      }

      if (stoppedEarly) break
    }

    // Complete means we saw the whole list: the source ran dry of its own accord, and we
    // neither aborted nor stopped early on an overlap. A source that gave up part-way
    // through says so via `truncated` — without that, a sweep cut short by a stuck cursor
    // reaches the archive pass looking exactly like one that read the list to the end.
    if (source.truncated) log('source reported a truncated sweep; not treating it as complete')
    result.complete = !result.aborted && !stoppedEarly && !source.truncated

    if (mode === 'full' && result.complete) {
      const knownActive = known.filter((p) => !p.archivedAt).length
      const threshold = Math.max(ARCHIVE_MIN_SEEN, Math.floor(knownActive * ARCHIVE_MIN_COVERAGE))
      if (knownActive > 0 && seenUrns.size < threshold) {
        // Far more likely that the sweep was cut short than that the user unsaved almost
        // everything. Leave the index alone and say so.
        log(
          `not archiving: sweep saw only ${seenUrns.size} posts against ${knownActive} known ` +
          `(needs ${threshold}). Treating the sweep as incomplete.`,
        )
        result.complete = false
      } else {
        const archived = await archiveMissing(seenUrns, Date.now())
        result.archived = archived.length
        if (archived.length > 0) log(`archived ${archived.length} posts no longer saved on LinkedIn`)
      }
    }

    // Hygiene runs only after a sweep that saw the whole list, for the same reason
    // archiving does: duplicate detection compares every row against every other, and a
    // half-read list would flag pairs that aren't pairs.
    if (mode === 'full' && result.complete) {
      const report = await runHygiene(opts.loadKnown ?? getAllPosts)
      result.dead = report.dead
      result.duplicates = report.duplicates
      if (report.written > 0) {
        log(`hygiene: ${report.dead} unavailable, ${report.duplicates} duplicates (${report.written} rows updated)`)
      }
    }

    emit(bus, { kind: 'progress', done: result.added + result.updated, stage: 'index' })
    emit(bus, { kind: 'done', total: result.added + result.updated })
  } catch (err) {
    const message = (err as Error)?.message || String(err)
    result.error = message
    log('failed:', err)
    emit(bus, { kind: 'error', message })
    throw err
  } finally {
    result.durationMs = Date.now() - startedAt
    log(
      `${result.added} added, ${result.updated} updated, ${result.archived} archived, ` +
      `${result.scanned} scanned in ${result.durationMs}ms (complete=${result.complete})`,
    )
  }

  return result
}

/**
 * Flag dead posts and duplicates over the freshly-swept index.
 *
 * Re-reads storage rather than reusing the in-memory batch: what matters is the state after
 * the merge and the archive pass, not what the source happened to emit. Only rows whose
 * flags actually changed are written, so a clean index costs one read and no writes.
 */
async function runHygiene(loadAll: () => Promise<StoredPost[]>): Promise<{
  dead: number
  duplicates: number
  written: number
}> {
  const report = computeHygiene(await loadAll())
  if (report.changed.length > 0) await putPostsBulk(report.changed)
  return {
    dead: report.deadCount,
    duplicates: report.duplicateCount,
    written: report.changed.length,
  }
}

/** Convenience wrappers so callers read as intent rather than configuration. */
export function syncIncremental(source: SyncSource, bus?: EventTarget, signal?: AbortSignal) {
  return runSync({ mode: 'incremental', source, bus, signal })
}

export function syncFull(source: SyncSource, bus?: EventTarget, signal?: AbortSignal) {
  return runSync({ mode: 'full', source, bus, signal })
}
