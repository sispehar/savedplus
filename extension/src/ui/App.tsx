import { useEffect, useMemo, useRef, useState } from 'react'
import { PostCard, type Density, type ReadStyle } from './PostCard'
import { SearchBar } from './SearchBar'
import { StatsStrip } from './StatsStrip'
import { TagsPanel } from './TagsPanel'
import { OnboardingOverlay } from './OnboardingOverlay'
import { SPIcon } from './SPIcon'
import { spGetPalette, type TagColorMode } from './palette'
import { useSavedPlusState } from './useSavedPlusState'
import type { StoredPost, Tag } from '../types/models'

type Prefs = {
  accent: string
  density: Density
  readStyle: ReadStyle
  tagColorMode: TagColorMode
  showStats: boolean
}

const DEFAULT_PREFS: Prefs = {
  accent: '#0e7c66',
  density: 'regular',
  readStyle: 'collapse',
  tagColorMode: 'auto',
  showStats: true,
}

const ACCENTS: Record<string, { accent: string; tone: string; soft: string; tint: string }> = {
  '#0e7c66': { accent: '#0e7c66', tone: '#0a5d4d', soft: '#bfe0d6', tint: '#def0eb' },
  '#4f46e5': { accent: '#4f46e5', tone: '#26239e', soft: '#cdc9f5', tint: '#e7e5fb' },
  '#b95620': { accent: '#b95620', tone: '#6f3210', soft: '#f0cda3', tint: '#fbe6d2' },
  '#0e7490': { accent: '#0e7490', tone: '#073e4e', soft: '#a8d8e3', tint: '#d6eef3' },
}

function searchMatch(post: StoredPost, tagsById: Record<string, Tag>, q: string): boolean {
  if (!q) return true
  const needle = q.toLowerCase().trim()
  if (!needle) return true
  const hay = [
    post.author,
    post.role || '',
    post.body,
    ...(post.linkPreview ? [post.linkPreview.title, post.linkPreview.site] : []),
    ...post.tagIds.map((id) => tagsById[id]?.label || ''),
  ].join(' ').toLowerCase()
  return hay.includes(needle)
}

type Props = {
  hostRoot: ShadowRoot
  /** Switch between 'overlay' mode (LinkedIn visible, host invisible) and 'shell' mode
   * (LinkedIn columns hidden, host takes over the layout). Driven by App based on
   * whether we're currently indexing or fully onboarded. */
  setLayoutMode: (mode: 'overlay' | 'shell') => void
}

export function App({ hostRoot, setLayoutMode }: Props) {
  const [prefs] = useState<Prefs>(DEFAULT_PREFS)
  const state = useSavedPlusState()
  const busRef = useRef<EventTarget | null>(null)
  if (!busRef.current) busRef.current = new EventTarget()
  const bus = busRef.current

  const [query, setQuery] = useState('')
  const [activeTagId, setActiveTagId] = useState<string | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(true)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [showStatsLocal, setShowStatsLocal] = useState(true)
  const indexStartedRef = useRef(false)

  useEffect(() => {
    const opt = ACCENTS[prefs.accent] ?? ACCENTS['#0e7c66']
    const host = hostRoot.host as HTMLElement
    host.style.setProperty('--accent', opt.accent)
    host.style.setProperty('--accent-2', opt.tone)
    host.style.setProperty('--accent-ink', opt.tone)
    host.style.setProperty('--accent-soft', opt.soft)
    host.style.setProperty('--accent-tint', opt.tint)
  }, [prefs.accent, hostRoot])

  // Auto-start first-time indexing when state is hydrated and onboarding hasn't been completed.
  // The host is invisible during this phase (mount.ts mounted it with mode='modal-only')
  // so LinkedIn's center section stays visible and its React continues to render lazy-loaded
  // cards as the scraper clicks "Show more results".
  useEffect(() => {
    if (!state) return
    if (state.onboarded) return
    if (state.indexing) return
    if (indexStartedRef.current) return
    indexStartedRef.current = true
    state.indexFirstTime(bus).catch((err) => {
      console.error('[SavedPlus] indexFirstTime failed:', err)
    })
  }, [state, bus])

  // Popup "Re-index" trampoline: navigates here with ?sp-reindex=1. We strip the param
  // (so a manual refresh doesn't re-trigger) and invoke the same reindex code path
  // SearchBar's link uses.
  useEffect(() => {
    if (!state || !state.onboarded || state.indexing) return
    if (indexStartedRef.current) return
    const params = new URLSearchParams(location.search)
    if (!params.has('sp-reindex')) return
    params.delete('sp-reindex')
    const q = params.toString()
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash)
    indexStartedRef.current = true
    state.reindex(bus).catch((err) => {
      console.error('[SavedPlus] popup-triggered reindex failed:', err)
    })
  }, [state, bus])

  const reconciledRef = useRef(false)

  // Drive the layout mode: 'overlay' while indexing or before onboarding,
  // 'shell' otherwise. Before switching to shell on a fresh mount, run a quick
  // reconcile against LinkedIn's currently-rendered cards (typically the top 10)
  // so any newly-saved post since last visit gets picked up. We do this BEFORE
  // taking over the layout so LinkedIn's React still has its cards mounted.
  useEffect(() => {
    if (!state) return
    let cancelled = false
    ;(async () => {
      if (state.onboarded && !state.indexing) {
        if (!reconciledRef.current) {
          reconciledRef.current = true
          try { await state.reconcile() } catch (err) {
            console.error('[SavedPlus] reconcile failed:', err)
          }
        }
        if (cancelled) return
        setLayoutMode('shell')
      } else {
        setLayoutMode('overlay')
      }
    })()
    return () => { cancelled = true }
  }, [state?.onboarded, state?.indexing, setLayoutMode])

  const posts = state?.posts ?? []
  const tags = state?.tags ?? []

  const tagsById = useMemo(
    () => Object.fromEntries(tags.map((t) => [t.id, t])) as Record<string, Tag>,
    [tags],
  )

  const stats = useMemo(() => ({
    total: posts.length,
    unread: posts.filter((p) => !p.isRead).length,
    tagged: posts.filter((p) => p.tagIds.length > 0).length,
    tags: tags.length,
  }), [posts, tags])

  const postsByTag = useMemo(() => {
    const out: Record<string, number> = {}
    for (const p of posts) {
      for (const tid of p.tagIds) out[tid] = (out[tid] || 0) + 1
    }
    return out
  }, [posts])

  const filtered = useMemo(() => {
    const sortedAll = [...posts].sort((a, b) => b.savedAt - a.savedAt)
    return sortedAll.filter((p) => {
      if (activeTagId && !p.tagIds.includes(activeTagId)) return false
      if (unreadOnly && p.isRead) return false
      if (!searchMatch(p, tagsById, query)) return false
      return true
    })
  }, [posts, activeTagId, unreadOnly, query, tagsById])

  if (!state) {
    // Hydrating from IndexedDB — render nothing. Host is invisible in this phase.
    return null
  }

  // First-time index phase OR active re-index: render only the modal overlay. LinkedIn's
  // center section is fully visible and rendered behind us so its React can fetch + render
  // new cards as our scraper clicks the "Show more results" button.
  if (!state.onboarded || state.indexing) {
    return (
      <OnboardingOverlay
        bus={bus}
        onDone={state.markOnboarded}
      />
    )
  }

  const activeTag = activeTagId ? tags.find((x) => x.id === activeTagId) ?? null : null
  const activeTagWithPalette = activeTag
    ? { id: activeTag.id, label: activeTag.label, palette: spGetPalette(activeTag, prefs.tagColorMode) }
    : null

  const onSelectTag = (tagId: string | null) => {
    setActiveTagId(tagId)
    setQuery('')
  }

  const onExpand = (postId: string) =>
    setExpandedIds((s) => {
      const n = new Set(s)
      if (n.has(postId)) n.delete(postId)
      else n.add(postId)
      return n
    })

  const onReindex = () => {
    if (state.indexing) return
    if (!confirm('Re-index from LinkedIn? This will clear your local cache of indexed posts and re-scrape the saved-posts page. Your tags will be kept.')) return
    indexStartedRef.current = true
    state.reindex(bus).catch((err) => console.error('[SavedPlus] reindex failed:', err))
  }

  // Manual re-index (triggered from search-meta link). Show overlay during the scrape.
  const showOverlay = state.indexing

  return (
    <div className="sp-shell">
      <div className="col-side">
        <TagsPanel
          tags={tags}
          activeTagId={activeTagId}
          onSelect={onSelectTag}
          onCreate={state.createTag}
          onDelete={state.deleteTag}
          postsByTag={postsByTag}
          tagColorMode={prefs.tagColorMode}
        />
      </div>

      <div className="col-center">
        <div className="center-card">
          <div className="posts-header">
            <h1 className="posts-title">Saved Posts</h1>
            <div className="posts-tabs">
              <button className="posts-tab active">All</button>
              <button className="posts-tab" disabled title="Articles support coming in v2">Articles</button>
            </div>
          </div>

          {prefs.showStats && showStatsLocal && (
            <StatsStrip stats={stats} onToggle={() => setShowStatsLocal(false)} />
          )}
          {prefs.showStats && !showStatsLocal && (
            <div style={{ padding: '8px 20px', borderBottom: '1px solid var(--border)', fontSize: 11, color: 'var(--ink-3)' }}>
              Stats hidden ·{' '}
              <button
                onClick={() => setShowStatsLocal(true)}
                style={{ fontSize: 11, color: 'var(--accent-ink)', textDecoration: 'underline' }}
              >
                Show
              </button>
            </div>
          )}

          <SearchBar
            value={query}
            onChange={setQuery}
            activeTag={activeTagWithPalette}
            onClearTag={() => setActiveTagId(null)}
            onToggleUnread={() => setUnreadOnly((u) => !u)}
            unreadOnly={unreadOnly}
            resultCount={filtered.length}
            totalCount={posts.length}
            hostRoot={hostRoot}
            onReindex={onReindex}
            indexing={state.indexing}
          />

          <div className="posts-list">
            {filtered.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-icon">
                  <SPIcon name="search" size={20} />
                </div>
                <div className="empty-state-title">
                  {posts.length === 0
                    ? (state.indexing ? 'Indexing your saved posts…' : 'No posts indexed yet')
                    : 'No matching posts'}
                </div>
                <div className="empty-state-sub">
                  {posts.length === 0
                    ? (state.indexing
                      ? 'Hang tight — this runs once.'
                      : (<>Click <button onClick={onReindex} style={{ color: 'var(--accent-ink)', textDecoration: 'underline' }}>Re-index</button> to scan your LinkedIn saved posts.</>))
                    : (
                      <>
                        Try a different search or{' '}
                        <button
                          onClick={() => { setQuery(''); setActiveTagId(null); setUnreadOnly(false) }}
                          style={{ color: 'var(--accent-ink)', textDecoration: 'underline' }}
                        >
                          clear filters
                        </button>
                      </>
                    )}
                </div>
              </div>
            ) : (
              filtered.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  tags={tags}
                  query={query}
                  density={prefs.density}
                  readStyle={prefs.readStyle}
                  tagColorMode={prefs.tagColorMode}
                  onToggleRead={state.toggleRead}
                  onAddTag={state.addTag}
                  onRemoveTag={state.removeTag}
                  onCreateTag={state.createTag}
                  onSelectTag={(id) => onSelectTag(id)}
                  onExpand={onExpand}
                  expanded={expandedIds.has(post.id)}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {showOverlay && (
        <OnboardingOverlay
          bus={bus}
          onDone={state.markOnboarded}
        />
      )}
    </div>
  )
}
