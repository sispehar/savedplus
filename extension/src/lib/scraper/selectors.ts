/**
 * All LinkedIn DOM selectors live here. This is the only file that needs to change
 * when LinkedIn ships a redesign. Anchor on stable signals: data-* attributes,
 * BEM-style entity-result__* / scaffold-finite-scroll__* / reusable-search-* classes,
 * semantic landmarks, and the urn:li:activity:\d+ regex.
 */

export const URN_RE = /urn:li:activity:\d+/

const LICDN_RE = /^https:\/\/[a-z0-9.-]*licdn\.com\//i

function readLicdnUrl(img: HTMLImageElement | null): string | undefined {
  if (!img) return undefined
  const src = img.getAttribute('src')
  return src && LICDN_RE.test(src) ? src : undefined
}

export function getPostListContainer(root: Document | Element = document): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    'div.scaffold-finite-scroll.scaffold-finite-scroll--infinite',
  )
}

export function getPostListUl(root: Document | Element = document): HTMLElement | null {
  return root.querySelector<HTMLElement>('ul[role="list"].list-style-none')
}

export function getLoadMoreButton(root: Document | Element = document): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('button.scaffold-finite-scroll__load-button')
}

/** True iff the button is still visible (not hidden / detached). */
export function isLoadMoreVisible(): boolean {
  const btn = getLoadMoreButton()
  if (!btn) return false
  if (!btn.isConnected) return false
  // offsetParent is null when display:none anywhere in the ancestor chain.
  return btn.offsetParent !== null && !btn.disabled
}

export function getAllCardLis(): HTMLLIElement[] {
  const ul = getPostListUl()
  if (!ul) return []
  return Array.from(ul.children).filter(
    (c): c is HTMLLIElement => c.tagName === 'LI',
  )
}

/** The stable inner anchor: a div with this data-view-name wraps the card content. */
export function getCardInner(li: HTMLElement): HTMLElement | null {
  return li.querySelector<HTMLElement>(
    '[data-view-name="search-entity-result-content-a-template"]',
  )
}

/** Pull the canonical activity URN, normalizing variants (share → inner activity). */
export function getUrn(li: HTMLElement): string | null {
  // Primary: the chameleon attribute LinkedIn puts on each card's content wrapper.
  const explicit = li.querySelector('[data-chameleon-result-urn]')
  if (explicit) {
    const raw = explicit.getAttribute('data-chameleon-result-urn') || ''
    const m = raw.match(URN_RE)
    if (m) return m[0]
  }
  // Fallback: look anywhere in the subtree for the activity URN regex.
  const allDataAttrs = li.outerHTML.match(URN_RE)
  return allDataAttrs ? allDataAttrs[0] : null
}

/** Author profile link (people: /in/..., companies: /company/...). */
export function getProfileLink(li: HTMLElement): HTMLAnchorElement | null {
  return (
    li.querySelector<HTMLAnchorElement>('a[href*="/in/"][aria-label*="profile"]') ||
    li.querySelector<HTMLAnchorElement>('a[href*="/in/"]') ||
    li.querySelector<HTMLAnchorElement>('a[href*="/company/"]')
  )
}

/** Avatar image URL from the same <img alt> element getAuthorName uses. licdn.com only. */
export function getAvatarUrl(li: HTMLElement): string | undefined {
  const img =
    li.querySelector<HTMLImageElement>('a[href*="/in/"] img[alt]') ||
    li.querySelector<HTMLImageElement>('a[href*="/company/"] img[alt]')
  return readLicdnUrl(img)
}

/** Clean author name. Prefers img alt (no "View X's profile" suffix). */
export function getAuthorName(li: HTMLElement): string {
  const img =
    li.querySelector<HTMLImageElement>('a[href*="/in/"] img[alt]') ||
    li.querySelector<HTMLImageElement>('a[href*="/company/"] img[alt]')
  if (img?.alt && img.alt.trim()) return img.alt.trim()

  const span = li.querySelector<HTMLElement>(
    'a[href*="/in/"] span[aria-hidden="true"], a[href*="/company/"] span[aria-hidden="true"]',
  )
  if (span?.textContent && span.textContent.trim()) return span.textContent.trim()

  // Last resort: strip "View X's profile" from the link text.
  const link = li.querySelector<HTMLElement>('a[href*="/in/"], a[href*="/company/"]')
  if (link?.textContent) {
    return link.textContent.trim().split(/View .*?'?’?s profile/)[0].trim()
  }
  return ''
}

/** "2nd" / "3rd+" / undefined. */
export function getNetworkDegree(li: HTMLElement): '2nd' | '3rd+' | undefined {
  const badge = li.querySelector<HTMLElement>('span.entity-result__badge-text')
  const text = badge?.textContent || ''
  const m = text.match(/(2nd|3rd\+?)/)
  if (m) return m[1] === '3rd' ? '3rd+' : (m[1] as '2nd' | '3rd+')
  return undefined
}

/** Role / subtitle (job title for people, follower count for companies). */
export function getRole(li: HTMLElement): string {
  // Most cards: linked-area > .t-black.t-normal contains the role text directly.
  const candidates = li.querySelectorAll<HTMLElement>('.linked-area .t-black.t-normal')
  for (const c of candidates) {
    const txt = c.textContent?.trim() ?? ''
    // Skip the body container (it's a longer multi-paragraph block).
    if (txt && txt.length < 300 && !c.querySelector('p.entity-result__content-summary')) {
      return txt
    }
  }
  return ''
}

/** "5h" / "2d" / "1w" — strip the trailing "Visible to everyone" hidden label. */
export function getRelativeTime(li: HTMLElement): string {
  const p = li.querySelector<HTMLElement>('p.t-black--light.t-12')
  if (!p) return ''
  const hidden = p.querySelector<HTMLElement>('.visually-hidden')
  const txt = (hidden?.textContent || p.textContent || '').trim()
  // Match the leading "5h" / "2d" / "1w" / "1mo" / "1y" / "30s"
  const m = txt.match(/^(\d+\s*(?:s|m|h|d|w|mo|y))/i)
  if (m) return m[1].replace(/\s+/g, '')
  // Fallback: first line
  return txt.split(/[\s\n]+/)[0]
}

/** The "see more" expand button scoped to a card. Click to load full body text. */
export function getSeeMoreButton(li: HTMLElement): HTMLButtonElement | null {
  return li.querySelector<HTMLButtonElement>('button.reusable-search-show-more-link')
}

/** The post body container. Returns the <p> with the main text. */
export function getBodyElement(li: HTMLElement): HTMLElement | null {
  return li.querySelector<HTMLElement>('p.entity-result__content-summary')
}

/** Whether the body is still truncated (3-line clamp variant present). */
export function isBodyTruncated(li: HTMLElement): boolean {
  return !!li.querySelector('p.entity-result__content-summary--3-lines')
}

/** Permalink to the original post on LinkedIn. */
export function getPermalink(li: HTMLElement): string {
  const a = li.querySelector<HTMLAnchorElement>('a[href*="/feed/update/urn:li:activity:"]')
  return a?.href || ''
}

/** Detect embedded image. */
export function hasImagePreview(li: HTMLElement): boolean {
  return !!li.querySelector('img[alt="Image preview"]')
}

/** Detect embedded video. */
export function hasVideoPreview(li: HTMLElement): boolean {
  return !!li.querySelector('img[alt="View Video"]')
}

/** Embedded media (image preview or video poster) with licdn URL when available. */
export function getThumbnailMedia(
  li: HTMLElement,
): { kind: 'image' | 'video'; src?: string } | null {
  const imageImg = li.querySelector<HTMLImageElement>('img[alt="Image preview"]')
  if (imageImg) return { kind: 'image', src: readLicdnUrl(imageImg) }
  const videoImg = li.querySelector<HTMLImageElement>('img[alt="View Video"]')
  if (videoImg) return { kind: 'video', src: readLicdnUrl(videoImg) }
  return null
}

/** External link preview: a feed/update link whose visible content is a title + site pair
 * (rather than the embedded "Image preview" alt). */
export function getLinkPreview(li: HTMLElement): { title: string; site: string } | null {
  // The link preview wrapper is an <a href="...feed/update..."> with two <p> children
  // that are NOT the content summary paragraph.
  const candidates = li.querySelectorAll<HTMLAnchorElement>(
    'a[href*="/feed/update/urn:li:activity:"]',
  )
  for (const a of candidates) {
    const ps = a.querySelectorAll('p')
    // Filter out the entity-result__content-summary (that's the body, not link metadata).
    const externalPs = Array.from(ps).filter(
      (p) => !p.classList.contains('entity-result__content-summary'),
    )
    if (externalPs.length >= 2) {
      const title = externalPs[0]?.textContent?.trim() ?? ''
      const site = externalPs[1]?.textContent?.trim() ?? ''
      if (title) return { title, site }
    }
  }
  return null
}

/** Detect a company-posted card (vs. a person). */
export function isCompanyPost(li: HTMLElement): boolean {
  return !!li.querySelector('a[href*="/company/"]')
}

/** True iff we're on the /my-items/saved-posts/ page right now. */
export function isOnSavedPostsPage(): boolean {
  return /^\/my-items\/saved-posts\/?$/.test(location.pathname)
}

/** Confidence check used by selftest. Asserts the page has a recognizable layout. */
export function pageLooksLikeSavedPosts(): boolean {
  return !!getPostListUl() || !!getPostListContainer()
}
