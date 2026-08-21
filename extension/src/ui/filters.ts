/**
 * The filter model.
 *
 * Pulled out of App.tsx as a pure module, both because the rules stopped being a one-liner
 * once tags could be combined and because this is the part worth unit-testing without a
 * browser (`npm run test:unit`).
 *
 * The whole predicate runs over every post on every keystroke, so it stays cheap: no
 * allocation per post, no lowercasing (the haystack is precomputed at write time), and the
 * discriminating checks first.
 */

import type { StoredPost, Tag } from '../types/models'

/** How several selected tags combine. */
export type TagMode = 'any' | 'all'

/**
 * Which slice of the library the list is showing.
 *
 * `active` is the normal view. `archived` is what was unsaved on LinkedIn but kept here.
 * `duplicates` and `dead` are the cleanup views, entered from the cleanup panel — they
 * deliberately ignore the unread filter, because hiding read posts from a cleanup list
 * hides exactly the rows you are trying to clean up.
 */
export type Scope = 'active' | 'archived' | 'duplicates' | 'dead'

export type Filter = {
  query: string
  tagIds: string[]
  tagMode: TagMode
  /** Mutually exclusive with `tagIds` in the UI: posts carrying no tags at all. */
  untagged: boolean
  authorKeys: string[]
  unreadOnly: boolean
  scope: Scope
  /** Only the posts staged for unsaving. Layered on top of any scope. */
  pendingUnsaveOnly: boolean
}

export const EMPTY_FILTER: Filter = {
  query: '',
  tagIds: [],
  tagMode: 'any',
  untagged: false,
  authorKeys: [],
  unreadOnly: false,
  scope: 'active',
  pendingUnsaveOnly: false,
}

export const SCOPE_LABELS: Record<Scope, string> = {
  active: 'All',
  archived: 'Archive',
  duplicates: 'Duplicates',
  dead: 'Unavailable',
}

function inScope(post: StoredPost, scope: Scope): boolean {
  switch (scope) {
    case 'active': return !post.archivedAt
    case 'archived': return !!post.archivedAt
    case 'duplicates': return !!post.duplicateOf
    case 'dead': return !!post.deletedOnLinkedIn
  }
}

/** Cleanup scopes are about finding rows, not about reading them. */
function scopeHonoursUnread(scope: Scope): boolean {
  return scope === 'active' || scope === 'archived'
}

/**
 * `needle` must already be lowercased and trimmed by the caller — this runs once per post
 * per keystroke, and an earlier version rebuilt and lowercased a fresh concatenated
 * haystack for every post on every one of those calls.
 */
export function searchMatch(
  post: StoredPost,
  tagsById: Record<string, Tag>,
  needle: string,
): boolean {
  if (!needle) return true
  if (post.searchBlob.includes(needle)) return true
  // Tag labels are matched separately rather than baked into searchBlob, so renaming a
  // tag doesn't mean rewriting every post that carries it.
  return post.tagIds.some((id) => tagsById[id]?.labelKey.includes(needle))
}

export function filterPosts(
  posts: StoredPost[],
  filter: Filter,
  tagsById: Record<string, Tag>,
): StoredPost[] {
  const needle = filter.query.toLowerCase().trim()
  const honourUnread = filter.unreadOnly && scopeHonoursUnread(filter.scope)
  const { tagIds, tagMode, authorKeys, untagged, scope, pendingUnsaveOnly } = filter

  return posts.filter((p) => {
    if (!inScope(p, scope)) return false
    if (pendingUnsaveOnly && !p.pendingUnsave) return false
    if (honourUnread && p.isRead) return false
    if (untagged && p.tagIds.length > 0) return false
    if (tagIds.length > 0) {
      const hit = tagMode === 'all'
        ? tagIds.every((id) => p.tagIds.includes(id))
        : tagIds.some((id) => p.tagIds.includes(id))
      if (!hit) return false
    }
    if (authorKeys.length > 0 && !authorKeys.includes(p.authorKey)) return false
    return searchMatch(p, tagsById, needle)
  })
}

/** Anything narrowing the default view, which is what the "clear filters" affordance keys off. */
export function isFilterNarrowed(filter: Filter): boolean {
  return (
    !!filter.query ||
    filter.tagIds.length > 0 ||
    filter.authorKeys.length > 0 ||
    filter.untagged ||
    filter.unreadOnly ||
    filter.pendingUnsaveOnly ||
    filter.scope !== 'active'
  )
}

/**
 * Is there anything here worth saving as a view?
 *
 * Deliberately ignores `unreadOnly`, which is on by default — otherwise the "save this
 * view" affordance would be offered permanently, against the default view.
 */
export function isFilterSaveable(filter: Filter): boolean {
  return (
    !!filter.query.trim() ||
    filter.tagIds.length > 0 ||
    filter.authorKeys.length > 0 ||
    filter.untagged ||
    filter.pendingUnsaveOnly ||
    filter.scope !== 'active'
  )
}

/** Identity of the current result set, used to reset the reveal window without an effect. */
export function filterKey(filter: Filter, sort: string): string {
  return [
    filter.query,
    filter.tagIds.join(','),
    filter.tagMode,
    filter.untagged ? 'u' : '',
    filter.authorKeys.join(','),
    filter.unreadOnly ? 'r' : '',
    filter.pendingUnsaveOnly ? 'p' : '',
    filter.scope,
    sort,
  ].join('|')
}

export type AuthorFacet = { key: string; label: string; count: number }

/**
 * Authors present in a set of posts, most-saved first.
 *
 * Grouped by `authorKey` rather than by display name: the same person can be scraped as
 * "Luis V." and "Luis V" across LinkedIn's own markup changes, and the facet should still
 * be one row. The label shown is whichever spelling appears most often.
 */
export function authorFacets(posts: StoredPost[]): AuthorFacet[] {
  const byKey = new Map<string, { count: number; labels: Map<string, number> }>()
  for (const p of posts) {
    const key = p.authorKey || p.author.toLowerCase()
    if (!key) continue
    let entry = byKey.get(key)
    if (!entry) {
      entry = { count: 0, labels: new Map() }
      byKey.set(key, entry)
    }
    entry.count += 1
    const label = p.author || key
    entry.labels.set(label, (entry.labels.get(label) ?? 0) + 1)
  }

  const out: AuthorFacet[] = []
  for (const [key, entry] of byKey) {
    let label = key
    let best = -1
    for (const [candidate, n] of entry.labels) {
      if (n > best) { best = n; label = candidate }
    }
    out.push({ key, label, count: entry.count })
  }
  return out.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

/** Tag counts over the posts a filter would otherwise be applied to (archived excluded). */
export function tagCounts(posts: StoredPost[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const p of posts) {
    if (p.archivedAt) continue
    for (const id of p.tagIds) out[id] = (out[id] || 0) + 1
  }
  return out
}
