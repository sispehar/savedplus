/**
 * User preferences.
 *
 * These all existed in the design prototype's tweaks panel and then shipped frozen —
 * `useState(DEFAULT_PREFS)` with no setter — so density, accent, read style and tag
 * colouring were unreachable. This makes them real, and persists them.
 *
 * Canonical storage is IndexedDB `meta`, so a backup carries them. A localStorage mirror
 * is read synchronously at mount: theme and density affect the first frame, and waiting
 * for IndexedDB would mean painting the wrong one and correcting it.
 */

import { getMeta, setMeta } from './db'
import type { TagMode } from '../ui/filters'

export type Density = 'compact' | 'regular'
export type ReadStyle = 'dim' | 'strike' | 'collapse' | 'badge'
export type TagColorMode = 'auto' | 'neutral'
export type Theme = 'auto' | 'light' | 'dark'
export type TagsPosition = 'left' | 'right'

export type SortKey =
  | 'saved-desc'
  | 'saved-asc'
  | 'posted-desc'
  | 'posted-asc'
  | 'author'
  | 'longest'

export const SORT_LABELS: Record<SortKey, string> = {
  'saved-desc': 'Recently saved',
  'saved-asc': 'Oldest saved',
  'posted-desc': 'Recently posted',
  'posted-asc': 'Oldest posted',
  author: 'Author A–Z',
  longest: 'Longest read',
}

/**
 * The sticky part of the filter.
 *
 * Deliberately not the whole thing: a search box that still has last week's query in it is
 * a bug report waiting to happen, and neither is the archive or a cleanup view somewhere to
 * strand someone on load. Tag and author selections are what cost effort to rebuild.
 */
export type PersistedFilter = {
  tagIds: string[]
  tagMode: TagMode
  untagged: boolean
  authorKeys: string[]
}

export type Prefs = {
  accent: string
  density: Density
  readStyle: ReadStyle
  tagColorMode: TagColorMode
  tagsPosition: TagsPosition
  theme: Theme
  showStats: boolean
  sort: SortKey
  groupByDate: boolean
  /** Part of the view, and worth remembering between visits like any other filter. */
  unreadOnly: boolean
  /** The author facet panel takes real space in the side column; it's opt-out. */
  showAuthors: boolean
  /**
   * Use LinkedIn's own saved-items request to read the list, rather than clicking through
   * the page.
   *
   * Both routes read the same list with the same session; they differ in how. The API route
   * replays the request the page itself just made, which is far faster and returns complete
   * post bodies (the DOM only ever exposes a three-line clamp). The DOM route drives
   * LinkedIn's own "Show more results" button — slower, and it can only see what the page
   * renders, but it is literally the same thing a person clicking would do.
   *
   * Exposed because that difference is the user's to weigh, not ours: LinkedIn's User
   * Agreement prohibits automated access, and the API route is the part of this extension
   * that most clearly is. `chooseSource` has always taken this flag; nothing passed it, so
   * its own 'API disabled in settings' fallback reason was unreachable.
   */
  useApi: boolean
  filter: PersistedFilter
}

export const EMPTY_PERSISTED_FILTER: PersistedFilter = {
  tagIds: [],
  tagMode: 'any',
  untagged: false,
  authorKeys: [],
}

export const DEFAULT_PREFS: Prefs = {
  accent: '#0e7c66',
  density: 'regular',
  readStyle: 'collapse',
  tagColorMode: 'auto',
  tagsPosition: 'left',
  theme: 'auto',
  showStats: true,
  sort: 'saved-desc',
  groupByDate: false,
  unreadOnly: true,
  showAuthors: true,
  // On, which is what the extension has always done. Turning it off makes a full sweep of a
  // large library minutes rather than seconds, so defaulting it off would be a real product
  // regression — the choice is now the user's, and the store listing says which route ships
  // enabled.
  useApi: true,
  filter: EMPTY_PERSISTED_FILTER,
}

const META_KEY = 'prefs'
const CACHE_KEY = 'sp.prefs.v1'

function coerce(raw: unknown): Prefs {
  if (!raw || typeof raw !== 'object') return DEFAULT_PREFS
  const p = raw as Partial<Prefs>
  // Field-by-field so a stale or hand-edited value can never produce an invalid pref.
  return {
    accent: typeof p.accent === 'string' ? p.accent : DEFAULT_PREFS.accent,
    density: p.density === 'compact' ? 'compact' : 'regular',
    readStyle: ['dim', 'strike', 'collapse', 'badge'].includes(p.readStyle as string)
      ? (p.readStyle as ReadStyle) : DEFAULT_PREFS.readStyle,
    tagColorMode: p.tagColorMode === 'neutral' ? 'neutral' : 'auto',
    tagsPosition: p.tagsPosition === 'right' ? 'right' : 'left',
    theme: ['auto', 'light', 'dark'].includes(p.theme as string)
      ? (p.theme as Theme) : DEFAULT_PREFS.theme,
    showStats: typeof p.showStats === 'boolean' ? p.showStats : DEFAULT_PREFS.showStats,
    sort: (p.sort && p.sort in SORT_LABELS ? p.sort : DEFAULT_PREFS.sort) as SortKey,
    groupByDate: typeof p.groupByDate === 'boolean' ? p.groupByDate : DEFAULT_PREFS.groupByDate,
    unreadOnly: typeof p.unreadOnly === 'boolean' ? p.unreadOnly : DEFAULT_PREFS.unreadOnly,
    showAuthors: typeof p.showAuthors === 'boolean' ? p.showAuthors : DEFAULT_PREFS.showAuthors,
    useApi: typeof p.useApi === 'boolean' ? p.useApi : DEFAULT_PREFS.useApi,
    filter: coercePersistedFilter(p.filter),
  }
}

function coercePersistedFilter(raw: unknown): PersistedFilter {
  if (!raw || typeof raw !== 'object') return EMPTY_PERSISTED_FILTER
  const f = raw as Partial<PersistedFilter>
  const ids = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 64) : []
  return {
    tagIds: ids(f.tagIds),
    tagMode: f.tagMode === 'all' ? 'all' : 'any',
    untagged: f.untagged === true,
    authorKeys: ids(f.authorKeys),
  }
}

/** Synchronous, for the first frame. May be one write behind IndexedDB; never wrong enough to matter. */
export function readPrefsSync(): Prefs {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? coerce(JSON.parse(raw)) : DEFAULT_PREFS
  } catch {
    return DEFAULT_PREFS
  }
}

export async function loadPrefs(): Promise<Prefs> {
  const stored = await getMeta<Prefs>(META_KEY)
  const prefs = coerce(stored)
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(prefs)) } catch { /* non-fatal */ }
  return prefs
}

export async function savePrefs(prefs: Prefs): Promise<void> {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(prefs)) } catch { /* non-fatal */ }
  await setMeta(META_KEY, prefs)
}

/** Resolve `auto` against the OS, and against LinkedIn's own theme when it has one. */
export function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'auto') return theme
  const attr = document.documentElement.getAttribute('data-theme')
  if (attr === 'dark' || attr === 'light') return attr
  if (document.documentElement.classList.contains('theme--dark')) return 'dark'
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
