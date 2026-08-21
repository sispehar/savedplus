import { avatarFor } from '../avatar'
import { makeSearchBlob } from '../postMerge'
import { postedAtFromUrn } from '../urn'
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

  // Bodies are expanded in a batched pass before harvesting (see scraper/expand.ts).
  // Extraction is pure DOM reading — it must not mutate the page, because clicking
  // "see more" here and reading the text on the next synchronous line captured the
  // pre-expansion (still truncated) body.
  const bodyEl = S.getBodyElement(li)
  const body = bodyEl?.textContent?.replace(/\s+\n/g, '\n').trim() ?? ''
  const bodyTruncated = S.isBodyTruncated(li)

  const isCompany = S.isCompanyPost(li)
  const network = isCompany ? undefined : S.getNetworkDegree(li)
  const role = S.getRole(li)
  const relativeTime = S.getRelativeTime(li) || ''
  const permalink = S.getPermalink(li)

  // Thumbnail with best-effort licdn URL. PostCard falls back to a striped placeholder
  // on undefined or onError, so an expired URL degrades gracefully.
  const media = S.getThumbnailMedia(li)
  const thumbnail: Thumbnail | undefined = media
    ? { kind: media.kind, caption: media.kind === 'video' ? 'Video' : 'Image preview', src: media.src }
    : undefined

  const linkPreview = S.getLinkPreview(li) || undefined

  const post: StoredPost = {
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
    // The expand pass ran before this; a clamp still present means it didn't take, so the
    // stored text is short of the real post and mustn't overwrite a complete copy later.
    bodyComplete: !bodyTruncated,
    thumbnail,
    linkPreview,
    avatar: { ...avatarFor(author, isCompany), src: S.getAvatarUrl(li) },
    contentType: 'post',
    relativeTimeAtScrape: relativeTime,
    postedAt: postedAtFromUrn(urn, now),
    // Placeholder. The sync engine owns ordering — it's the only thing that sees the
    // post's position in the whole list.
    savedOrder: 0,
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
  return post
}
