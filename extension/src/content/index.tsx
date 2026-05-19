import { createRoot, type Root } from 'react-dom/client'
import { App } from '../ui/App'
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
let attachTimer: number | null = null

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
  const { main, centerSection, adAside } = findLayout()
  if (!main || !centerSection) {
    if (attachAttempts++ < MAX_ATTACH_ATTEMPTS) {
      attachTimer = window.setTimeout(mount, 500)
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
  if (isSavedPostsUrl()) mount()
  else unmount()
}

function installSpaNavWatcher() {
  const fire = () => queueMicrotask(reconcileToUrl)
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

installSpaNavWatcher()
installMountSurvivor()
reconcileToUrl()
