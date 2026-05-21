import { useCallback, useEffect, useState } from 'react'
import {
  deleteTagRow, getAllPosts, getAllTags, getDB, getMeta, putPost, putPostsBulk,
  putTag, setMeta,
} from '../lib/db'
import { setStats, setLastIndexedAt } from '../lib/extensionState'
import { runFullIndex } from '../lib/scraper/fullIndex'
import { reconcileVisible } from '../lib/scraper/topReconcile'
import { SP_TAG_PALETTE } from './palette'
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
  /** Run the first-time scrape. Caller passes a bus so the overlay can subscribe to progress. */
  indexFirstTime: (bus: EventTarget) => Promise<void>
  /** Wipe stored posts and re-scrape. Tags are preserved. */
  reindex: (bus: EventTarget) => Promise<void>
  /** Lightweight subsequent-visit reconcile against currently-rendered LinkedIn cards. */
  reconcile: () => Promise<number>
}

const ONBOARDED_KEY = 'onboarded'

export function useSavedPlusState(): SavedPlusState | null {
  const [posts, setPosts] = useState<StoredPost[] | null>(null)
  const [tags, setTags] = useState<Tag[] | null>(null)
  const [onboarded, setOnboarded] = useState<boolean | null>(null)
  const [indexing, setIndexing] = useState(false)

  // Initial hydrate from IndexedDB.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [dbPosts, dbTags, dbOnboarded] = await Promise.all([
        getAllPosts(),
        getAllTags(),
        getMeta<boolean>(ONBOARDED_KEY),
      ])
      if (cancelled) return
      setPosts(dbPosts)
      setTags(dbTags)
      setOnboarded(!!dbOnboarded)
    })()
    return () => { cancelled = true }
  }, [])

  const reloadPosts = useCallback(async () => {
    const fresh = await getAllPosts()
    setPosts(fresh)
  }, [])

  // Mirror stats into chrome.storage.local so the popup can read them without messaging
  // the content script. Same derivation as the in-page StatsStrip.
  useEffect(() => {
    if (!posts || !tags) return
    void setStats({
      total: posts.length,
      unread: posts.filter((p) => !p.isRead).length,
      tagged: posts.filter((p) => p.tagIds.length > 0).length,
      tagCount: tags.length,
    })
  }, [posts, tags])

  const toggleRead = useCallback((postId: string) => {
    setPosts((ps) => {
      if (!ps) return ps
      const next = ps.map((p) => (p.id === postId ? { ...p, isRead: !p.isRead } : p))
      const changed = next.find((p) => p.id === postId)
      if (changed) void putPost(changed)
      return next
    })
  }, [])

  const addTag = useCallback((postId: string, tagId: string) => {
    setPosts((ps) => {
      if (!ps) return ps
      const next = ps.map((p) =>
        p.id === postId && !p.tagIds.includes(tagId)
          ? { ...p, tagIds: [...p.tagIds, tagId] }
          : p,
      )
      const changed = next.find((p) => p.id === postId)
      if (changed) void putPost(changed)
      return next
    })
  }, [])

  const removeTag = useCallback((postId: string, tagId: string) => {
    setPosts((ps) => {
      if (!ps) return ps
      const next = ps.map((p) =>
        p.id === postId ? { ...p, tagIds: p.tagIds.filter((x) => x !== tagId) } : p,
      )
      const changed = next.find((p) => p.id === postId)
      if (changed) void putPost(changed)
      return next
    })
  }, [])

  const createTag = useCallback((input: { label: string; paletteIdx?: number }): Tag => {
    const id = 't-' + input.label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Math.random().toString(36).slice(2, 5)
    const newTag: Tag = {
      id,
      label: input.label,
      labelKey: input.label.toLowerCase(),
      paletteIdx: input.paletteIdx ?? ((tags?.length ?? 0) % SP_TAG_PALETTE.length),
    }
    setTags((tt) => (tt ? [...tt, newTag] : [newTag]))
    void putTag(newTag)
    return newTag
  }, [tags])

  const deleteTag = useCallback((tagId: string) => {
    setTags((tt) => tt?.filter((x) => x.id !== tagId) ?? null)
    setPosts((ps) => {
      if (!ps) return ps
      const touched = ps.filter((p) => p.tagIds.includes(tagId))
      const next = ps.map((p) => ({ ...p, tagIds: p.tagIds.filter((x) => x !== tagId) }))
      if (touched.length > 0) {
        void putPostsBulk(next.filter((p) => touched.find((t) => t.id === p.id)))
      }
      return next
    })
    void deleteTagRow(tagId)
  }, [])

  const markOnboarded = useCallback(() => {
    setOnboarded(true)
    void setMeta(ONBOARDED_KEY, true)
  }, [])

  const indexFirstTime = useCallback(async (bus: EventTarget): Promise<void> => {
    setIndexing(true)
    try {
      // Yield twice so the layout-mode effect runs first (LinkedIn must be visible/in viewport
      // before the scraper clicks the load-more button, or its React won't render new cards).
      await new Promise((r) => setTimeout(r, 100))
      await runFullIndex(bus)
      await reloadPosts()
      void setLastIndexedAt(Date.now())
      setOnboarded(true)
      void setMeta(ONBOARDED_KEY, true)
    } finally {
      setIndexing(false)
    }
  }, [reloadPosts])

  const reindex = useCallback(async (bus: EventTarget): Promise<void> => {
    setIndexing(true)
    setOnboarded(false)
    setPosts([])
    try {
      // Wipe posts (keep tags + meta).
      const db = await getDB()
      const tx = db.transaction('posts', 'readwrite')
      await tx.store.clear()
      await tx.done
      await setMeta(ONBOARDED_KEY, false)
      // Critical: wait for React to flush the effect that switches the layout to 'overlay'
      // mode (un-stashing LinkedIn's center section). Otherwise the scraper clicks a button
      // inside an off-screen section and LinkedIn's lazy renderer ignores it.
      await new Promise((r) => setTimeout(r, 100))
      // Now scrape fresh.
      await runFullIndex(bus)
      await reloadPosts()
      void setLastIndexedAt(Date.now())
      setOnboarded(true)
      void setMeta(ONBOARDED_KEY, true)
    } finally {
      setIndexing(false)
    }
  }, [reloadPosts])

  const reconcile = useCallback(async (): Promise<number> => {
    if (!posts) return 0
    const known = new Set(posts.map((p) => p.urn))
    // Newly-found cards need savedAt strictly above all current entries so they sort
    // to the top (LinkedIn shows most recently saved first).
    const topSavedAt = posts.reduce((m, p) => (p.savedAt > m ? p.savedAt : m), 0)
    const fresh = await reconcileVisible(known, topSavedAt)
    if (fresh.length > 0) {
      void setLastIndexedAt(Date.now())
      setPosts((current) => (current ? [...current, ...fresh] : fresh))
    }
    return fresh.length
  }, [posts])

  if (posts === null || tags === null || onboarded === null) return null

  return {
    posts, tags, onboarded, indexing,
    toggleRead, addTag, removeTag, createTag, deleteTag, markOnboarded,
    indexFirstTime, reindex, reconcile,
  }
}
