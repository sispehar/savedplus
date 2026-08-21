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

export function getAllCardLis(): HTMLLIElement[] {
  const ul = getPostListUl()
  if (!ul) return []
  return Array.from(ul.children).filter(
    (c): c is HTMLLIElement => c.tagName === 'LI',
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

/** Health check: does this page have a post list we recognise? */
export function pageLooksLikeSavedPosts(): boolean {
  return !!getPostListUl() || !!getPostListContainer()
}

// ─────────────────────────────────────────────────────────────
// Save controls (feed, search, post pages)
//
// These live outside the saved-posts list, in LinkedIn's newer React UI, where every
// class name is a build hash: the real probe of a Save menu item returned
// `class="_45ea2244 _170beb9c b51c7b07 …"` with no data-view-name and no aria-label.
// So classes are unusable and we match on the two things that survive a rebuild:
// role plus visible label.
//
// The labels are English. A different UI language silently disables save-capture rather
// than breaking anything — and the next full sweep picks the post up regardless, so the
// worst case is a delay, not a loss. `describeUnmatched` exists to make an unknown label
// visible in the console instead of failing quietly.
// ─────────────────────────────────────────────────────────────

/** Any activity-ish URN, including the share/ugcPost variants the feed uses. */
export const ANY_ACTIVITY_URN_RE = /urn:li:(?:activity|share|ugcPost):\d+/

const SAVE_LABEL_RE = /^\s*save(\s+post)?\s*$/i
const UNSAVE_LABEL_RE = /^\s*(unsave(\s+post)?|remove\s+from\s+saved)\s*$/i

/** Clickable things that can carry a save action. Menu items are divs, not buttons. */
const CONTROL_SELECTOR = 'button, [role="menuitem"], [role="button"], a'

export type SaveAction = 'save' | 'unsave'

function labelOf(el: Element): string {
  const aria = el.getAttribute('aria-label')
  if (aria && aria.trim()) return aria.trim()
  // innerText rather than textContent: menu items wrap the label in nested divs and we
  // want the rendered text, not concatenated hidden strings.
  const rendered = (el as HTMLElement).innerText?.trim()
  if (rendered) return rendered
  // …but innerText is empty for anything inside a `visibility: hidden` subtree, and that's
  // exactly the state LinkedIn's own column is in while our shell owns the layout — which
  // is when the unsave runner reads these labels. `classifySaveControl` caps the length, so
  // a container's concatenated text can't accidentally match a two-word action.
  return (el.textContent ?? '').trim()
}

/** Nearest clickable ancestor of an event target. */
export function closestControl(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>(CONTROL_SELECTOR)
}

/** Classify a control as a save, an unsave, or neither. */
export function classifySaveControl(el: Element): SaveAction | null {
  const label = labelOf(el)
  if (!label || label.length > 40) return null
  // Unsave first: "Remove from saved" would otherwise be ambiguous.
  if (UNSAVE_LABEL_RE.test(label)) return 'unsave'
  if (SAVE_LABEL_RE.test(label)) return 'save'
  return null
}

/**
 * Walk up from a control to the post it belongs to and read its URN.
 *
 * Attributes first, across every ancestor — that's where LinkedIn puts the urn
 * (`data-urn`, `data-id`, tracking payloads) and reading them is cheap. Only if that
 * fails do we fall back to serializing a bounded ancestor, which is what the probe
 * needed on the feed.
 */
export function findPostUrnNear(el: Element, maxDepth = 25): string | null {
  let node: Element | null = el
  const chain: Element[] = []
  for (let depth = 0; node && depth < maxDepth; node = node.parentElement, depth++) {
    chain.push(node)
    for (const attr of node.attributes) {
      const m = ANY_ACTIVITY_URN_RE.exec(attr.value)
      if (m) return m[0]
    }
  }
  // Bounded fallback: serialize a mid-level ancestor rather than the whole document.
  const candidate = chain[Math.min(8, chain.length - 1)]
  if (candidate) {
    const m = ANY_ACTIVITY_URN_RE.exec(candidate.outerHTML)
    if (m) return m[0]
  }
  return null
}

/** Menus and overlays: never the post, and their text must not leak into the capture. */
const CHROME_SELECTOR = '[role="menu"], [role="dialog"], [role="menuitem"], button'

/**
 * The element that visually contains the post, for best-effort author/text capture.
 *
 * Mentioning the URN isn't sufficient on its own — the Save control itself carries the urn
 * in its `componentkey`, so a naive "first ancestor that mentions it" returns the menu item
 * and the captured post ends up authored by "Save". A real post container also carries its
 * author's profile link or avatar, so we require that too.
 */
export function findPostContainerNear(el: Element, urn: string, maxDepth = 25): HTMLElement | null {
  let node: Element | null = el
  for (let depth = 0; node && depth < maxDepth; node = node.parentElement, depth++) {
    if (node === el) continue
    if (node.closest(CHROME_SELECTOR)) continue
    const mentions =
      Array.from(node.attributes).some((a) => a.value.includes(urn)) ||
      !!node.querySelector(`[href*="${urn}"]`)
    if (!mentions) continue
    if (!node.querySelector('a[href*="/in/"], a[href*="/company/"], img[alt]:not([alt=""])')) continue
    return node as HTMLElement
  }
  return null
}

/**
 * Best-effort author and text from an arbitrary post container.
 *
 * Deliberately generic — no class names, nothing locale-specific — because the feed's
 * markup is hashed and changes without notice. This only has to be good enough to name
 * the post in a toast and make it findable in search; the next sync replaces it with a
 * proper extraction from the saved-posts list.
 */
export function readPostGist(container: HTMLElement): { author: string; text: string; avatar?: string } {
  const img =
    container.querySelector<HTMLImageElement>('a[href*="/in/"] img[alt]') ??
    container.querySelector<HTMLImageElement>('a[href*="/company/"] img[alt]') ??
    container.querySelector<HTMLImageElement>('img[alt]:not([alt=""])')
  const author = img?.alt?.trim() ?? ''
  // The overflow menu is still open at the moment of the click, so reading the container's
  // innerText wholesale would capture "Save / Copy link to post / Not interested" as the
  // post body. Pick the longest text block that isn't part of the page's chrome instead.
  let best = ''
  for (const node of container.querySelectorAll<HTMLElement>('p, span[dir], div[dir]')) {
    if (node.closest(CHROME_SELECTOR)) continue
    const t = (node.innerText ?? '').trim()
    if (t.length > best.length && t.length < 4000) best = t
  }
  if (!best) {
    best = (container.innerText ?? '').replace(/\s*\n\s*/g, '\n').trim()
  }
  // Drop a leading author/degree/timestamp header line if we already have the author.
  const text = author && best.startsWith(author) ? best.slice(author.length).trim() : best
  return { author, text: text.slice(0, 2000), avatar: readLicdnUrl(img ?? null) }
}

/** For logging a control we saw but couldn't classify, so an unknown label is visible. */
export function describeUnmatched(el: Element): string {
  return `${el.tagName}[role=${el.getAttribute('role') ?? '-'}] "${labelOf(el).slice(0, 30)}"`
}

// ─────────────────────────────────────────────────────────────
// Unsaving from inside the saved-posts list
//
// This is the only place the extension mutates LinkedIn rather than reading it, and it does
// it by clicking what the user would click. Every function here returns null rather than
// guessing, and lib/unsave.ts refuses to mark anything unsaved without confirming it, so
// the failure mode is a run that reports it couldn't do the job.
//
// Verified against live LinkedIn (Aug 2026). The saved-posts list is the old Ember UI, not
// the hashed-class React one the feed uses, and it looks like this:
//
//   li                                        ← one saved post
//     button.artdeco-dropdown__trigger        ← the ⋯ trigger; icon-only, aria-expanded,
//                                               aria-label "Click to take more actions on
//                                               <author>'s post", and NO aria-haspopup
//     div.artdeco-dropdown__content           ← always in the DOM, empty until opened
//       div[role=button].artdeco-dropdown__item  "Unsave"        ← only exists while open
//                                                "Send in a private message" …
//
// Three things here are counter-intuitive enough to be worth naming, because each one broke
// an earlier version of this code:
//
// 1. The trigger has no `aria-haspopup` and its label is a sentence, so neither the ARIA
//    contract nor a short-label match finds it. Hence the class-first lookup below.
// 2. A closed dropdown is `visibility: hidden`, and that still reports a non-null
//    `offsetParent` and one client rect — so the obvious "is it visible" test calls every
//    closed menu on the page open. `isMenuOpen` reads the state LinkedIn actually sets.
// 3. LinkedIn renders the items only while the menu is open, so a card is never a source of
//    a stale hidden "Unsave" to click by accident.
//
// Labels are still English-only: a different UI language makes the run report "the card
// menu had no unsave item" rather than clicking the wrong thing.
// ─────────────────────────────────────────────────────────────

/** The card in the rendered list carrying this URN, if it's rendered at all. */
export function findCardByUrn(urn: string): HTMLLIElement | null {
  for (const li of getAllCardLis()) {
    if (getUrn(li) === urn) return li
  }
  return null
}

/**
 * Controls inside a card that already are the save/unsave toggle, no menu needed.
 *
 * The saved-posts list has none — its only two buttons are the ⋯ trigger and "…see more" —
 * but the feed and post pages do, and this stays as the cheap first attempt. Openness is
 * required so that a card whose menu happens to be open doesn't get its menu item clicked
 * from here, out of order, with no record of which menu it came from.
 */
export function getCardSaveControl(li: HTMLElement, action: SaveAction): HTMLElement | null {
  for (const el of li.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
    if (classifySaveControl(el) !== action) continue
    if (el.closest('.artdeco-dropdown__content, [role="menu"]')) continue
    return el
  }
  return null
}

/**
 * Buttons that are the card's own body expander or the list's pager — never its menu.
 * Both match a bare /more/ test ("…see more", "Show more results"), which is why they're
 * excluded by name before label matching runs.
 */
const NOT_A_MENU_SELECTOR = 'button.reusable-search-show-more-link, button.scaffold-finite-scroll__load-button'

/** Substring, not anchored: the live label is "Click to take more actions on X's post". */
const MENU_TRIGGER_LABEL_RE = /(more actions|more options|control menu|overflow menu|open menu)/i

/** The card's overflow (⋯) trigger, in the three ways it can be recognised. */
export function getCardMenuTrigger(li: HTMLElement): HTMLElement | null {
  // 1. The Ember dropdown's own class — what the live saved-posts list uses.
  const artdeco = li.querySelector<HTMLElement>('button.artdeco-dropdown__trigger')
  if (artdeco) return artdeco

  const candidates = Array.from(li.querySelectorAll<HTMLElement>('button, [role="button"]'))
    .filter((el) => !el.matches(NOT_A_MENU_SELECTOR))
    .filter((el) => !el.closest('.artdeco-dropdown__content, [role="menu"]'))

  // 2. The ARIA contract, for anything built the way the guidance says to build it.
  for (const el of candidates) {
    const popup = el.getAttribute('aria-haspopup')
    if (popup === 'true' || popup === 'menu') return el
  }
  // 3. The label — no length cap, because LinkedIn writes whole sentences into aria-label.
  for (const el of candidates) {
    if (MENU_TRIGGER_LABEL_RE.test(labelOf(el))) return el
  }
  // 4. An icon-only toggle that at least declares its collapsed/expanded state.
  for (const el of candidates) {
    if (el.hasAttribute('aria-expanded') && !labelOf(el)) return el
  }
  return null
}

/** Containers an opened menu can land in — including a portal outside the card. */
const MENU_CONTAINER_SELECTOR = '[role="menu"], .artdeco-dropdown__content, [aria-expanded="true"] + *'

/**
 * Is this menu actually open?
 *
 * Not the same question as "is this element visible". LinkedIn keeps every card's dropdown
 * in the DOM and closes it with `visibility: hidden`, which leaves `offsetParent` set and a
 * client rect in place — so a visibility test alone reports all of them open. The state that
 * moves is the class, `aria-hidden`, and computed visibility.
 */
function isMenuOpen(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return false
  if (
    el.classList.contains('artdeco-dropdown__content') &&
    !el.classList.contains('artdeco-dropdown__content--is-open')
  ) return false
  const style = getComputedStyle(el)
  if (style.visibility === 'hidden' || style.display === 'none') return false
  return el.offsetParent !== null || el.getClientRects().length > 0
}

/** The card a node belongs to, or null if it isn't inside the saved-posts list at all. */
function owningCard(el: Element): Element | null {
  return el.closest('ul[role="list"].list-style-none > li')
}

/**
 * An item performing `action` in a menu opened from `li`.
 *
 * Scoped to the card on purpose. Every card's menu holds an identically labelled "Unsave",
 * so if a previous post's menu is still open — a dismiss that didn't land, a click that
 * opened two — an unscoped search would remove the wrong post and report the right one.
 * Portalled menus (the React UI renders its dropdowns outside the card) are still reachable:
 * they own no card, so they're accepted, while an item owned by *another* card is refused.
 *
 * Our own UI can't be reached from here — it lives in a shadow root, which
 * `document.querySelectorAll` does not cross.
 */
export function findCardMenuAction(li: HTMLElement, action: SaveAction): HTMLElement | null {
  const wrongCard = (el: Element): boolean => {
    const owner = owningCard(el)
    return owner !== null && owner !== li
  }

  for (const container of document.querySelectorAll<HTMLElement>(MENU_CONTAINER_SELECTOR)) {
    if (wrongCard(container) || !isMenuOpen(container)) continue
    for (const el of container.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
      if (classifySaveControl(el) === action) return el
    }
  }
  // Portalled menus that carry no role on the container still put role on the items.
  for (const el of document.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
    if (!wrongCard(el) && isMenuOpen(el) && classifySaveControl(el) === action) return el
  }
  return null
}

/**
 * Does this card still look saved?
 *
 * Used to confirm an unsave actually happened. LinkedIn either drops the card, flips its
 * control to "Save", or leaves an "unsaved" confirmation in place — any of the three is
 * proof, and nothing else counts.
 */
export function cardStillSaved(li: HTMLElement): boolean {
  if (!li.isConnected) return false
  if (getCardSaveControl(li, 'save')) return false
  if (/\bunsaved\b|removed from saved/i.test(li.innerText ?? '')) return false
  return true
}
