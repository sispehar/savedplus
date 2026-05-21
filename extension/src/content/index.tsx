import { createRoot, type Root } from 'react-dom/client'
import { App } from '../ui/App'
import { getDisabled, onDisabledChange } from '../lib/extensionState'
import {
  applyHostMode,
  ensureHost,
  findLayout,
  hideLeftRail,
  isSavedPostsUrl,
  removeHost,
  restoreNative,
  stashCenterSection,
} from './mount'

let reactRoot: Root | null = null
let mutated: HTMLElement[] = []
let hostEl: HTMLElement | null = null
let attachAttempts = 0
const MAX_ATTACH_ATTEMPTS = 40
const ATTACH_RETRY_MS = 150
let attachTimer: number | null = null
// Mirrored from chrome.storage.local — when true the extension stays unmounted and
// LinkedIn's native saved-posts view is visible. Toggled from the popup.
let disabled = false

/** Switch between 'overlay' (LinkedIn visible, host invisible — for first-time indexing
 *  and manual re-index) and 'shell' (LinkedIn hidden, host owns the column — post-onboarding). */
function setLayoutMode(mode: 'overlay' | 'shell') {
  if (mode === 'shell') {
    const { leftRail, centerSection } = findLayout()
    if (hostEl) applyHostMode(hostEl, 'full-shell')
    const hiddenRail = hideLeftRail(leftRail)
    const stashedSection = stashCenterSection(centerSection)
    mutated = [hiddenRail, stashedSection].filter((x): x is HTMLElement => !!x)
  } else {
    if (hostEl) applyHostMode(hostEl, 'modal-only')
    restoreNative(mutated)
    mutated = []
  }
}

function mount() {
  if (disabled) return
  const { main, centerSection, adAside } = findLayout()
  if (!main || !centerSection) {
    if (attachAttempts++ < MAX_ATTACH_ATTEMPTS) {
      attachTimer = window.setTimeout(mount, ATTACH_RETRY_MS)
    }
    return
  }

  attachAttempts = 0
  if (attachTimer != null) {
    clearTimeout(attachTimer)
    attachTimer = null
  }

  const target = ensureHost(main, adAside)
  if (!target) return
  hostEl = target.host

  if (!reactRoot) {
    reactRoot = createRoot(target.reactContainer)
  }
  reactRoot.render(<App hostRoot={target.shadowRoot} setLayoutMode={setLayoutMode} />)

  console.info('[SavedPlus] mounted on /my-items/saved-posts/')
}

function unmount() {
  if (reactRoot) {
    reactRoot.unmount()
    reactRoot = null
  }
  restoreNative(mutated)
  mutated = []
  removeHost()
  hostEl = null
}

function reconcileToUrl() {
  // Each reconcile gets a fresh retry budget. Without this, attachAttempts accumulates
  // across SPA navigations (e.g., feed → saved-posts → feed → saved-posts) and the
  // counter eventually exceeds MAX_ATTACH_ATTEMPTS so no future mounts can happen.
  if (attachTimer != null) {
    clearTimeout(attachTimer)
    attachTimer = null
  }
  attachAttempts = 0
  if (disabled || !isSavedPostsUrl()) unmount()
  else mount()
}

const SAVED_PATH_RE = /^\/my-items\/saved-posts\/?$/

function handleNavTransition(prevHref: string): void {
  // LinkedIn quirk: clicking the "Saved items" link from the feed updates location.href
  // and document.title via pushState but the SPA router never actually mounts the
  // saved-posts layout (verified via playwright — <main> stays as feed content even
  // after 8s, zero saved-posts artifacts in the document). A full reload gets us the
  // server-rendered saved-posts page our scraper depends on.
  try {
    const prevPath = new URL(prevHref).pathname
    if (isSavedPostsUrl() && !SAVED_PATH_RE.test(prevPath)) {
      location.reload()
      return
    }
  } catch { /* malformed prev URL — skip the reload check */ }
  queueMicrotask(reconcileToUrl)
}

function installSpaNavWatcher() {
  let lastUrl = location.href
  const fire = () => {
    const prev = lastUrl
    lastUrl = location.href
    handleNavTransition(prev)
  }
  // Best-effort pushState/replaceState patch. In MV3 content scripts the page world has
  // its own copy of these so the patch often doesn't intercept LinkedIn's nav — the URL
  // poll below is the reliable backstop.
  const wrap = <T extends keyof History>(name: T) => {
    const orig = history[name] as History[T]
    if (typeof orig !== 'function') return
    const dispatcher = function (this: History, ...args: unknown[]) {
      const ret = (orig as (...a: unknown[]) => unknown).apply(this, args)
      fire()
      return ret
    }
    Object.defineProperty(history, name, { value: dispatcher, writable: true })
  }
  wrap('pushState')
  wrap('replaceState')
  window.addEventListener('popstate', fire)
  window.addEventListener('hashchange', fire)

  // URL poll. Catches LinkedIn's in-page SPA navigation reliably regardless of which
  // JS context performed the pushState — the only thing that matters is location.href
  // updates synchronously and is visible to both worlds.
  setInterval(() => {
    if (location.href !== lastUrl) fire()
  }, 100)
}

function installMountSurvivor() {
  const obs = new MutationObserver(() => {
    if (!isSavedPostsUrl()) return
    if (!document.getElementById('savedplus-root')) {
      mount()
    }
  })
  obs.observe(document.body, { childList: true, subtree: true })
}

// Defer initial reconcile until we've read the disabled flag. Otherwise we'd briefly
// mount → unmount on tabs where the user has the extension disabled.
void getDisabled().then((d) => {
  disabled = d
  installSpaNavWatcher()
  installMountSurvivor()
  reconcileToUrl()
})

onDisabledChange((next) => {
  disabled = next
  reconcileToUrl()
})
