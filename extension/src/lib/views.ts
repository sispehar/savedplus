/**
 * Saved views — a named filter set.
 *
 * Once a library is large enough to need multi-tag filters and author facets, rebuilding
 * the same combination by hand every visit is the actual friction. A view stores the whole
 * filter plus the sort, lives in `meta` so a backup carries it, and is applied wholesale.
 *
 * Everything is coerced field by field on read: these rows survive schema changes, backup
 * restores and hand-editing, and a malformed one must degrade to a sane view rather than
 * crash the shell that renders it.
 */

import { getMeta, setMeta } from './db'
import { SORT_LABELS, type SortKey } from './prefs'
import { EMPTY_FILTER, type Filter, type Scope, type TagMode } from '../ui/filters'

export type SavedView = {
  id: string
  name: string
  filter: Filter
  sort: SortKey
  createdAt: number
}

const META_KEY = 'savedViews'
const MAX_VIEWS = 40

const SCOPES: Scope[] = ['active', 'archived', 'duplicates', 'dead']

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
}

export function coerceFilter(raw: unknown): Filter {
  if (!raw || typeof raw !== 'object') return EMPTY_FILTER
  const f = raw as Partial<Filter>
  return {
    query: typeof f.query === 'string' ? f.query : '',
    tagIds: strings(f.tagIds),
    tagMode: (f.tagMode === 'all' ? 'all' : 'any') as TagMode,
    untagged: f.untagged === true,
    authorKeys: strings(f.authorKeys),
    unreadOnly: f.unreadOnly === true,
    scope: SCOPES.includes(f.scope as Scope) ? (f.scope as Scope) : 'active',
    pendingUnsaveOnly: f.pendingUnsaveOnly === true,
  }
}

export function coerceViews(raw: unknown): SavedView[] {
  if (!Array.isArray(raw)) return []
  const out: SavedView[] = []
  for (const row of raw.slice(0, MAX_VIEWS)) {
    if (!row || typeof row !== 'object') continue
    const v = row as Partial<SavedView>
    const name = typeof v.name === 'string' ? v.name.trim() : ''
    if (!name) continue
    out.push({
      id: typeof v.id === 'string' && v.id ? v.id : makeViewId(name),
      name: name.slice(0, 40),
      filter: coerceFilter(v.filter),
      sort: (v.sort && v.sort in SORT_LABELS ? v.sort : 'saved-desc') as SortKey,
      createdAt: typeof v.createdAt === 'number' ? v.createdAt : 0,
    })
  }
  return out
}

export function makeViewId(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `v-${slug || 'view'}-${Math.random().toString(36).slice(2, 5)}`
}

export function makeView(name: string, filter: Filter, sort: SortKey): SavedView {
  return {
    id: makeViewId(name),
    name: name.trim().slice(0, 40),
    // Snapshot, not a reference: later edits to the live filter must not rewrite the view.
    filter: { ...filter, tagIds: [...filter.tagIds], authorKeys: [...filter.authorKeys] },
    sort,
    createdAt: Date.now(),
  }
}

export async function loadViews(): Promise<SavedView[]> {
  return coerceViews(await getMeta<unknown>(META_KEY))
}

export async function saveViews(views: SavedView[]): Promise<void> {
  await setMeta(META_KEY, views.slice(0, MAX_VIEWS))
}
