/**
 * Merging a freshly scraped post into a stored one.
 *
 * This is the file that decides what a re-index is allowed to destroy. The answer is
 * nothing the user typed or clicked: tags, read state and notes belong to them, and a
 * sync is only ever allowed to refresh what it scraped from LinkedIn.
 */

import { postedAtFromUrn } from './urn'
import type { StoredPost } from '../types/models'

/**
 * The lowercase haystack the search box matches against, precomputed once at write time
 * instead of being rebuilt for every post on every keystroke.
 *
 * Tag labels are deliberately excluded: they'd have to be rewritten across every post
 * whenever a tag is renamed. Tag matching is done separately against the tag list, which
 * is tiny.
 */
export function makeSearchBlob(post: {
  author: string
  role: string
  body: string
  linkPreview?: { title: string; site: string }
  notes?: string
}): string {
  return [
    post.author,
    post.role,
    post.body,
    post.linkPreview?.title ?? '',
    post.linkPreview?.site ?? '',
    post.notes ?? '',
  ]
    .join(' ')
    .toLowerCase()
}

/**
 * Prefer whichever body we're more confident is complete.
 *
 * A sweep can catch a card whose "see more" didn't expand in time. If we already have the
 * full text, a truncated re-scrape must not overwrite it — that would quietly shrink the
 * searchable corpus every time the page was slow.
 */
function pickBody(existing: StoredPost, incoming: StoredPost): Pick<StoredPost, 'body' | 'bodyTruncated' | 'bodyComplete'> {
  if (existing.bodyComplete && !incoming.bodyComplete) {
    return {
      body: existing.body,
      bodyTruncated: existing.bodyTruncated,
      bodyComplete: existing.bodyComplete,
    }
  }
  if (!incoming.bodyComplete && incoming.body.length < existing.body.length) {
    return {
      body: existing.body,
      bodyTruncated: existing.bodyTruncated,
      bodyComplete: existing.bodyComplete,
    }
  }
  return {
    body: incoming.body,
    bodyTruncated: incoming.bodyTruncated,
    bodyComplete: incoming.bodyComplete,
  }
}

/** Fold a scraped post into what's already stored. `existing` undefined ⇒ a new post. */
export function mergePost(
  existing: StoredPost | undefined,
  incoming: StoredPost,
  now: number,
): StoredPost {
  if (!existing) {
    return {
      ...incoming,
      postedAt: incoming.postedAt ?? postedAtFromUrn(incoming.urn, now),
      firstIndexedAt: now,
      indexedAt: now,
      lastSeenAt: now,
      lastSyncedAt: now,
      searchBlob: makeSearchBlob(incoming),
    }
  }

  const body = pickBody(existing, incoming)

  const merged: StoredPost = {
    ...existing,

    // ── Refreshed from LinkedIn ──
    author: incoming.author || existing.author,
    authorKey: incoming.authorKey || existing.authorKey,
    role: incoming.role || existing.role,
    network: incoming.network ?? existing.network,
    isCompany: incoming.isCompany,
    permalink: incoming.permalink || existing.permalink,
    ...body,
    // Media URLs are signed and expire, so a fresh one always wins; an absent one means
    // this scrape didn't see it, not that it's gone.
    thumbnail: incoming.thumbnail ?? existing.thumbnail,
    linkPreview: incoming.linkPreview ?? existing.linkPreview,
    avatar: { ...incoming.avatar, src: incoming.avatar.src ?? existing.avatar.src },
    relativeTimeAtScrape: incoming.relativeTimeAtScrape || existing.relativeTimeAtScrape,
    postedAt: existing.postedAt ?? incoming.postedAt ?? postedAtFromUrn(incoming.urn, now),
    contentType: incoming.contentType ?? existing.contentType,

    // ── Provenance ──
    firstIndexedAt: existing.firstIndexedAt,
    indexedAt: now,
    lastSeenAt: now,
    lastSyncedAt: now,
    // Seeing it again means it's saved again.
    archivedAt: undefined,
    // Both hygiene flags are recomputed at the end of a full sweep (lib/hygiene.ts), so
    // clearing them here is a reset rather than a judgement: a post that came back with a
    // real body is not dead, and whether it's still a duplicate depends on rows this merge
    // can't see.
    deletedOnLinkedIn: false,
    duplicateOf: undefined,

    // ── The user's, not ours ──
    tagIds: existing.tagIds,
    isRead: existing.isRead,
    notes: existing.notes,
    // A staged unsave survives a sweep. Seeing the post again just confirms what the user
    // already knows — it's still saved on LinkedIn — and that's the whole reason the
    // request is pending in the first place.
    pendingUnsave: existing.pendingUnsave,
    unsaveError: existing.unsaveError,
    // A real save timestamp (from save-capture or the API) always beats not having one,
    // but never gets downgraded back to "unknown" by a scrape that can't see it.
    savedAt: existing.savedAt ?? incoming.savedAt,
    // Ordering is the sync engine's call — it's the only thing that sees the whole list.
    savedOrder: existing.savedOrder,

    schemaVersion: 3,
    searchBlob: '',
  }

  merged.searchBlob = makeSearchBlob(merged)
  return merged
}
