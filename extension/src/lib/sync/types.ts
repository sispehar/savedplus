import type { StoredPost } from '../../types/models'

export type SyncMode = 'incremental' | 'full'

/**
 * A way of reading the saved-posts list, page by page, newest save first.
 *
 * Two exist: the DOM source drives LinkedIn's own "Show more results" button, and (from
 * Phase 3) the API source replays the request LinkedIn's page makes. The engine doesn't
 * care which — it just consumes pages and decides when to stop.
 */
export type SyncSource = {
  id: 'dom' | 'api'
  /** Human-readable, shown in the UI when reporting which engine ran. */
  label: string
  /** Cheap precondition check: is this source usable on this page right now? */
  isAvailable(): boolean | Promise<boolean>
  /** Pages of posts in list order. Ends when the list is exhausted. */
  pages(signal?: AbortSignal): AsyncGenerator<StoredPost[], void, undefined>
  /**
   * Set by the source when it gave up before the end of the list.
   *
   * A generator that returns says nothing about *why* it stopped, so a sweep cut short —
   * by a stuck cursor or the page ceiling — was indistinguishable from one that read the
   * whole list, and the archive pass had only a coverage heuristic standing between it and
   * a truncated sweep. The engine treats this as "not complete", full stop.
   */
  truncated?: boolean
}

export type SyncResult = {
  mode: SyncMode
  sourceId: SyncSource['id']
  added: number
  updated: number
  archived: number
  scanned: number
  /** True when the source ran out of pages — i.e. we saw the entire list. */
  complete: boolean
  aborted: boolean
  durationMs: number
  error?: string
  /** Posts that read as deleted or unavailable on LinkedIn, flagged by the hygiene pass. */
  dead?: number
  /** Posts found to be a second copy of another. Only a full sweep looks. */
  duplicates?: number
}
