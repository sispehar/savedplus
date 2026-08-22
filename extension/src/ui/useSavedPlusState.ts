import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  deletePosts, deleteTagRow, getAllPosts, getAllTags, getMeta, putPost, putPostsBulk,
  putTag, putTagsBulk, setMeta,
} from '../lib/db'
import { setStats, setLastIndexedAt } from '../lib/extensionState'
import { writeBootHint } from '../lib/bootHint'
import { buildTag, normalizeTagOrder, sortTags } from '../lib/tagFactory'
import { makeSearchBlob } from '../lib/postMerge'
import { computeHygiene, mergeDuplicateGroup, type DuplicateGroup } from '../lib/hygiene'
import { applyUnsaves, type UnsaveOutcome, type UnsaveProgress } from '../lib/unsave'
import { loadPrefs } from '../lib/prefs'
import { loadViews, saveViews, type SavedView } from '../lib/views'
import { syncFull, syncIncremental } from '../lib/sync/engine'
import { chooseSource } from '../lib/sync/source'
import { createDomSource } from '../lib/sync/domSource'
import type { SyncResult } from '../lib/sync/types'
import type { StoredPost, Tag } from '../types/models'

export type SavedPlusState = {
  posts: StoredPost[]
  tags: Tag[]
  onboarded: boolean
  indexing: boolean
  toggleRead: (postId: string) => void
  addTag: (postId: string, tagId: string) => void
  removeTag: (postId: string, tagId: string) => void
  createTag: (input: { label: string; paletteIdx?: number }) => Tag
  deleteTag: (tagId: string) => void
  markOnboarded: () => void

  /** Per-post note. Folded into the search haystack, so it has to rewrite `searchBlob`. */
  setNotes: (postId: string, notes: string) => void

  // ── Bulk operations (the selection bar) ──
  bulkSetTag: (postIds: string[], tagId: string, on: boolean) => void
  bulkSetRead: (postIds: string[], isRead: boolean) => void

  // ── Unsaving on LinkedIn: staged, then applied ──
  stageUnsave: (postIds: string[], on: boolean) => void
  /** Drive LinkedIn's own unsave control for every staged post. Archives only what it confirms. */
  applyUnsave: (options?: {
    onProgress?: (p: UnsaveProgress) => void
    signal?: AbortSignal
  }) => Promise<UnsaveOutcome>

  // ── Tag management ──
  renameTag: (tagId: string, label: string) => void
  recolorTag: (tagId: string, paletteIdx: number) => void
  /** Move every post from one tag to another and drop the empty one. */
  mergeTags: (fromId: string, intoId: string) => void
  reorderTags: (orderedIds: string[]) => void

  // ── Cleanup ──
  /** Recompute the dead/duplicate flags without waiting for the next full sweep. */
  refreshHygiene: () => Promise<{ dead: number; duplicates: number }>
  /** Fold each group into its canonical row and delete the copies. */
  mergeDuplicates: (groups: DuplicateGroup[]) => Promise<number>
  /** Remove rows from the index for good. Cleanup only — a sync never does this. */
  deleteForever: (urns: string[]) => Promise<void>

  // ── Saved views ──
  views: SavedView[]
  addView: (view: SavedView) => void
  removeView: (viewId: string) => void

  /** Run the first-time sweep. Caller passes a bus so the overlay can subscribe to progress. */
  indexFirstTime: (bus: EventTarget) => Promise<void>
  /** Full sweep. Non-destructive: refreshes scraped fields, keeps tags, read state and notes. */
  reindex: (bus: EventTarget) => Promise<void>
  /** Fast top-of-list sync, stopping once it reaches posts we already have. */
  reconcile: () => Promise<number>
  /** Re-read posts and tags from IndexedDB (after an import, or an out-of-band write). */
  reloadAll: () => Promise<void>
  /** Stop the sweep in progress, keeping everything already written. */
  cancelSync: () => void
  /** Outcome of the last sync, for the UI to report. */
  lastSync: SyncResult | null
}

const ONBOARDED_KEY = 'onboarded'

/** Rewrite one post in place and persist it. The shape every single-post mutation takes. */
function patchOne(
  ps: StoredPost[] | null,
  postId: string,
  patch: (p: StoredPost) => StoredPost,
): StoredPost[] | null {
  if (!ps) return ps
  let changed: StoredPost | undefined
  const next = ps.map((p) => {
    if (p.id !== postId) return p
    changed = patch(p)
    return changed
  })
  if (!changed) return ps
  void putPost(changed)
  return next
}

/** Rewrite a set of posts and persist them in one transaction. */
function patchMany(
  ps: StoredPost[] | null,
  ids: Set<string>,
  patch: (p: StoredPost) => StoredPost,
): StoredPost[] | null {
  if (!ps) return ps
  const written: StoredPost[] = []
  const next = ps.map((p) => {
    if (!ids.has(p.id)) return p
    const updated = patch(p)
    if (updated === p) return p
    written.push(updated)
    return updated
  })
  if (written.length === 0) return ps
  void putPostsBulk(written)
  return next
}

export function useSavedPlusState(): SavedPlusState | null {
  const [posts, setPosts] = useState<StoredPost[] | null>(null)
  const [tags, setTags] = useState<Tag[] | null>(null)
  const [onboarded, setOnboarded] = useState<boolean | null>(null)
  const [indexing, setIndexing] = useState(false)
  const [lastSync, setLastSync] = useState<SyncResult | null>(null)
  const [views, setViews] = useState<SavedView[]>([])
  const syncAbortRef = useRef<AbortController | null>(null)

  // Initial hydrate from IndexedDB.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [dbPosts, dbTags, dbOnboarded, dbViews] = await Promise.all([
        getAllPosts(),
        getAllTags(),
        getMeta<boolean>(ONBOARDED_KEY),
        loadViews(),
      ])
      if (cancelled) return
      setPosts(dbPosts)
      setTags(sortTags(dbTags))
      setOnboarded(!!dbOnboarded)
      setViews(dbViews)
    })()
    return () => { cancelled = true }
  }, [])

  const reloadPosts = useCallback(async () => {
    const fresh = await getAllPosts()
    setPosts(fresh)
  }, [])

  const reloadAll = useCallback(async () => {
    const [freshPosts, freshTags, freshViews] = await Promise.all([
      getAllPosts(), getAllTags(), loadViews(),
    ])
    setPosts(freshPosts)
    setTags(sortTags(freshTags))
    setViews(freshViews)
  }, [])

  // Mirror stats into chrome.storage.local so the popup can read them without messaging
  // the content script.
  //
  // Over the *active* posts, matching App's StatsStrip. These used to be derived from every
  // stored row, archive included, so the popup and the strip six pixels away from it
  // reported different totals — and the popup's was the one that counted posts the user had
  // already unsaved on LinkedIn.
  useEffect(() => {
    if (!posts || !tags) return
    const active = posts.filter((p) => !p.archivedAt)
    void setStats({
      total: active.length,
      unread: active.filter((p) => !p.isRead).length,
      tagged: active.filter((p) => p.tagIds.length > 0).length,
      tagCount: tags.length,
    })
  }, [posts, tags])

  // Keep the synchronous boot hint current. This is what lets the next page load decide
  // whether to take over LinkedIn's column before IndexedDB has answered.
  useEffect(() => {
    if (!posts || onboarded === null) return
    writeBootHint({ onboarded, postCount: posts.length })
  }, [posts, onboarded])

  const toggleRead = useCallback((postId: string) => {
    setPosts((ps) => patchOne(ps, postId, (p) => ({ ...p, isRead: !p.isRead })))
  }, [])

  const addTag = useCallback((postId: string, tagId: string) => {
    setPosts((ps) => patchOne(ps, postId, (p) =>
      p.tagIds.includes(tagId) ? p : { ...p, tagIds: [...p.tagIds, tagId] }))
  }, [])

  const removeTag = useCallback((postId: string, tagId: string) => {
    setPosts((ps) => patchOne(ps, postId, (p) =>
      ({ ...p, tagIds: p.tagIds.filter((x) => x !== tagId) })))
  }, [])

  const setNotes = useCallback((postId: string, notes: string) => {
    const trimmed = notes.trim()
    setPosts((ps) => patchOne(ps, postId, (p) => {
      const next = { ...p, notes: trimmed || undefined }
      // The note is searchable, which means the precomputed haystack has to be rebuilt —
      // the whole point of storing it is that search never touches these fields directly.
      next.searchBlob = makeSearchBlob(next)
      return next
    }))
  }, [])

  const bulkSetTag = useCallback((postIds: string[], tagId: string, on: boolean) => {
    const ids = new Set(postIds)
    setPosts((ps) => patchMany(ps, ids, (p) => {
      const has = p.tagIds.includes(tagId)
      if (on === has) return p
      return { ...p, tagIds: on ? [...p.tagIds, tagId] : p.tagIds.filter((x) => x !== tagId) }
    }))
  }, [])

  const bulkSetRead = useCallback((postIds: string[], isRead: boolean) => {
    const ids = new Set(postIds)
    setPosts((ps) => patchMany(ps, ids, (p) => (p.isRead === isRead ? p : { ...p, isRead })))
  }, [])

  const stageUnsave = useCallback((postIds: string[], on: boolean) => {
    const ids = new Set(postIds)
    const now = Date.now()
    setPosts((ps) => patchMany(ps, ids, (p) => {
      if (on === !!p.pendingUnsave) return p
      return { ...p, pendingUnsave: on ? now : undefined, unsaveError: undefined }
    }))
  }, [])

  const applyUnsave = useCallback(async (
    options: { onProgress?: (p: UnsaveProgress) => void; signal?: AbortSignal } = {},
  ): Promise<UnsaveOutcome> => {
    // Read straight from storage: the run can take minutes and this must act on what is
    // staged now, not on a render-time snapshot.
    const all = await getAllPosts()
    const targets = all.filter((p) => p.pendingUnsave && !p.archivedAt)
    const outcome = await applyUnsaves(targets.map((p) => p.urn), options)

    const byUrn = new Map(targets.map((p) => [p.urn, p]))
    const now = Date.now()
    const writes: StoredPost[] = []
    for (const urn of outcome.unsaved) {
      const post = byUrn.get(urn)
      if (!post) continue
      // Archived, not deleted — the same treatment a post unsaved on LinkedIn itself gets,
      // so tags and notes survive the user changing their mind.
      writes.push({ ...post, archivedAt: now, pendingUnsave: undefined, unsaveError: undefined })
    }
    for (const failure of outcome.failed) {
      const post = byUrn.get(failure.urn)
      if (!post) continue
      // Stays pending. An unconfirmed click is not an unsave, and pretending otherwise
      // would hide the post from the list while it is still saved on LinkedIn.
      writes.push({ ...post, unsaveError: failure.message })
    }
    if (writes.length > 0) {
      await putPostsBulk(writes)
      await reloadPosts()
    }
    return outcome
  }, [reloadPosts])

  const createTag = useCallback((input: { label: string; paletteIdx?: number }): Tag => {
    const count = tags?.length ?? 0
    const newTag = buildTag(input.label, input.paletteIdx ?? count, count)
    setTags((tt) => (tt ? [...tt, newTag] : [newTag]))
    void putTag(newTag)
    return newTag
  }, [tags])

  const deleteTag = useCallback((tagId: string) => {
    setTags((tt) => tt?.filter((x) => x.id !== tagId) ?? null)
    setPosts((ps) => {
      if (!ps) return ps
      const ids = new Set(ps.filter((p) => p.tagIds.includes(tagId)).map((p) => p.id))
      return patchMany(ps, ids, (p) => ({ ...p, tagIds: p.tagIds.filter((x) => x !== tagId) }))
    })
    void deleteTagRow(tagId)
  }, [])

  const renameTag = useCallback((tagId: string, label: string) => {
    const trimmed = label.trim()
    if (!trimmed) return
    setTags((tt) => {
      if (!tt) return tt
      const next = tt.map((t) =>
        t.id === tagId ? { ...t, label: trimmed, labelKey: trimmed.toLowerCase() } : t)
      const changed = next.find((t) => t.id === tagId)
      if (changed) void putTag(changed)
      return next
    })
    // No post rewrites: tag labels are matched against the tag list, deliberately never
    // baked into each post's searchBlob, precisely so renaming stays this cheap.
  }, [])

  const recolorTag = useCallback((tagId: string, paletteIdx: number) => {
    setTags((tt) => {
      if (!tt) return tt
      const next = tt.map((t) => (t.id === tagId ? { ...t, paletteIdx } : t))
      const changed = next.find((t) => t.id === tagId)
      if (changed) void putTag(changed)
      return next
    })
  }, [])

  const mergeTags = useCallback((fromId: string, intoId: string) => {
    if (fromId === intoId) return
    setPosts((ps) => {
      if (!ps) return ps
      const ids = new Set(ps.filter((p) => p.tagIds.includes(fromId)).map((p) => p.id))
      return patchMany(ps, ids, (p) => {
        const kept = p.tagIds.filter((x) => x !== fromId)
        return { ...p, tagIds: kept.includes(intoId) ? kept : [...kept, intoId] }
      })
    })
    setTags((tt) => tt?.filter((t) => t.id !== fromId) ?? null)
    void deleteTagRow(fromId)
  }, [])

  const reorderTags = useCallback((orderedIds: string[]) => {
    setTags((tt) => {
      if (!tt) return tt
      const byId = new Map(tt.map((t) => [t.id, t]))
      const ordered: Tag[] = []
      for (const id of orderedIds) {
        const tag = byId.get(id)
        if (tag) { ordered.push(tag); byId.delete(id) }
      }
      // Anything the caller didn't mention keeps its relative position at the end, so a
      // stale drag can't make a tag disappear from the panel.
      const next = normalizeTagOrder([...ordered, ...byId.values()])
      void putTagsBulk(next)
      return next
    })
  }, [])

  const refreshHygiene = useCallback(async () => {
    const all = await getAllPosts()
    const report = computeHygiene(all)
    if (report.changed.length > 0) {
      await putPostsBulk(report.changed)
      await reloadPosts()
    }
    return { dead: report.deadCount, duplicates: report.duplicateCount }
  }, [reloadPosts])

  const mergeDuplicates = useCallback(async (groups: DuplicateGroup[]) => {
    const merged: StoredPost[] = []
    const removed: string[] = []
    for (const group of groups) {
      const result = mergeDuplicateGroup(group)
      merged.push(result.merged)
      removed.push(...result.removed)
    }
    if (merged.length === 0) return 0
    // Write the survivors before deleting the copies: interrupted halfway, the worst case
    // is a duplicate that still exists, not user data that doesn't.
    await putPostsBulk(merged)
    await deletePosts(removed)
    await reloadPosts()
    return removed.length
  }, [reloadPosts])

  const deleteForever = useCallback(async (urns: string[]) => {
    if (urns.length === 0) return
    await deletePosts(urns)
    await reloadPosts()
  }, [reloadPosts])

  const addView = useCallback((view: SavedView) => {
    setViews((vs) => {
      const next = [...vs.filter((v) => v.name !== view.name), view]
      void saveViews(next)
      return next
    })
  }, [])

  const removeView = useCallback((viewId: string) => {
    setViews((vs) => {
      const next = vs.filter((v) => v.id !== viewId)
      void saveViews(next)
      return next
    })
  }, [])

  const markOnboarded = useCallback(() => {
    setOnboarded(true)
    void setMeta(ONBOARDED_KEY, true)
  }, [])

  const runFullSweep = useCallback(async (bus: EventTarget): Promise<void> => {
    setIndexing(true)
    const controller = new AbortController()
    syncAbortRef.current = controller
    try {
      // Let React flush the layout-mode effect first. The DOM scraper clicks a button
      // inside LinkedIn's section, and that section has to be laid out for its lazy
      // renderer to respond to the click at all. (The API source doesn't care, but we
      // don't know which one we'll get until chooseSource has probed.)
      await new Promise((r) => setTimeout(r, 100))
      // Read at sync time rather than held as a dependency: this hook doesn't own prefs, and
      // a sweep should honour whatever the setting says when it starts.
      const { useApi } = await loadPrefs()
      const { source, fallbackReason } = await chooseSource(useApi)
      if (fallbackReason) console.info('[SavedPlus] using page scrape —', fallbackReason)
      let result = await syncFull(source, bus, controller.signal)

      // The API can stall mid-list — a cursor that stops advancing — and engine.ts
      // deliberately stops rather than risk archiving against a partial view (see
      // ARCHIVE_MIN_COVERAGE). That's safe, but it leaves the rest of the list unread, and
      // choosing the API again next time gets stuck at the very same place: nothing about
      // a stuck cursor is self-healing. The DOM route drives LinkedIn's own "Show more"
      // button instead of a hand-rolled one, so it can't get stuck the same way — use it
      // to finish what the API started, in this same run, rather than leave the user
      // capped until they discover the workaround themselves.
      if (result.sourceId === 'api' && !result.complete && !result.aborted) {
        console.info(
          `[SavedPlus] API sweep stalled at ${result.scanned} posts — finishing with the page scrape`,
        )
        const domResult = await syncFull(createDomSource(), bus, controller.signal)
        result = {
          ...domResult,
          added: result.added + domResult.added,
          updated: result.updated + domResult.updated,
          durationMs: result.durationMs + domResult.durationMs,
        }
      }

      setLastSync(result)
      await reloadPosts()
      void setLastIndexedAt(Date.now())
      setOnboarded(true)
      void setMeta(ONBOARDED_KEY, true)
    } finally {
      syncAbortRef.current = null
      setIndexing(false)
    }
  }, [reloadPosts])

  const indexFirstTime = runFullSweep

  /**
   * A re-index is now a full *sweep*, not a wipe-and-rebuild.
   *
   * The old implementation cleared the posts store first, so every read flag and every
   * per-post tag assignment was destroyed on the way to "refreshing" — while the confirm
   * dialog promised tags would be kept.
   */
  const reindex = runFullSweep

  const reconcile = useCallback(async (): Promise<number> => {
    const controller = new AbortController()
    syncAbortRef.current = controller
    try {
      const { useApi } = await loadPrefs()
      const { source } = await chooseSource(useApi)
      if (!(await source.isAvailable())) {
        // No API and no rendered list — e.g. arrived by SPA navigation. Nothing to
        // reconcile against; the cached index is what the user sees, which is fine.
        return 0
      }
      const result = await syncIncremental(source, undefined, controller.signal)
      setLastSync(result)
      if (result.added > 0 || result.updated > 0) {
        await reloadPosts()
        void setLastIndexedAt(Date.now())
      }
      return result.added
    } finally {
      syncAbortRef.current = null
    }
  }, [reloadPosts])

  const cancelSync = useCallback(() => {
    syncAbortRef.current?.abort()
  }, [])

  // Memoized so the returned object keeps a stable identity between renders. Without it
  // every consumer's effects and memos see a "changed" state on every single render.
  return useMemo<SavedPlusState | null>(() => {
    if (posts === null || tags === null || onboarded === null) return null
    return {
      posts, tags, onboarded, indexing, lastSync, views,
      toggleRead, addTag, removeTag, createTag, deleteTag, markOnboarded, setNotes,
      bulkSetTag, bulkSetRead, stageUnsave, applyUnsave,
      renameTag, recolorTag, mergeTags, reorderTags,
      refreshHygiene, mergeDuplicates, deleteForever,
      addView, removeView,
      indexFirstTime, reindex, reconcile, reloadAll, cancelSync,
    }
  }, [
    posts, tags, onboarded, indexing, lastSync, views,
    toggleRead, addTag, removeTag, createTag, deleteTag, markOnboarded, setNotes,
    bulkSetTag, bulkSetRead, stageUnsave, applyUnsave,
    renameTag, recolorTag, mergeTags, reorderTags,
    refreshHygiene, mergeDuplicates, deleteForever,
    addView, removeView,
    indexFirstTime, reindex, reconcile, reloadAll, cancelSync,
  ])
}
