/**
 * Parser for LinkedIn's own saved-items response.
 *
 * Written against a real captured payload from `searchDashClustersByAll`. The shape is
 * Rest.li normalized JSON: an `included[]` array of typed entities, where the saved posts
 * are `EntityResultViewModel` objects and everything else (profiles, save states, images)
 * is supporting cast.
 *
 * Why this is worth having at all: `summary.text` is the **complete post body**. The DOM
 * scraper only ever sees LinkedIn's three-line clamp and has to click "see more" and hope
 * it expands in time. Here the full text just arrives.
 *
 * Everything is read defensively. LinkedIn changes this payload without notice, and a
 * field that vanishes must degrade one post, not break the sync — the engine's health
 * gate falls back to the DOM source if too little survives.
 */

import { avatarFor } from '../avatar'
import { makeSearchBlob } from '../postMerge'
import { postedAtFromUrn } from '../urn'
import type { LinkPreview, StoredPost, Thumbnail } from '../../types/models'

const ACTIVITY_URN_RE = /urn:li:(?:activity|share|ugcPost):\d+/
const ENTITY_TYPE = 'com.linkedin.voyager.dash.search.EntityResultViewModel'

type Json = Record<string, unknown>

function obj(v: unknown): Json | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}
/** Safe nested read: dig(o, 'image', 'attributes', 0, 'detailData'). */
function dig(root: unknown, ...path: (string | number)[]): unknown {
  let cur: unknown = root
  for (const key of path) {
    if (cur == null) return undefined
    if (typeof key === 'number') {
      if (!Array.isArray(cur)) return undefined
      cur = cur[key]
    } else {
      const o = obj(cur)
      if (!o) return undefined
      cur = o[key]
    }
  }
  return cur
}
/** TextViewModel → its string. */
function text(v: unknown): string {
  return str(dig(v, 'text'))
}

/**
 * VectorImage → a usable URL.
 *
 * Profile pictures come with an empty `rootUrl` and an absolute segment; feed images come
 * with a CDN `rootUrl` that has to be prefixed onto the segment.
 */
function imageUrlFrom(vectorImage: unknown, preferWidth = 200): string | undefined {
  const artifacts = arr(dig(vectorImage, 'artifacts'))
  if (artifacts.length === 0) return undefined
  const rootUrl = str(dig(vectorImage, 'rootUrl'))
  // Smallest artifact at or above the target, else the largest available.
  const sorted = [...artifacts].sort(
    (a, b) => Number(dig(a, 'width') ?? 0) - Number(dig(b, 'width') ?? 0),
  )
  const chosen = sorted.find((a) => Number(dig(a, 'width') ?? 0) >= preferWidth) ?? sorted[sorted.length - 1]
  const segment = str(dig(chosen, 'fileIdentifyingUrlPathSegment'))
  if (!segment) return undefined
  return segment.startsWith('http') ? segment : rootUrl + segment
}

/** The actor's avatar, whichever of the several image wrappers LinkedIn used. */
function avatarUrlFrom(entity: Json): string | undefined {
  const detail = dig(entity, 'image', 'attributes', 0, 'detailData')
  for (const key of ['nonEntityProfilePicture', 'nonEntityCompanyLogo', 'profilePicture', 'companyLogo']) {
    const vi = dig(detail, key, 'vectorImage')
    if (vi) return imageUrlFrom(vi, 100)
  }
  const direct = dig(detail, 'vectorImage')
  return direct ? imageUrlFrom(direct, 100) : undefined
}

function networkFrom(entity: Json): StoredPost['network'] {
  const badge = text(entity.badgeText)
  const m = /(1st|2nd|3rd\+?)/.exec(badge)
  if (!m) return undefined
  if (m[1] === '3rd') return '3rd+'
  return m[1] as StoredPost['network']
}

/** "1mo •  " / accessibilityText "2w Visible to everyone" → "1mo". */
function relativeTimeFrom(entity: Json): string {
  const raw = text(entity.secondarySubtitle) || str(dig(entity, 'secondarySubtitle', 'accessibilityText'))
  const m = /(\d+\s*(?:s|m|h|d|w|mo|y))\b/i.exec(raw)
  return m ? m[1].replace(/\s+/g, '') : ''
}

function linkPreviewFrom(entity: Json): LinkPreview | undefined {
  const embedded = obj(entity.entityEmbeddedObject)
  if (!embedded) return undefined
  const title = text(embedded.title)
  const site = text(embedded.primarySubtitle)
  if (!title) return undefined
  return { title, site }
}

function thumbnailFrom(entity: Json): Thumbnail | undefined {
  const vi = dig(entity, 'entityEmbeddedObject', 'image', 'attributes', 0, 'detailData', 'vectorImage')
  if (!vi) return undefined
  const src = imageUrlFrom(vi, 480)
  if (!src) return undefined
  const showsPlay = dig(entity, 'entityEmbeddedObject', 'showPlayButton') === true
  return { kind: showsPlay ? 'video' : 'image', caption: showsPlay ? 'Video' : 'Image preview', src }
}

function urnFrom(entity: Json): string | null {
  for (const candidate of [entity.trackingUrn, entity.entityUrn]) {
    const m = ACTIVITY_URN_RE.exec(str(candidate))
    if (m) return m[0]
  }
  return null
}

export type ParsedPage = {
  posts: StoredPost[]
  /** Cursor for the next page, when LinkedIn supplied one. */
  paginationToken?: string
  /**
   * Save time of the final post on this page, decoded from the pagination token — which
   * is `<last-activity-urn>-<epoch ms>`. Checked against a real capture: the timestamp
   * sat 40 minutes after that post's publication, i.e. it's when it was *saved*, which
   * nothing else in the payload (or the DOM) exposes.
   */
  lastSavedAt?: number
  /** start/count echoed back, for driving the next request. */
  paging?: { start: number; count: number }
  /** How many entities we saw but couldn't turn into a post — feeds the health gate. */
  skipped: number
}

export function parseSavedItemsPage(payload: unknown, now = Date.now()): ParsedPage {
  const included = arr(dig(payload, 'included'))
  const posts: StoredPost[] = []
  let skipped = 0

  for (const raw of included) {
    const entity = obj(raw)
    if (!entity || entity.$type !== ENTITY_TYPE) continue

    const urn = urnFrom(entity)
    if (!urn) { skipped += 1; continue }

    const author = text(entity.title) || '(Unknown)'
    const body = text(entity.summary)
    const isCompany = str(entity.actorTrackingUrn).startsWith('urn:li:company:')

    const post: StoredPost = {
      urn,
      id: urn,
      author,
      authorKey: author.toLowerCase(),
      role: text(entity.primarySubtitle),
      network: isCompany ? undefined : networkFrom(entity),
      isCompany,
      permalink: str(entity.navigationUrl) || `https://www.linkedin.com/feed/update/${urn}/`,
      body,
      bodyTruncated: false,
      // The API returns the whole post, so unlike a scrape this is authoritative and a
      // later truncated DOM read can't overwrite it.
      bodyComplete: body.length > 0,
      thumbnail: thumbnailFrom(entity),
      linkPreview: linkPreviewFrom(entity),
      avatar: { ...avatarFor(author, isCompany), src: avatarUrlFrom(entity) },
      contentType: 'post',
      relativeTimeAtScrape: relativeTimeFrom(entity),
      postedAt: postedAtFromUrn(urn, now),
      savedOrder: 0, // the engine owns ordering
      firstIndexedAt: now,
      indexedAt: now,
      lastSeenAt: now,
      lastSyncedAt: now,
      searchBlob: '',
      tagIds: [],
      isRead: false,
      schemaVersion: 3,
    }
    post.searchBlob = makeSearchBlob(post)
    posts.push(post)
  }

  const cluster = dig(payload, 'data', 'data', 'searchDashClustersByAll')
  const paginationToken = str(dig(cluster, 'metadata', 'paginationToken')) || undefined
  const pagingStart = dig(cluster, 'paging', 'start')
  const pagingCount = dig(cluster, 'paging', 'count')

  return {
    posts,
    paginationToken,
    lastSavedAt: savedAtFromToken(paginationToken, now),
    paging:
      typeof pagingStart === 'number' && typeof pagingCount === 'number'
        ? { start: pagingStart, count: pagingCount }
        : undefined,
    skipped,
  }
}

/** `base64("urn:li:activity:123-1782488844879")` → 1782488844879. */
export function savedAtFromToken(token: string | undefined, now = Date.now()): number | undefined {
  if (!token) return undefined
  try {
    const decoded = atob(token)
    const m = /-(\d{10,})$/.exec(decoded)
    if (!m) return undefined
    const ts = Number(m[1])
    // Sanity-check before trusting it as a timestamp.
    if (ts < Date.UTC(2010, 0, 1) || ts > now + 86_400_000) return undefined
    return ts
  } catch {
    return undefined
  }
}
