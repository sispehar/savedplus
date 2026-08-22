import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PostCard, type CardEditor } from './PostCard'
import { SearchBar, type FilterChip } from './SearchBar'
import { StatsStrip } from './StatsStrip'
import { TagsPanel } from './TagsPanel'
import { AuthorPanel } from './AuthorPanel'
import { ViewsPanel } from './ViewsPanel'
import { SelectionBar } from './SelectionBar'
import { ShortcutSheet } from './ShortcutSheet'
import { CleanupPanel, type CleanupCounts } from './CleanupPanel'
import { UnsaveRunner } from './UnsaveRunner'
import { OnboardingOverlay } from './OnboardingOverlay'
import { SettingsPanel } from './SettingsPanel'
import { ShellSkeleton } from './ShellSkeleton'
import { SPIcon } from './SPIcon'
import { spGetAccent, spGetPalette } from './palette'
import { usePrefs } from './usePrefs'
import { useSelection } from './useSelection'
import { useKeyboardNav, type NavAction } from './useKeyboardNav'
import { groupPostsByDate, sortPosts } from './sortGroup'
import { useSavedPlusState } from './useSavedPlusState'
import {
  EMPTY_FILTER, authorFacets, filterKey, filterPosts, isFilterSaveable, tagCounts,
  SCOPE_LABELS, type Filter, type Scope, type TagMode,
} from './filters'
import { onDbError, type DbError } from '../lib/db'
import { downloadExport } from '../lib/exportImport'
import { findDuplicateGroups } from '../lib/hygiene'
import { makeView, type SavedView } from '../lib/views'
import { SORT_LABELS } from '../lib/prefs'
import { pageLooksLikeSavedPosts } from '../lib/scraper/selectors'
import { isTopFrame } from '../content/shared'
import type { BootHint } from '../lib/bootHint'
import type { LayoutMode } from '../content/bootstrap'
import type { StoredPost, Tag } from '../types/models'

/**
 * How many cards to put in the DOM at once.
 *
 * Combined with `content-visibility: auto` on `.post`, this keeps a thousand-post library
 * responsive without a virtualization dependency: the browser skips layout and paint for
 * off-screen cards, and the sentinel below extends the window as the user scrolls.
 */
const REVEAL_STEP = 60

/** Trailing debounce, so filtering the whole library doesn't run on every keystroke. */
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(t)
  }, [value, delayMs])
  return debounced
}

/**
 * The parts of the filter App owns directly.
 *
 * `query` is debounced separately and `unreadOnly` lives in prefs (it predates the rest and
 * is persisted on its own), so those two are folded in when the full Filter is assembled.
 */
type ViewState = Omit<Filter, 'query' | 'unreadOnly'>

type Props = {
  hostRoot: ShadowRoot
  /** Switch the host between staying out of LinkedIn's way and owning its column.
   * `shell-syncing` is `shell` plus keeping LinkedIn's section laid out, which its
   * lazy renderer needs while a DOM sync is in flight. */
  setLayoutMode: (mode: LayoutMode) => void
  /** Synchronous localStorage hint, available before IndexedDB has answered. */
  bootHint: BootHint
}

const RELOAD_FLAG = 'sp.reloaded-for-index'

export function App({ hostRoot, setLayoutMode, bootHint }: Props) {
  const { prefs, set: setPref, reset: resetPrefs, resolvedTheme } = usePrefs()
  const state = useSavedPlusState()
  // Lazy useState rather than a ref: reading ref.current during render is a React
  // correctness violation, and this only needs to be a stable per-mount value.
  const [bus] = useState<EventTarget>(() => new EventTarget())
  // Frozen at mount and handed to every card, so relative ages ("3d") are computed rather
  // than read from the string LinkedIn rendered at scrape time — without any card reading
  // the clock during render. The shell doesn't outlive a page load by long enough for this
  // to drift by a visible unit.
  const [now] = useState(() => Date.now())

  const [query, setQuery] = useState('')
  // Filtering runs over the whole library on every keystroke; debouncing keeps typing
  // smooth without making the input itself laggy.
  const deferredQuery = useDebounced(query, 120)

  // Tag and author selections are restored from the synchronous prefs mirror, so a
  // returning user's filters are in place on the first frame rather than snapping in once
  // IndexedDB answers. The scope and the search box deliberately always start clean.
  const [view, setView] = useState<ViewState>(() => ({
    ...EMPTY_FILTER,
    tagIds: prefs.filter.tagIds,
    tagMode: prefs.filter.tagMode,
    untagged: prefs.filter.untagged,
    authorKeys: prefs.filter.authorKeys,
  }))

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [showStatsLocal, setShowStatsLocal] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cleanupOpen, setCleanupOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [unsaveOpen, setUnsaveOpen] = useState(false)
  const [editor, setEditor] = useState<{ id: string; kind: CardEditor } | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [activeViewId, setActiveViewId] = useState<string | null>(null)
  const selection = useSelection()
  const unreadOnly = prefs.unreadOnly
  // The reveal window resets whenever the list being shown changes. Deriving it from a
  // filter key rather than resetting it in an effect avoids a cascading re-render.
  const [reveal, setReveal] = useState({ key: '', count: REVEAL_STEP })
  const [dbError, setDbError] = useState<DbError | null>(null)
  // Assume a background sync will run on mount, so LinkedIn's section stays renderable
  // from the very first frame instead of being hidden and then un-hidden a tick later.
  // The unsave runner needs the same thing, for the same reason: it clicks native controls.
  const [nativeBusy, setNativeBusy] = useState(true)
  const [newCount, setNewCount] = useState(0)
  const indexStartedRef = useRef(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Storage failures used to surface only as unhandled rejections in the console. A full
  // quota is the realistic case and it silently stops every write, so it needs to be loud.
  useEffect(() => onDbError(setDbError), [])

  // Time-to-shell instrumentation. Read it in the console with:
  //   performance.getEntriesByType('measure').filter(m => m.name.startsWith('sp:'))
  const paintedRef = useRef(false)
  useEffect(() => {
    if (!state || paintedRef.current) return
    paintedRef.current = true
    performance.mark('sp:painted')
    try {
      performance.measure('sp:boot→painted', 'sp:boot', 'sp:painted')
      performance.measure('sp:mounted→painted', 'sp:mounted', 'sp:painted')
    } catch {
      // Marks are missing after a remount within the same document — not worth reporting.
    }
  }, [state])

  useEffect(() => {
    // Ramps differ per theme: the light ones put dark ink on a pale tint, which is
    // unreadable once the surface underneath is dark.
    const opt = spGetAccent(prefs.accent, resolvedTheme)
    const host = hostRoot.host as HTMLElement
    host.style.setProperty('--accent', opt.accent)
    host.style.setProperty('--accent-2', opt.tone)
    host.style.setProperty('--accent-ink', opt.tone)
    host.style.setProperty('--accent-soft', opt.soft)
    host.style.setProperty('--accent-tint', opt.tint)
  }, [prefs.accent, resolvedTheme, hostRoot])

  // Auto-start first-time indexing when state is hydrated and onboarding hasn't been completed.
  // The host is invisible during this phase (mount.ts mounted it with mode='modal-only')
  // so LinkedIn's center section stays visible and its React continues to render lazy-loaded
  // cards as the scraper clicks "Show more results".
  useEffect(() => {
    if (!state) return
    if (state.onboarded) return
    if (state.indexing) return
    if (indexStartedRef.current) return

    // A first index is the one thing that genuinely needs LinkedIn's own list. Arriving
    // by SPA navigation leaves the previous route's <main> in place with nothing to
    // scrape, so reload once to get the server-rendered page. The session flag makes a
    // reload loop impossible if the list is missing for some other reason.
    // Never from inside LinkedIn's interop frame: reloading *that* document just returns
    // it to the empty /preload/ shell, which blanks the page instead of fixing anything.
    if (isTopFrame() && !pageLooksLikeSavedPosts() && !sessionStorage.getItem(RELOAD_FLAG)) {
      sessionStorage.setItem(RELOAD_FLAG, '1')
      location.reload()
      return
    }

    indexStartedRef.current = true
    state.indexFirstTime(bus)
      .then(() => sessionStorage.removeItem(RELOAD_FLAG))
      .catch((err) => {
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

  // Drive the layout mode. This used to sit behind `await state.reconcile()`, which put
  // the reconcile's staged waits — 400 + 1000 + 2000 ms of them — directly in front of
  // the shell appearing. Nothing about painting our own UI depends on scraping LinkedIn's,
  // so the mode is now set the moment it's known and the sync runs behind it.
  useEffect(() => {
    if (!state) return // still hydrating; the mount-time boot-hint mode stands
    if (state.onboarded && !state.indexing) {
      setLayoutMode(nativeBusy ? 'shell-syncing' : 'shell')
    } else {
      setLayoutMode('overlay')
    }
  }, [state, nativeBusy, setLayoutMode])

  // Background reconcile against LinkedIn's currently-rendered cards (typically the top
  // 10), so posts saved since the last visit get picked up. Decoupled from paint.
  useEffect(() => {
    if (!state || !state.onboarded || state.indexing) return
    if (reconciledRef.current) return
    // `indexStartedRef` rather than `state.indexing`: the effect above starts a full sweep
    // synchronously, but its setIndexing(true) doesn't reach *this* render's state object —
    // so on the popup's ?sp-reindex=1 path both effects fired in the same commit and a full
    // sweep and an incremental sync ran concurrently, each driving LinkedIn's own pager and
    // each overwriting the other's abort controller.
    if (indexStartedRef.current) return
    reconciledRef.current = true
    setNativeBusy(true)
    state.reconcile()
      .then((n) => { if (n > 0) setNewCount(n) })
      .catch((err) => { console.error('[SavedPlus] background reconcile failed:', err) })
      .finally(() => setNativeBusy(false))
  }, [state])

  // Memoized so the empty-array fallbacks don't produce a new identity every render and
  // invalidate every downstream useMemo.
  const posts = useMemo(() => state?.posts ?? [], [state?.posts])
  const tags = useMemo(() => state?.tags ?? [], [state?.tags])
  const views = useMemo(() => state?.views ?? [], [state?.views])

  const tagsById = useMemo(
    () => Object.fromEntries(tags.map((t) => [t.id, t])) as Record<string, Tag>,
    [tags],
  )

  /** Everything still saved on LinkedIn — the denominator for stats, facets and counts. */
  const activePosts = useMemo(() => posts.filter((p) => !p.archivedAt), [posts])

  const stats = useMemo(() => ({
    total: activePosts.length,
    unread: activePosts.filter((p) => !p.isRead).length,
    tagged: activePosts.filter((p) => p.tagIds.length > 0).length,
    tags: tags.length,
  }), [activePosts, tags])

  const postsByTag = useMemo(() => tagCounts(posts), [posts])
  const untaggedCount = useMemo(
    () => activePosts.filter((p) => p.tagIds.length === 0).length,
    [activePosts],
  )
  // Computed over the unfiltered set on purpose: a facet whose counts shrink to match its
  // own selection can't tell you what to pick next.
  const facets = useMemo(() => authorFacets(activePosts), [activePosts])

  const pendingUnsave = useMemo(
    () => posts.filter((p) => p.pendingUnsave && !p.archivedAt),
    [posts],
  )

  const filter = useMemo<Filter>(
    () => ({ ...view, query: deferredQuery, unreadOnly }),
    [view, deferredQuery, unreadOnly],
  )

  const filtered = useMemo(
    () => sortPosts(filterPosts(posts, filter, tagsById), prefs.sort),
    [posts, filter, tagsById, prefs.sort],
  )

  const key = filterKey(filter, prefs.sort)
  const revealed = reveal.key === key ? reveal.count : REVEAL_STEP

  // Only the first slice is mounted; the sentinel at the end of the list extends it.
  const visible = useMemo(() => filtered.slice(0, revealed), [filtered, revealed])
  const groups = useMemo(
    () => (prefs.groupByDate ? groupPostsByDate(visible) : null),
    [visible, prefs.groupByDate],
  )

  const sentinelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || revealed >= filtered.length) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setReveal({ key, count: Math.min(revealed + REVEAL_STEP, filtered.length) })
      }
    }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [revealed, filtered.length, key])

  // ── Filter mutation ───────────────────────────────────────
  // Every change goes through here so the sticky part lands in prefs exactly once, and so
  // touching a filter by hand drops the "you are looking at a saved view" marker.
  // Computed outside the state updater on purpose: `setPref` is itself a setState, and a
  // React updater has to stay pure — the persistence has to happen here, in the event
  // handler, not while the next render is being computed.
  const updateView = useCallback((patch: Partial<ViewState>) => {
    const next = { ...view, ...patch }
    setView(next)
    setPref('filter', {
      tagIds: next.tagIds,
      tagMode: next.tagMode,
      untagged: next.untagged,
      authorKeys: next.authorKeys,
    })
    setActiveViewId(null)
  }, [view, setPref])

  const toggleTagFilter = useCallback((tagId: string) => {
    const has = view.tagIds.includes(tagId)
    // Picking a tag and asking for untagged at once matches nothing, so the two are
    // mutually exclusive rather than contradictory.
    updateView({
      tagIds: has ? view.tagIds.filter((x) => x !== tagId) : [...view.tagIds, tagId],
      untagged: false,
    })
  }, [view.tagIds, updateView])

  const clearFilters = useCallback(() => {
    setQuery('')
    updateView({
      tagIds: [], authorKeys: [], untagged: false, scope: 'active', pendingUnsaveOnly: false,
    })
  }, [updateView])

  const applySavedView = useCallback((saved: SavedView) => {
    setQuery(saved.filter.query)
    setView({
      tagIds: saved.filter.tagIds,
      tagMode: saved.filter.tagMode,
      untagged: saved.filter.untagged,
      authorKeys: saved.filter.authorKeys,
      scope: saved.filter.scope,
      pendingUnsaveOnly: saved.filter.pendingUnsaveOnly,
    })
    void setPref('unreadOnly', saved.filter.unreadOnly)
    void setPref('sort', saved.sort)
    setActiveViewId(saved.id)
  }, [setPref])

  // ── Selection ─────────────────────────────────────────────
  // The range logic needs the order on screen. A ref rather than a dependency keeps the
  // click handler stable, which is what lets PostCard's memo hold.
  const orderedIdsRef = useRef<string[]>([])
  useEffect(() => { orderedIdsRef.current = filtered.map((p) => p.id) }, [filtered])

  const onToggleSelect = useCallback((postId: string, range: boolean) => {
    selection.toggle(postId, orderedIdsRef.current, range)
  }, [selection])

  // Over every post, not just the visible ones: marking a selection read in the unread-only
  // view hides those very cards, and a bulk bar that then tagged nothing would be a trap.
  const selectedPosts = useMemo(
    () => posts.filter((p) => selection.selected.has(p.id)),
    [posts, selection.selected],
  )
  /** Tags every selected post carries — what the bulk popover shows as already applied. */
  const sharedTagIds = useMemo(() => {
    if (selectedPosts.length === 0) return []
    return selectedPosts
      .map((p) => p.tagIds)
      .reduce((acc, ids) => acc.filter((id) => ids.includes(id)))
  }, [selectedPosts])

  const exitSelectMode = useCallback(() => {
    setSelectMode(false)
    selection.clear()
  }, [selection])

  // ── Keyboard ──────────────────────────────────────────────
  const onOpenEditor = useCallback((postId: string, kind: CardEditor | null) => {
    setEditor(kind ? { id: postId, kind } : null)
    if (kind) setFocusId(postId)
  }, [])

  const modalOpen = settingsOpen || cleanupOpen || unsaveOpen || sheetOpen

  const onNavAction = useCallback((action: NavAction) => {
    if (action === 'escape') {
      // Innermost thing first, so one key backs out of exactly one layer.
      if (editor) { setEditor(null); return }
      if (sheetOpen) { setSheetOpen(false); return }
      if (unsaveOpen) { setUnsaveOpen(false); return }
      if (cleanupOpen) { setCleanupOpen(false); return }
      if (settingsOpen) { setSettingsOpen(false); return }
      if (selection.count > 0) { selection.clear(); return }
      if (selectMode) { setSelectMode(false); return }
      if (query) { setQuery(''); return }
      searchInputRef.current?.blur()
      return
    }
    if (action === 'help') { setSheetOpen((o) => !o); return }
    if (modalOpen) return
    if (action === 'search') {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
      return
    }

    if (action === 'next' || action === 'prev' || action === 'first' || action === 'last') {
      if (filtered.length === 0) return
      const at = focusId ? filtered.findIndex((p) => p.id === focusId) : -1
      let target: number
      if (action === 'first') target = 0
      else if (action === 'last') target = filtered.length - 1
      else if (at === -1) target = 0
      else target = Math.min(filtered.length - 1, Math.max(0, at + (action === 'next' ? 1 : -1)))
      const next = filtered[target]
      setFocusId(next.id)
      // Walking past the reveal window has to extend it, or `j` stops at post 60.
      if (target >= revealed) {
        setReveal({ key, count: Math.min(target + REVEAL_STEP, filtered.length) })
      }
      return
    }

    const at = focusId ? filtered.findIndex((p) => p.id === focusId) : -1
    const post = at === -1 ? null : filtered[at]
    if (!post || !state) return
    switch (action) {
      case 'toggle-read':
        // Marking read in the unread-only view drops the post out of the list, so the cursor
        // moves on first — otherwise `e e e` marks one post and then does nothing.
        if (unreadOnly && !post.isRead) {
          const next = filtered[at + 1] ?? filtered[at - 1] ?? null
          setFocusId(next?.id ?? null)
        }
        state.toggleRead(post.id)
        break
      case 'tags': setEditor({ id: post.id, kind: 'tags' }); break
      case 'notes': setEditor({ id: post.id, kind: 'notes' }); break
      case 'open':
        if (post.permalink) window.open(post.permalink, '_blank', 'noopener,noreferrer')
        break
      case 'select':
        setSelectMode(true)
        selection.toggle(post.id, orderedIdsRef.current, false)
        break
    }
  }, [
    editor, sheetOpen, unsaveOpen, cleanupOpen, settingsOpen, selection, selectMode, query,
    modalOpen, filtered, focusId, revealed, key, state, unreadOnly,
  ])

  useKeyboardNav(hostRoot, onNavAction, !!state && state.onboarded && !state.indexing)

  // Keep the keyboard cursor on screen. `block: 'nearest'` so a card that's already visible
  // doesn't jump the page around.
  useEffect(() => {
    if (!focusId) return
    const el = hostRoot.querySelector<HTMLElement>(`[data-sp-post-id="${CSS.escape(focusId)}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [focusId, hostRoot, revealed])

  // ── Cleanup counts ────────────────────────────────────────
  // Duplicate grouping compares every post against every other, so it only runs while the
  // cleanup panel is actually open. The flags on each row are what the rest of the UI reads.
  const duplicateGroups = useMemo(
    () => (cleanupOpen ? findDuplicateGroups(posts) : []),
    [cleanupOpen, posts],
  )
  const flaggedDead = useMemo(() => posts.filter((p) => p.deletedOnLinkedIn), [posts])
  const archivedPosts = useMemo(() => posts.filter((p) => p.archivedAt), [posts])
  const cleanupCounts: CleanupCounts = {
    dead: flaggedDead.length,
    duplicates: duplicateGroups.reduce((n, g) => n + g.copies.length, 0),
    duplicateGroups: duplicateGroups.length,
    archived: archivedPosts.length,
    pendingUnsave: pendingUnsave.length,
    total: posts.length,
  }
  const needsCleanup =
    flaggedDead.length > 0 ||
    posts.some((p) => p.duplicateOf) ||
    pendingUnsave.length > 0

  if (!state) {
    // Hydrating from IndexedDB. A returning user is already looking at our column, so
    // paint the shell's chrome and skeleton rows now rather than leaving it blank for the
    // length of a getAll() over the whole index. A first-run user sees nothing here
    // because the host is still invisible.
    return bootHint.onboarded ? <ShellSkeleton rows={bootHint.postCount} /> : null
  }

  // Retry after a failed index. indexStartedRef is what guards against double-starting,
  // so it has to be released before we can run again.
  const onRetryIndex = () => {
    indexStartedRef.current = true
    state.indexFirstTime(bus).catch((err) => console.error('[SavedPlus] retry index failed:', err))
  }

  // Escape hatch out of a failed index: mark onboarded so the shell renders with whatever
  // was captured, plus its own "Re-index" call to action.
  const onDismissIndex = () => state.markOnboarded()

  // First-time index phase OR active re-index: render only the modal overlay. LinkedIn's
  // center section is fully visible and rendered behind us so its React can fetch + render
  // new cards as our scraper clicks the "Show more results" button.
  if (!state.onboarded || state.indexing) {
    return (
      <OnboardingOverlay
        bus={bus}
        onDone={state.markOnboarded}
        onRetry={onRetryIndex}
        onDismiss={onDismissIndex}
      />
    )
  }

  const onSelectTagFromCard = (tagId: string) => {
    toggleTagFilter(tagId)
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
    if (!confirm(
      'Re-scan every saved post from LinkedIn?\n\n' +
      'Your tags, read marks and notes are kept — this only refreshes what was scraped ' +
      'and picks up anything new. Posts you have unsaved on LinkedIn move to the archive.',
    )) return
    indexStartedRef.current = true
    state.reindex(bus).catch((err) => console.error('[SavedPlus] reindex failed:', err))
  }

  // ── Bulk actions ──────────────────────────────────────────
  const selectedIds = selectedPosts.map((p) => p.id)

  const onBulkStageUnsave = () => {
    if (selectedIds.length === 0) return
    if (!confirm(
      `Stage ${selectedIds.length} post${selectedIds.length === 1 ? '' : 's'} to unsave on LinkedIn?\n\n` +
      'Nothing is removed yet — they stay in the list, marked, until you run "Apply on ' +
      'LinkedIn". Applying keeps them here in your archive with their tags and notes.',
    )) return
    state.stageUnsave(selectedIds, true)
    exitSelectMode()
  }

  const onExportSelection = () => {
    const urns = new Set(selectedPosts.map((p) => p.urn))
    void downloadExport({ urns }).catch((err) =>
      console.error('[SavedPlus] export selection failed:', err))
  }

  /** The unsave runner drives native cards, so LinkedIn's column has to stay laid out. */
  const onOpenUnsaveRunner = () => {
    setCleanupOpen(false)
    setNativeBusy(true)
    setUnsaveOpen(true)
  }

  const onCloseUnsaveRunner = () => {
    setUnsaveOpen(false)
    setNativeBusy(false)
  }

  // ── Filter chips ──────────────────────────────────────────
  const chips: FilterChip[] = []
  for (const tagId of view.tagIds) {
    const tag = tagsById[tagId]
    if (!tag) continue
    chips.push({
      key: `tag:${tagId}`,
      label: tag.label,
      palette: spGetPalette(tag, prefs.tagColorMode),
      onRemove: () => toggleTagFilter(tagId),
    })
  }
  if (view.tagIds.length > 1) {
    chips.push({
      key: 'mode',
      label: view.tagMode === 'all' ? 'all tags' : 'any tag',
      icon: 'filter',
      onRemove: () => updateView({ tagMode: view.tagMode === 'all' ? 'any' : 'all' }),
    })
  }
  if (view.untagged) {
    chips.push({
      key: 'untagged',
      label: 'Untagged',
      icon: 'tag',
      onRemove: () => updateView({ untagged: false }),
    })
  }
  for (const authorKey of view.authorKeys) {
    const facet = facets.find((f) => f.key === authorKey)
    chips.push({
      key: `author:${authorKey}`,
      label: facet?.label ?? authorKey,
      icon: 'users',
      onRemove: () => updateView({ authorKeys: view.authorKeys.filter((k) => k !== authorKey) }),
    })
  }
  if (view.scope !== 'active') {
    chips.push({
      key: 'scope',
      label: SCOPE_LABELS[view.scope],
      icon: view.scope === 'archived' ? 'bookmark' : view.scope === 'dead' ? 'alert' : 'copy',
      onRemove: () => updateView({ scope: 'active' }),
    })
  }
  if (view.pendingUnsaveOnly) {
    chips.push({
      key: 'pending',
      label: 'Staged to unsave',
      icon: 'bookmark-x',
      onRemove: () => updateView({ pendingUnsaveOnly: false }),
    })
  }

  const renderCard = (post: StoredPost) => (
    <PostCard
      key={post.id}
      post={post}
      tags={tags}
      query={deferredQuery}
      density={prefs.density}
      readStyle={prefs.readStyle}
      tagColorMode={prefs.tagColorMode}
      onToggleRead={state.toggleRead}
      onAddTag={state.addTag}
      onRemoveTag={state.removeTag}
      onCreateTag={state.createTag}
      onSelectTag={onSelectTagFromCard}
      onExpand={onExpand}
      expanded={expandedIds.has(post.id)}
      editor={editor?.id === post.id ? editor.kind : null}
      onOpenEditor={onOpenEditor}
      onSetNotes={state.setNotes}
      onStageUnsave={(postId, on) => state.stageUnsave([postId], on)}
      selectMode={selectMode}
      selected={selection.selected.has(post.id)}
      onToggleSelect={onToggleSelect}
      focused={focusId === post.id}
      now={now}
    />
  )

  const scopeTab = (scope: Scope, label: string, count: number) => (
    <button
      className={'posts-tab' + (view.scope === scope ? ' active' : '')}
      onClick={() => updateView({ scope })}
      type="button"
      title={`${count} post${count === 1 ? '' : 's'}`}
    >
      {label}
      {count > 0 && <span className="posts-tab-count">{count}</span>}
    </button>
  )

  return (
    <div className={'sp-shell' + (prefs.tagsPosition === 'right' ? ' tags-right' : '')}>
      <div className="col-side">
        <TagsPanel
          tags={tags}
          activeTagIds={view.tagIds}
          tagMode={view.tagMode}
          untagged={view.untagged}
          onToggleTag={toggleTagFilter}
          onSetTagMode={(mode: TagMode) => updateView({ tagMode: mode })}
          onToggleUntagged={() => updateView({ untagged: !view.untagged, tagIds: [] })}
          onClearTags={() => updateView({ tagIds: [], untagged: false })}
          onCreate={state.createTag}
          onDelete={state.deleteTag}
          onRename={state.renameTag}
          onRecolor={state.recolorTag}
          onMerge={state.mergeTags}
          onReorder={state.reorderTags}
          postsByTag={postsByTag}
          untaggedCount={untaggedCount}
          totalCount={activePosts.length}
          tagColorMode={prefs.tagColorMode}
        />

        {prefs.showAuthors && (
          <AuthorPanel
            facets={facets}
            selected={view.authorKeys}
            onToggle={(authorKey) => updateView({
              authorKeys: view.authorKeys.includes(authorKey)
                ? view.authorKeys.filter((k) => k !== authorKey)
                : [...view.authorKeys, authorKey],
            })}
            onClear={() => updateView({ authorKeys: [] })}
            onHide={() => setPref('showAuthors', false)}
          />
        )}

        <ViewsPanel
          views={views}
          currentFilter={isFilterSaveable(filter) ? filter : null}
          activeViewId={activeViewId}
          onApply={applySavedView}
          onSave={(name) => {
            const saved = makeView(name, filter, prefs.sort)
            state.addView(saved)
            setActiveViewId(saved.id)
          }}
          onDelete={state.removeView}
          tagLabels={(ids) => ids.map((id) => tagsById[id]?.label ?? '?').join(', ')}
        />
      </div>

      <div className="col-center">
        <div className="center-card">
          {dbError && (
            <div className="sp-db-error" role="alert">
              <strong>
                {dbError.kind === 'quota'
                  ? 'Local storage is full.'
                  : 'Local storage error.'}
              </strong>{' '}
              {dbError.kind === 'quota'
                ? 'New posts, tags and read marks are not being saved. Export a backup, then free up browser storage for linkedin.com.'
                : `${dbError.op} failed: ${dbError.message}`}
              <button onClick={() => setDbError(null)} aria-label="Dismiss">
                <SPIcon name="x" size={11} stroke={2.4} />
              </button>
            </div>
          )}
          <div className="posts-header">
            <div className="posts-header-top">
              <h1 className="posts-title">Saved Posts</h1>
              <button
                className="posts-icon-btn posts-keys"
                onClick={() => setSheetOpen(true)}
                title="Keyboard shortcuts (?)"
                aria-label="Keyboard shortcuts"
              >
                <SPIcon name="command" size={15} stroke={1.8} />
              </button>
              <button
                className={'posts-icon-btn posts-cleanup' + (needsCleanup ? ' has-dot' : '')}
                onClick={() => setCleanupOpen(true)}
                title="Cleanup — duplicates, unavailable posts, archive"
                aria-label="Cleanup"
              >
                <SPIcon name="sparkles" size={15} stroke={1.8} />
              </button>
              <button
                className="posts-icon-btn posts-settings"
                onClick={() => setSettingsOpen(true)}
                title="Settings"
                aria-label="Settings"
              >
                <SPIcon name="settings" size={15} stroke={1.8} />
              </button>
            </div>
            <div className="posts-tabs">
              {scopeTab('active', 'All', activePosts.length)}
              {scopeTab('archived', 'Archive', archivedPosts.length)}
              <button
                className={'posts-tab' + (selectMode ? ' active' : '')}
                onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
                type="button"
                title="Bulk select (x)"
              >
                <SPIcon name={selectMode ? 'check-square' : 'square'} size={12} stroke={1.9} />
                Select
              </button>
              <label className="posts-sort" title="Sort order">
                <SPIcon name="filter" size={12} stroke={2} />
                <select value={prefs.sort} onChange={(e) => setPref('sort', e.target.value as typeof prefs.sort)}>
                  {Object.entries(SORT_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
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
            chips={chips}
            onClearAll={clearFilters}
            onToggleUnread={() => setPref('unreadOnly', !unreadOnly)}
            unreadOnly={unreadOnly}
            resultCount={filtered.length}
            totalCount={activePosts.length}
            hostRoot={hostRoot}
            inputRef={searchInputRef}
            onReindex={onReindex}
            indexing={state.indexing}
          />

          {newCount > 0 && (
            <div className="sp-new-pill">
              <SPIcon name="check-circle" size={13} stroke={2} />
              {newCount} new post{newCount === 1 ? '' : 's'} picked up since your last visit
              <button onClick={() => setNewCount(0)} aria-label="Dismiss">
                <SPIcon name="x" size={11} stroke={2.4} />
              </button>
            </div>
          )}

          {pendingUnsave.length > 0 && (
            <div className="sp-warn-pill">
              <SPIcon name="bookmark-x" size={13} stroke={2} />
              {pendingUnsave.length} post{pendingUnsave.length === 1 ? '' : 's'} staged to unsave
              {' — still saved on LinkedIn.'}
              <button className="sp-warn-pill-btn" onClick={onOpenUnsaveRunner}>
                Apply on LinkedIn
              </button>
              <button
                className="sp-warn-pill-btn"
                onClick={() => updateView({ pendingUnsaveOnly: !view.pendingUnsaveOnly })}
              >
                {view.pendingUnsaveOnly ? 'Show all' : 'Review'}
              </button>
              <button
                onClick={() => state.stageUnsave(pendingUnsave.map((p) => p.id), false)}
                aria-label="Clear the staged unsaves"
                title="Keep them all saved"
              >
                <SPIcon name="x" size={11} stroke={2.4} />
              </button>
            </div>
          )}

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
                          onClick={() => { clearFilters(); setPref('unreadOnly', false) }}
                          style={{ color: 'var(--accent-ink)', textDecoration: 'underline' }}
                        >
                          clear filters
                        </button>
                      </>
                    )}
                </div>
              </div>
            ) : (
              <>
                {groups
                  ? groups.map((g) => (
                      <div className="post-group" key={g.key}>
                        {/* .divider-label was designed in the prototype and never rendered —
                            there was no real post date to group by until postedAt existed. */}
                        <div className="divider-label">{g.label}</div>
                        {g.posts.map(renderCard)}
                      </div>
                    ))
                  : visible.map(renderCard)}
                {revealed < filtered.length && (
                  <div ref={sentinelRef} className="posts-sentinel">
                    Loading {Math.min(REVEAL_STEP, filtered.length - revealed)} more…
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {selectMode && (
        <SelectionBar
          count={selection.count}
          filteredCount={filtered.length}
          tags={tags}
          tagColorMode={prefs.tagColorMode}
          sharedTagIds={sharedTagIds}
          onToggleTag={(tagId, on) => state.bulkSetTag(selectedIds, tagId, on)}
          onCreateTag={(label) => {
            const tag = state.createTag({ label })
            state.bulkSetTag(selectedIds, tag.id, true)
          }}
          onSetRead={(isRead) => state.bulkSetRead(selectedIds, isRead)}
          onStageUnsave={onBulkStageUnsave}
          onExport={onExportSelection}
          onSelectAll={() => selection.set(filtered.map((p) => p.id))}
          onClear={selection.clear}
          onExit={exitSelectMode}
        />
      )}

      {sheetOpen && <ShortcutSheet onClose={() => setSheetOpen(false)} />}

      {cleanupOpen && (
        <CleanupPanel
          counts={cleanupCounts}
          onReview={(scope) => { updateView({ scope }); setCleanupOpen(false) }}
          onReviewPending={() => { updateView({ pendingUnsaveOnly: true }); setCleanupOpen(false) }}
          onMergeDuplicates={() => state.mergeDuplicates(duplicateGroups)}
          onDeleteDead={() => state.deleteForever(flaggedDead.map((p) => p.urn))}
          onDeleteArchived={() => state.deleteForever(archivedPosts.map((p) => p.urn))}
          onRecheck={state.refreshHygiene}
          onApplyUnsaves={onOpenUnsaveRunner}
          onClose={() => setCleanupOpen(false)}
        />
      )}

      {unsaveOpen && (
        <UnsaveRunner
          count={pendingUnsave.length}
          onApply={state.applyUnsave}
          onClose={onCloseUnsaveRunner}
        />
      )}

      {settingsOpen && (
        <SettingsPanel
          prefs={prefs}
          set={setPref}
          reset={resetPrefs}
          onClose={() => setSettingsOpen(false)}
          onImported={() => { void state.reloadAll() }}
          onOpenCleanup={() => { setSettingsOpen(false); setCleanupOpen(true) }}
          onOpenShortcuts={() => { setSettingsOpen(false); setSheetOpen(true) }}
          lastSync={state.lastSync}
        />
      )}
    </div>
  )
}
