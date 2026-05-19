import { avatarFor } from '../avatar'
import type { StoredPost, Thumbnail } from '../../types/models'
import * as S from './selectors'

/** Extract a single saved post from its <li> root. Returns null only if no URN can be found
 *  (the URN is the primary key and is non-negotiable). Other fields are best-effort. */
export function extractCard(li: HTMLElement, now: number): StoredPost | null {
  const urn = S.getUrn(li)
  if (!urn) {
    console.debug('[SavedPlus/extract] skipped: no URN on card', li)
    return null
  }

  const author = S.getAuthorName(li) || '(Unknown)'

  // Try to expand a truncated body by clicking the card-scoped see-more button.
  // We dispatch a synthetic click that only the card's button receives.
  // Side-effects on LinkedIn analytics are scoped to this single button click.
  const seeMore = S.getSeeMoreButton(li)
  if (seeMore && S.isBodyTruncated(li)) {
    try {
      seeMore.click()
    } catch {
      // Some cards might throw if the click handler is gated; we keep the truncated body in that case.
    }
  }

  const bodyEl = S.getBodyElement(li)
  const body = bodyEl?.textContent?.replace(/\s+\n/g, '\n').trim() ?? ''
  const bodyTruncated = S.isBodyTruncated(li)

  const isCompany = S.isCompanyPost(li)
  const network = isCompany ? undefined : S.getNetworkDegree(li)
  const role = S.getRole(li)
  const relativeTime = S.getRelativeTime(li) || ''
  // savedAt is a sort key, not a real timestamp. The orchestrator (fullIndex / topReconcile)
  // overwrites it with a rank-based value so list order matches LinkedIn's DOM order
  // (top of LinkedIn list = most recently saved = highest savedAt).
  const savedAt = now
  const permalink = S.getPermalink(li)

  // Thumbnail with best-effort licdn URL. PostCard falls back to a striped placeholder
  // on undefined or onError, so an expired URL degrades gracefully.
  const media = S.getThumbnailMedia(li)
  const thumbnail: Thumbnail | undefined = media
    ? { kind: media.kind, caption: media.kind === 'video' ? 'Video' : 'Image preview', src: media.src }
    : undefined

  const linkPreview = S.getLinkPreview(li) || undefined

  return {
    urn,
    id: urn,
    author,
    authorKey: author.toLowerCase(),
    role,
    network,
    isCompany,
    permalink,
    body,
    bodyTruncated,
    thumbnail,
    linkPreview,
    avatar: { ...avatarFor(author, isCompany), src: S.getAvatarUrl(li) },
    relativeTimeAtScrape: relativeTime,
    savedAt,
    indexedAt: now,
    lastSeenAt: now,
    tagIds: [],
    isRead: false,
    schemaVersion: 2,
  }
}

/** Quick self-test for the selectors against the live DOM. Returns null on success, string on failure. */
export function selftest(): string | null {
  if (!S.pageLooksLikeSavedPosts()) return 'no post-list container found'
  const lis = S.getAllCardLis()
  if (lis.length === 0) return 'post list is empty'
  const sample = lis[0]
  const got = extractCard(sample, Date.now())
  if (!got) return 'first card failed to parse'
  if (!got.urn) return 'first card missing URN'
  if (!got.author) return 'first card missing author'
  if (!got.body) return 'first card missing body (selectors may have changed)'
  return null
}
