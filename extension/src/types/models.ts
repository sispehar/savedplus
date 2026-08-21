export type Avatar = { initials: string; grad: [string, string]; src?: string }
export type Thumbnail = { kind: 'image' | 'video'; caption: string; src?: string }
export type LinkPreview = { title: string; site: string }

export type ContentType = 'post' | 'article'

export type StoredPost = {
  urn: string
  id: string
  author: string
  authorKey: string
  role: string
  network?: '1st' | '2nd' | '3rd+'
  isCompany: boolean
  permalink: string

  body: string
  /** LinkedIn's 3-line clamp was still present when we read it. */
  bodyTruncated: boolean
  /** We're confident this is the whole post, so a later truncated scrape can't shrink it. */
  bodyComplete: boolean

  thumbnail?: Thumbnail
  linkPreview?: LinkPreview
  avatar: Avatar
  contentType: ContentType

  /** LinkedIn's rendered "3d" / "2w", frozen at scrape time. Display-only. */
  relativeTimeAtScrape: string
  /** Exact publication time, decoded from the activity URN. See lib/urn.ts. */
  postedAt?: number

  /**
   * Sort key reproducing LinkedIn's save order (highest = most recently saved). Derived
   * from position in the list, not from a clock — LinkedIn doesn't expose save times in
   * the DOM. This is the field formerly, and misleadingly, called `savedAt`.
   */
  savedOrder: number
  /** True save time, when something actually knew it (save-capture, or the API). */
  savedAt?: number

  firstIndexedAt: number
  indexedAt: number
  lastSeenAt: number
  lastSyncedAt: number

  /** Set when a full sweep no longer finds it — unsaved on LinkedIn, kept here. */
  archivedAt?: number
  /** Flagged by the hygiene pass: the post reads as deleted or unavailable on LinkedIn. */
  deletedOnLinkedIn?: boolean
  /**
   * The URN of the copy that keeps this post's identity, when the same content is saved
   * twice under different URNs. Set by the hygiene pass; the canonical row never has it.
   */
  duplicateOf?: string

  /**
   * The user asked for this to be unsaved on LinkedIn, but nothing has been unsaved yet.
   *
   * Deliberately a two-step: unsaving is the one action here that reaches out and mutates
   * LinkedIn, so it's staged as an intent the user can review, add to and clear, and only
   * an explicit "Apply on LinkedIn" run acts on it.
   */
  pendingUnsave?: number
  /** Why the last apply run failed to unsave it, when it did. Display-only. */
  unsaveError?: string

  /** Precomputed lowercase haystack. See lib/postMerge.ts. */
  searchBlob: string

  tagIds: string[]
  isRead: boolean
  notes?: string

  schemaVersion: 3
}

export type Tag = {
  id: string
  label: string
  labelKey: string
  paletteIdx: number
  /**
   * Position in the tags panel. Absent on tags created before reordering existed, which
   * is why every reader falls back to array order rather than treating 0 as a default.
   */
  order?: number
}

export type PaletteEntry = {
  name: string
  color: string
  bg: string
  ink: string
  border: string
}
