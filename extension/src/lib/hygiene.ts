/**
 * Index hygiene: posts that are dead on LinkedIn, and the same post saved twice.
 *
 * Both are found by looking at what's already stored rather than by asking LinkedIn
 * anything, which is why this is a pure module the sweep calls at the end and the cleanup
 * panel calls whenever it likes. Nothing here deletes: it flags, and the user decides.
 */

import { makeSearchBlob } from './postMerge'
import type { StoredPost } from '../types/models'

/**
 * What LinkedIn puts where a post used to be. Matched against the scraped body because
 * that's all a sweep gets — the card is still in the saved list, it just has no content.
 */
const DEAD_BODY_RE =
  /(no longer available|not available|has been (deleted|removed)|post was deleted|content unavailable|unable to (view|load) this post)/i

/**
 * A post the user can no longer read.
 *
 * Two shapes: LinkedIn says so in the body, or there is simply nothing left — no text, no
 * media, no link preview. A body under this length with no media is not a post; the real
 * ones in a saved list always carry something.
 */
export function looksDead(post: StoredPost): boolean {
  if (DEAD_BODY_RE.test(post.body)) return true
  const hasMedia = !!post.thumbnail || !!post.linkPreview
  return post.body.trim().length === 0 && !hasMedia && !post.author.trim()
}

/**
 * Shortest body worth comparing for duplicate detection.
 *
 * Short bodies collide honestly — "Congratulations!" is posted by thousands of people —
 * so anything below this is left alone rather than merged on a coincidence.
 */
const MIN_DUPLICATE_BODY = 60

/** How much of the body is compared. Enough to be distinctive, short enough to survive a truncated scrape. */
const DUPLICATE_BODY_CHARS = 400

/**
 * A content fingerprint, or null when the post is too thin to compare.
 *
 * Whitespace and case are normalized because the DOM scrape and the API return the same
 * text with different line breaks, and one post can legitimately be stored from either.
 */
export function contentKey(post: StoredPost): string | null {
  const body = post.body.replace(/\s+/g, ' ').trim().toLowerCase()
  if (body.length < MIN_DUPLICATE_BODY) return null
  const author = (post.authorKey || post.author.toLowerCase()).trim()
  return `${author}|${body.slice(0, DUPLICATE_BODY_CHARS)}`
}

export type DuplicateGroup = {
  key: string
  /** The row that keeps the user's data. */
  canonical: StoredPost
  /** The other rows, in the order they'd be removed. */
  copies: StoredPost[]
}

/** Tags, notes and a read mark are the things it would hurt to lose. */
function userDataScore(post: StoredPost): number {
  return (post.tagIds.length > 0 ? 2 : 0) + (post.notes?.trim() ? 2 : 0) + (post.isRead ? 1 : 0)
}

/**
 * Which copy wins. Live before archived, then whichever carries user data, then the most
 * recently saved — and finally the URN, so the choice is stable across runs.
 */
function preferCanonical(a: StoredPost, b: StoredPost): number {
  const archived = Number(!!a.archivedAt) - Number(!!b.archivedAt)
  if (archived !== 0) return archived
  const data = userDataScore(b) - userDataScore(a)
  if (data !== 0) return data
  const order = b.savedOrder - a.savedOrder
  if (order !== 0) return order
  return a.urn.localeCompare(b.urn)
}

export function findDuplicateGroups(posts: StoredPost[]): DuplicateGroup[] {
  const byKey = new Map<string, StoredPost[]>()
  for (const post of posts) {
    const key = contentKey(post)
    if (!key) continue
    const bucket = byKey.get(key)
    if (bucket) bucket.push(post)
    else byKey.set(key, [post])
  }

  const groups: DuplicateGroup[] = []
  for (const [key, bucket] of byKey) {
    if (bucket.length < 2) continue
    const ranked = [...bucket].sort(preferCanonical)
    groups.push({ key, canonical: ranked[0], copies: ranked.slice(1) })
  }
  // Biggest pile-ups first: that's the order the cleanup panel reads best in.
  return groups.sort((a, b) => b.copies.length - a.copies.length || a.key.localeCompare(b.key))
}

export type HygieneReport = {
  /** Rows whose flags changed and therefore need writing. Empty on a clean index. */
  changed: StoredPost[]
  deadCount: number
  duplicateCount: number
  groups: DuplicateGroup[]
}

/**
 * Recompute both flags over the whole index.
 *
 * Idempotent, and it clears flags as readily as it sets them: a post that was flagged dead
 * and then re-scraped with a real body, or a duplicate whose twin the user deleted, must
 * come back out of the cleanup views on its own.
 */
export function computeHygiene(posts: StoredPost[]): HygieneReport {
  const groups = findDuplicateGroups(posts)
  const duplicateOf = new Map<string, string>()
  for (const g of groups) {
    for (const copy of g.copies) duplicateOf.set(copy.urn, g.canonical.urn)
  }

  const changed: StoredPost[] = []
  let deadCount = 0
  for (const post of posts) {
    const dead = looksDead(post)
    if (dead) deadCount += 1
    const dup = duplicateOf.get(post.urn)

    const deadChanged = dead !== !!post.deletedOnLinkedIn
    const dupChanged = (dup ?? undefined) !== post.duplicateOf
    if (!deadChanged && !dupChanged) continue

    changed.push({ ...post, deletedOnLinkedIn: dead, duplicateOf: dup })
  }

  return { changed, deadCount, duplicateCount: duplicateOf.size, groups }
}

/**
 * Fold a duplicate group into its canonical row.
 *
 * Additive, like a backup restore: tags union, a read mark anywhere marks it read, and
 * notes are concatenated rather than picked between — deleting the row that held the note
 * is not something the user asked for by pressing "merge".
 */
export function mergeDuplicateGroup(group: DuplicateGroup): {
  merged: StoredPost
  removed: string[]
} {
  const tagIds = new Set(group.canonical.tagIds)
  const notes: string[] = []
  if (group.canonical.notes?.trim()) notes.push(group.canonical.notes.trim())
  let isRead = group.canonical.isRead
  let savedAt = group.canonical.savedAt

  for (const copy of group.copies) {
    for (const id of copy.tagIds) tagIds.add(id)
    const note = copy.notes?.trim()
    if (note && !notes.includes(note)) notes.push(note)
    isRead = isRead || copy.isRead
    // The earliest known save time is the true one; the copy is the later re-save.
    if (typeof copy.savedAt === 'number' && (savedAt === undefined || copy.savedAt < savedAt)) {
      savedAt = copy.savedAt
    }
  }

  const merged: StoredPost = {
    ...group.canonical,
    tagIds: Array.from(tagIds),
    notes: notes.length > 0 ? notes.join('\n\n') : undefined,
    isRead,
    savedAt,
    duplicateOf: undefined,
    searchBlob: '',
  }
  // Notes are part of the haystack, so absorbing a copy's note has to update it.
  merged.searchBlob = makeSearchBlob(merged)
  return { merged, removed: group.copies.map((c) => c.urn) }
}
