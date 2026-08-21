/**
 * The app half of the content script — React, the UI, and the stylesheets.
 *
 * Loaded lazily by ./index.tsx and only on the saved-posts URL, so the ~190 KB React
 * bundle no longer parses on every LinkedIn feed, profile and messaging page.
 */

import { createRoot, type Root } from 'react-dom/client'
import { App } from '../ui/App'
import { ensureFonts } from './fonts'
import { readBootHint } from '../lib/bootHint'
import {
  applyHostMode,
  ensureHost,
  findLayout,
  removeHost,
  restoreNative,
  takeOverLayout,
  waitForLayout,
} from './mount'

/**
 * - `overlay`      host invisible, LinkedIn fully visible (first-run indexing)
 * - `shell`        host owns the column, LinkedIn's section display:none
 * - `shell-syncing` same, but LinkedIn's section stays laid out so its lazy renderer
 *                   keeps producing cards for an in-flight DOM sync
 */
export type LayoutMode = 'overlay' | 'shell' | 'shell-syncing'

let reactRoot: Root | null = null
/** The container `reactRoot` was created against, so we can tell when it has gone stale. */
let rootContainer: Element | null = null
let mutated: HTMLElement[] = []
let hostEl: HTMLElement | null = null
let currentMode: LayoutMode | null = null
let mountInFlight: Promise<void> | null = null

function setLayoutMode(mode: LayoutMode): void {
  if (mode === currentMode) return
  currentMode = mode
  if (!hostEl) return

  if (mode === 'overlay') {
    applyHostMode(hostEl, 'modal-only')
    restoreNative(mutated)
    mutated = []
    return
  }

  applyHostMode(hostEl, 'full-shell')
  // Re-apply from scratch: switching between shell and shell-syncing swaps how the native
  // section is hidden. These are synchronous style writes with no layout flush between
  // them, so the restore never reaches the screen.
  restoreNative(mutated)
  mutated = takeOverLayout(findLayout(), hostEl, mode === 'shell-syncing')
}

async function doMount(): Promise<void> {
  ensureFonts()

  const layout = await waitForLayout()
  if (!layout?.main) {
    // There is nowhere to mount. If an earlier mount is still sitting in a subtree LinkedIn
    // has since hidden, take it down rather than leave it rendering — and syncing — where
    // nobody can see it. Returning early instead, as this used to, left a shell that passed
    // every "is it mounted?" check while the user looked at LinkedIn's own page. The
    // survivor mounts again the moment a laid-out <main> exists.
    if (hostEl && !hostEl.checkVisibility()) unmount()
    console.warn('[SavedPlus] no <main> element found; not mounting')
    return
  }

  const target = ensureHost(layout.main, layout.adAside)
  if (!target) return
  hostEl = target.host

  /*
   * ensureHost hands back a brand-new container whenever the previous host went away —
   * which is what LinkedIn's router does on the way into saved-posts: it pushStates, then
   * tears <main> down and rebuilds it for the new route, taking our host with it. The
   * mount survivor notices and calls back in here, but the module-level root still pointed
   * at the *old*, now-detached container, so render() painted into a node nobody can see.
   * The shell came back empty and stayed empty until a reload reset this module.
   */
  const staleRoot = reactRoot && rootContainer !== target.reactContainer ? reactRoot : null
  if (staleRoot) {
    reactRoot = null
    rootContainer = null
  }

  // Decide the layout before React renders anything. The hint is synchronous, so a
  // returning user gets the shell on this very frame instead of waiting for IndexedDB;
  // a first-run user stays invisible so the scraper can still see LinkedIn's list.
  // Returning users start in shell-syncing because a background sync follows immediately
  // and needs the native section laid out — it is visually identical to plain shell.
  const hint = readBootHint()
  currentMode = null
  setLayoutMode(hint.onboarded ? 'shell-syncing' : 'overlay')

  if (!reactRoot) {
    reactRoot = createRoot(target.reactContainer)
    rootContainer = target.reactContainer
  }
  reactRoot.render(<App hostRoot={target.shadowRoot} setLayoutMode={setLayoutMode} bootHint={hint} />)

  // Dropped only once the replacement is on screen, so a throw in here can't leave the
  // page blank. Left alone, its effects keep running against a tree nobody can see.
  if (staleRoot) {
    try {
      staleRoot.unmount()
    } catch {
      // Already torn down with its container; the tree we just rendered is the live one.
    }
  }

  performance.mark('sp:mounted')
  console.info('[SavedPlus] mounted on /my-items/saved-posts/')
}

/** Mount the shell. Concurrent calls (URL watcher + mount survivor) share one attempt. */
export function mount(): Promise<void> {
  if (mountInFlight) return mountInFlight
  mountInFlight = doMount()
    .catch((err) => { console.error('[SavedPlus] mount failed:', err) })
    .finally(() => { mountInFlight = null })
  return mountInFlight
}

export function unmount(): void {
  if (reactRoot) {
    reactRoot.unmount()
    reactRoot = null
    rootContainer = null
  }
  restoreNative(mutated)
  mutated = []
  removeHost()
  hostEl = null
  currentMode = null
}
