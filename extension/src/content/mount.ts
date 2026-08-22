/* Shadow-DOM mount helpers for the SavedPlus content script. */

import componentsCss from '../styles/components.css?inline'
import tokensCss from '../styles/tokens.css?inline'
import { SP_HOST_ID, pickMain } from './shared'

export { SP_HOST_ID }

export type MountTarget = {
  host: HTMLElement
  shadowRoot: ShadowRoot
  reactContainer: HTMLDivElement
}

export type HostMode = 'modal-only' | 'full-shell'

export type Layout = {
  main: HTMLElement | null
  leftRail: HTMLElement | null
  centerSection: HTMLElement | null
  adAside: HTMLElement | null
}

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
export function findLayout(): Layout {
  const main = pickMain()
  if (!main) return { main: null, leftRail: null, centerSection: null, adAside: null }
  const leftRail = main.querySelector<HTMLElement>('aside.workflow__left-rail')
  const centerSection =
    main.querySelector<HTMLElement>('section.grid__col--lg-12') ??
    main.querySelector<HTMLElement>('section[class*="grid__col"]')
  const asides = main.querySelectorAll<HTMLElement>(':scope > aside')
  const adAside = asides.length > 1 ? asides[asides.length - 1] : null
  return { main, leftRail, centerSection, adAside }
}

/**
 * Resolve LinkedIn's layout as soon as it exists, rather than polling for it.
 *
 * Two deadlines. Up to `preferredMs` we hold out for the full saved-posts layout
 * (`<main>` *and* its center section) so we can hide exactly the right elements. After
 * that we settle for `<main>` alone and mount in synthetic mode — which is the only thing
 * that works when LinkedIn's SPA router leaves the old page's `<main>` in place, as it
 * does when you click "Saved items" from the feed.
 */
export function waitForLayout(preferredMs = 1500, maxMs = 6000): Promise<Layout | null> {
  const immediate = findLayout()
  if (immediate.main && immediate.centerSection) return Promise.resolve(immediate)

  return new Promise((resolve) => {
    let settled = false
    const finish = (layout: Layout | null) => {
      if (settled) return
      settled = true
      obs.disconnect()
      clearTimeout(preferredTimer)
      clearTimeout(maxTimer)
      resolve(layout)
    }

    const obs = new MutationObserver(() => {
      const l = findLayout()
      if (l.main && l.centerSection) finish(l)
    })
    obs.observe(document.documentElement, { childList: true, subtree: true })

    const preferredTimer = setTimeout(() => {
      const l = findLayout()
      if (l.main) finish(l)
    }, preferredMs)

    const maxTimer = setTimeout(() => {
      const l = findLayout()
      finish(l.main ? l : null)
    }, maxMs)
  })
}

// Built once and shared by every mount. Constructable stylesheets replace the three
// <link rel=stylesheet> tags this used to append into the shadow root: those were three
// separate extension-resource fetches that render-blocked the shell and flashed unstyled
// content on every mount.
let sheets: CSSStyleSheet[] | null = null

function getSheets(): CSSStyleSheet[] {
  if (!sheets) {
    sheets = [tokensCss, componentsCss].map((css) => {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      return sheet
    })
  }
  return sheets
}

/** Build the shadow-DOM host inserted as a wide flex sibling of the (hidden) center column. */
export function ensureHost(main: HTMLElement, insertBefore: HTMLElement | null): MountTarget | null {
  const existing = document.getElementById(SP_HOST_ID) as HTMLElement | null
  if (existing && existing.isConnected) {
    const shadowRoot = (existing as HTMLElement & { shadowRoot: ShadowRoot | null }).shadowRoot
    const reactContainer = shadowRoot?.querySelector<HTMLDivElement>('div[data-sp-react-root]')
    if (shadowRoot && reactContainer) {
      // A host left behind in the previous route's <main> used to be reused exactly as it
      // was, which kept the shell inside a subtree the router had already hidden. Move it
      // instead of rebuilding: a shadow root survives being reparented, so the React tree —
      // and with it the user's search, selection and scroll — comes along.
      if (existing.parentElement !== main) {
        if (insertBefore && insertBefore.parentElement === main) main.insertBefore(existing, insertBefore)
        else main.appendChild(existing)
      }
      return { host: existing, shadowRoot, reactContainer }
    }
    existing.remove()
  }

  const host = document.createElement('div')
  host.id = SP_HOST_ID
  // From the manifest rather than a literal: this was pinned at '0.1.0' and went stale the
  // first time the real version moved, which makes it useless for the one thing it's for —
  // telling which build a user is looking at from a screenshot of the DOM.
  host.setAttribute('data-sp-version', chrome.runtime.getManifest().version)
  // Initial mount: invisible, zero layout footprint. takeOverLayout() promotes it to the
  // full-shell slot. We need LinkedIn's center section visible and in viewport during a
  // DOM scrape so its React renders newly loaded cards — that's why we start collapsed.
  applyHostMode(host, 'modal-only')

  if (insertBefore && insertBefore.parentElement === main) {
    main.insertBefore(host, insertBefore)
  } else {
    main.appendChild(host)
  }

  const shadowRoot = host.attachShadow({ mode: 'open' })
  shadowRoot.adoptedStyleSheets = getSheets()

  const reactContainer = document.createElement('div')
  reactContainer.setAttribute('data-sp-react-root', '')
  shadowRoot.appendChild(reactContainer)

  return { host, shadowRoot, reactContainer }
}

const HIDE_FLAG = 'spHidden'
const STASH_FLAG = 'spStashed'

function hideElement(el: HTMLElement | null): HTMLElement | null {
  if (!el || el.dataset[HIDE_FLAG] === '1' || el.dataset[STASH_FLAG] === '1') return null
  el.dataset[HIDE_FLAG] = '1'
  el.dataset.spOrigDisplay = el.style.display || ''
  el.style.display = 'none'
  return el
}

/**
 * Hide LinkedIn's saved-posts section while keeping it *renderable*.
 *
 * Its post list is populated by an IntersectionObserver-driven lazy renderer, so anything
 * that removes the section's box (`display:none`) or moves it out of the viewport
 * (`left:-99999px`, which is what this used to do) stops new cards from rendering — which
 * silently breaks the scraper it was meant to protect. Keeping the box in place at the top
 * of `<main>` and hiding it with `visibility` preserves the geometry the observer needs.
 */
function stashRenderable(main: HTMLElement, section: HTMLElement | null): HTMLElement | null {
  if (!section || section.dataset[STASH_FLAG] === '1') return null
  section.dataset[STASH_FLAG] = '1'
  section.dataset.spOrigStyle = section.getAttribute('style') || ''
  section.dataset.spOrigMainPos = main.style.position || ''

  const origWidth = section.getBoundingClientRect().width || 600
  if (getComputedStyle(main).position === 'static') main.style.position = 'relative'

  section.style.position = 'absolute'
  section.style.top = '0'
  section.style.left = '0'
  section.style.width = `${origWidth}px`
  section.style.height = '100vh'
  section.style.overflow = 'hidden'
  section.style.visibility = 'hidden'
  section.style.pointerEvents = 'none'
  section.style.zIndex = '0'
  section.setAttribute('aria-hidden', 'true')
  return section
}

/**
 * Take over LinkedIn's column.
 *
 * `keepRenderable` decides how the native saved-posts section is hidden: while a DOM sync
 * is in flight it has to stay laid out (see stashRenderable), otherwise it can simply be
 * display:none'd, which is cheaper and can't leak stray geometry.
 *
 * The right-hand ad rail is deliberately left alone — it belongs to the host page.
 */
export function takeOverLayout(
  layout: Layout,
  host: HTMLElement,
  keepRenderable: boolean,
): HTMLElement[] {
  const { main, centerSection, adAside } = layout
  if (!main) return []

  const touched: (HTMLElement | null)[] = []

  if (centerSection) {
    touched.push(keepRenderable ? stashRenderable(main, centerSection) : hideElement(centerSection))
  }

  // Hide every other element child of <main>: the left rail on the real saved-posts page,
  // and whatever the previous route left behind when we mount synthetically after an SPA
  // navigation. The ad aside and our own host are exempt.
  for (const child of Array.from(main.children)) {
    if (!(child instanceof HTMLElement)) continue
    if (child === host || child === adAside || child === centerSection) continue
    touched.push(hideElement(child))
  }

  return touched.filter((x): x is HTMLElement => !!x)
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
      const main = el.parentElement
      if (main instanceof HTMLElement && el.dataset.spOrigMainPos !== undefined) {
        main.style.position = el.dataset.spOrigMainPos
      }
      delete el.dataset.spOrigStyle
      delete el.dataset.spOrigMainPos
      delete el.dataset[STASH_FLAG]
    }
  }
}

export function removeHost(): void {
  const existing = document.getElementById(SP_HOST_ID)
  if (existing) existing.remove()
}
