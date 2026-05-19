/* Shadow-DOM mount helpers for the SavedPlus content script. */

import componentsCssUrl from '../styles/components.css?url'
import tokensCssUrl from '../styles/tokens.css?url'
import fontsCssUrl from '../styles/fonts.css?url'

export type MountTarget = {
  host: HTMLElement
  shadowRoot: ShadowRoot
  reactContainer: HTMLDivElement
}

export const SP_HOST_ID = 'savedplus-root'

export type HostMode = 'modal-only' | 'full-shell'

/** Toggle the host between an invisible/zero-footprint state (during first-time index)
 *  and the full flex slot (after index, when we own the center column). */
export function applyHostMode(host: HTMLElement, mode: HostMode): void {
  if (mode === 'modal-only') {
    host.style.flex = '0 0 0px'
    host.style.width = '0'
    host.style.height = '0'
    host.style.minWidth = '0'
    host.style.maxWidth = 'none'
    host.style.margin = '0'
    host.style.overflow = 'visible'
    host.dataset.spMode = 'modal-only'
  } else {
    host.style.flex = '1 1 0%'
    host.style.width = ''
    host.style.height = ''
    host.style.minWidth = '0'
    host.style.maxWidth = '800px'
    host.style.margin = ''
    host.style.marginLeft = '0'
    host.style.marginRight = '24px'
    host.style.overflow = ''
    host.dataset.spMode = 'full-shell'
  }
}

/** LinkedIn's saved-posts layout: a flex <main> with 4 children:
 *  1. empty ember-view, 2. aside.workflow__left-rail (My items nav),
 *  3. section.grid__col--lg-12 (center: header/tabs/posts), 4. aside (ads). */
export function findLayout(): {
  main: HTMLElement | null
  leftRail: HTMLElement | null
  centerSection: HTMLElement | null
  adAside: HTMLElement | null
} {
  const main = document.querySelector<HTMLElement>('main')
  if (!main) return { main: null, leftRail: null, centerSection: null, adAside: null }
  const leftRail = main.querySelector<HTMLElement>('aside.workflow__left-rail')
  const centerSection =
    main.querySelector<HTMLElement>('section.grid__col--lg-12') ??
    main.querySelector<HTMLElement>('section[class*="grid__col"]')
  const asides = main.querySelectorAll<HTMLElement>(':scope > aside')
  const adAside = asides.length > 1 ? asides[asides.length - 1] : null
  return { main, leftRail, centerSection, adAside }
}

export function isSavedPostsUrl(): boolean {
  return /^\/my-items\/saved-posts\/?$/.test(location.pathname)
}

/** Build the shadow-DOM host inserted as a wide flex sibling of the (hidden) center column. */
export function ensureHost(main: HTMLElement, insertBefore: HTMLElement | null): MountTarget | null {
  const existing = document.getElementById(SP_HOST_ID) as HTMLElement | null
  if (existing && existing.isConnected) {
    const shadowRoot = (existing as HTMLElement & { shadowRoot: ShadowRoot | null }).shadowRoot
    const reactContainer = shadowRoot?.querySelector<HTMLDivElement>('div[data-sp-react-root]')
    if (shadowRoot && reactContainer) {
      return { host: existing, shadowRoot, reactContainer }
    }
    existing.remove()
  }

  const host = document.createElement('div')
  host.id = SP_HOST_ID
  host.setAttribute('data-sp-version', '0.1.0')
  // Initial mount: invisible, zero layout footprint. expandHost() promotes it to the
  // full-shell layout slot AFTER first-time indexing is done. We need LinkedIn's center
  // section to be visible and in viewport during the scrape so its React renders newly
  // loaded cards — that's why we start collapsed and switch mode when onboarding ends.
  applyHostMode(host, 'modal-only')

  if (insertBefore && insertBefore.parentElement === main) {
    main.insertBefore(host, insertBefore)
  } else {
    main.appendChild(host)
  }

  const shadowRoot = host.attachShadow({ mode: 'open' })

  for (const cssUrl of [fontsCssUrl, tokensCssUrl, componentsCssUrl]) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = chrome.runtime.getURL(cssUrl)
    shadowRoot.appendChild(link)
  }

  const reactContainer = document.createElement('div')
  reactContainer.setAttribute('data-sp-react-root', '')
  shadowRoot.appendChild(reactContainer)

  return { host, shadowRoot, reactContainer }
}

const HIDE_FLAG = 'spHidden'
const STASH_FLAG = 'spStashed'

/** Hide LinkedIn's "My items" left rail. The right ad rail stays untouched. */
export function hideLeftRail(leftRail: HTMLElement | null): HTMLElement | null {
  if (leftRail && leftRail.dataset[HIDE_FLAG] !== '1') {
    leftRail.dataset[HIDE_FLAG] = '1'
    leftRail.dataset.spOrigDisplay = leftRail.style.display || ''
    leftRail.style.display = 'none'
    return leftRail
  }
  return null
}

/** Stash LinkedIn's saved-posts center section off-screen so its React keeps rendering
 * (intersection observers fire, lazy-load works, button clicks dispatch) while it's
 * visually invisible to the user. We can't use display:none because that would stop
 * LinkedIn's lazy renderer from populating new posts when our scraper clicks load-more. */
export function stashCenterSection(section: HTMLElement | null): HTMLElement | null {
  if (section && section.dataset[STASH_FLAG] !== '1') {
    section.dataset[STASH_FLAG] = '1'
    section.dataset.spOrigStyle = section.getAttribute('style') || ''
    // Preserve original width so LinkedIn's layout-sensitive code sees what it expects.
    const origWidth = section.getBoundingClientRect().width || 600
    section.style.position = 'absolute'
    section.style.left = '-99999px'
    section.style.top = '0'
    section.style.width = `${origWidth}px`
    section.style.height = '100vh'
    section.style.overflow = 'hidden'
    section.style.opacity = '0'
    section.setAttribute('aria-hidden', 'true')
    return section
  }
  return null
}

/** Restore the elements we mutated on mount. */
export function restoreNative(elements: (HTMLElement | null)[]): void {
  for (const el of elements) {
    if (!el || !el.isConnected) continue
    if (el.dataset[HIDE_FLAG] === '1') {
      el.style.display = el.dataset.spOrigDisplay ?? ''
      delete el.dataset.spOrigDisplay
      delete el.dataset[HIDE_FLAG]
    }
    if (el.dataset[STASH_FLAG] === '1') {
      const orig = el.dataset.spOrigStyle ?? ''
      if (orig) el.setAttribute('style', orig)
      else el.removeAttribute('style')
      el.removeAttribute('aria-hidden')
      delete el.dataset.spOrigStyle
      delete el.dataset[STASH_FLAG]
    }
  }
}

export function removeHost(): void {
  const existing = document.getElementById(SP_HOST_ID)
  if (existing) existing.remove()
}
