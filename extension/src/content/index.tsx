/**
 * Content-script router.
 *
 * This file runs in every frame of every linkedin.com page, so it stays deliberately tiny:
 * URL watching, the enabled/disabled flag, deciding which frame owns the shell, and a lazy
 * import of the app bundle when — and only when — this frame is the one that mounts.
 */

import { getDisabled, onDisabledChange } from '../lib/extensionState'
import {
  hostNeedsMount, isInteropFrame, isSavedPostsRoute, isTopFrame, shouldMountHere,
} from './shared'

performance.mark('sp:boot')

type AppModule = typeof import('./bootstrap')

let appMod: AppModule | null = null
let appLoading: Promise<AppModule> | null = null
let saveHookLoaded = false
let disabled = false

// Read the flag in parallel with fetching the app chunk rather than gating on it. Mounting
// still waits for the answer (below) so a disabled tab never flashes the shell.
const disabledReady = getDisabled()
  .then((d) => { disabled = d })
  .catch(() => { /* storage unavailable — treat as enabled */ })

function loadApp(): Promise<AppModule> {
  if (!appLoading) {
    appLoading = import('./bootstrap').then((m) => {
      appMod = m
      performance.mark('sp:chunk-loaded')
      return m
    })
  }
  return appLoading
}

/**
 * Save-time capture, on every LinkedIn page. Separate from the app bundle and React-free,
 * so a feed page pays a couple of kilobytes rather than the whole UI.
 */
async function ensureSaveHook(): Promise<void> {
  await disabledReady
  if (disabled || saveHookLoaded) return
  saveHookLoaded = true
  try {
    const { installSaveHook } = await import('../capture/saveHook')
    installSaveHook()
  } catch (err) {
    console.error('[SavedPlus] save hook failed to load:', err)
  }
}

let syncing: Promise<void> | null = null

/**
 * Bring this frame in line with what the route and frame ownership currently say.
 *
 * Ownership is not settled once per navigation: LinkedIn swaps its interop frame in after
 * the top document has already claimed the route, so a frame that legitimately mounted a
 * moment ago has to hand the shell back. Both the URL watcher and the mount survivor come
 * through here, and concurrent callers share one attempt.
 */
function syncMountState(): Promise<void> {
  if (syncing) return syncing
  syncing = (async () => {
    await disabledReady

    if (disabled || !isSavedPostsRoute()) {
      stopMountSurvivor()
      appMod?.unmount()
      return
    }

    // Observe regardless of which frame ends up owning the shell — the mutation that
    // hands ownership over is exactly the one we'd otherwise sleep through.
    startMountSurvivor()

    if (!shouldMountHere()) {
      appMod?.unmount()
      return
    }

    const mod = await loadApp()

    // The route, the flag and the owning frame can all change while the chunk is in flight.
    if (disabled || !isSavedPostsRoute() || !shouldMountHere()) {
      mod.unmount()
      return
    }
    await mod.mount()
  })()
    .catch((err) => { console.error('[SavedPlus] mount state sync failed:', err) })
    .finally(() => { syncing = null })
  return syncing
}

async function reconcileToUrl(): Promise<void> {
  void ensureSaveHook()
  await syncMountState()
}

// ── Mount survivor ───────────────────────────────────────
// LinkedIn re-renders <main> during its own navigation and can drop our host with it — or
// strand it in the <main> it just navigated away from, which is worse, because the host
// still exists and the shell is simply invisible. hostNeedsMount() covers both.
// It also watches for ownership changing hands, which is the SPA-navigation case: the top
// document claims the route, then LinkedIn hides it and moves the real page into an
// interop frame, and whichever of the two is now wrong has to correct itself.
// Scoped to the saved-posts page: observing every mutation of document.body on the feed
// meant this callback ran on essentially every frame of an infinite scroll.

let survivor: MutationObserver | null = null
let survivorScheduled = 0

function startMountSurvivor(): void {
  if (survivor) return

  const check = () => {
    survivorScheduled = 0
    if (disabled || !isSavedPostsRoute()) return
    if (!shouldMountHere()) { appMod?.unmount(); return }
    if (hostNeedsMount()) void syncMountState()
  }

  survivor = new MutationObserver(() => {
    // Coalesced into one check per frame. Both predicates below measure geometry —
    // shouldMountHere() calls getBoundingClientRect() on every /preload/ iframe, and
    // hostNeedsMount() calls checkVisibility() and getClientRects() on every <main> — and
    // each one forces a synchronous layout. Running that per mutation batch meant a DOM
    // sweep appending a thousand cards paid for a thousand forced layouts, which is the
    // shape of "this extension makes LinkedIn feel slow".
    if (survivorScheduled) return
    survivorScheduled = requestAnimationFrame(check)
  })
  survivor.observe(document.body, { childList: true, subtree: true })
}

function stopMountSurvivor(): void {
  survivor?.disconnect()
  survivor = null
  if (survivorScheduled) {
    cancelAnimationFrame(survivorScheduled)
    survivorScheduled = 0
  }
}

// ── SPA navigation ───────────────────────────────────────

/** The URL a navigation has to be measured against: always the top frame's, since the
 *  interop frame's own URL stays `/preload/` for the whole of its life. */
function routeHref(): string {
  try {
    return window.top?.location.href ?? location.href
  } catch {
    return location.href
  }
}

function installSpaNavWatcher(): void {
  let lastUrl = routeHref()
  const fire = () => {
    const next = routeHref()
    if (next === lastUrl) return
    lastUrl = next
    // The shell renders from our own index, so arriving here by SPA navigation no longer
    // needs a full page reload — we mount over whatever <main> the previous route left
    // behind. (A first-time index still needs LinkedIn's real list; App handles that.)
    void reconcileToUrl()
  }

  // Best-effort pushState/replaceState patch. In MV3 content scripts the page world has
  // its own copy of these so the patch often doesn't intercept LinkedIn's nav — the URL
  // poll below is the reliable backstop. Only worth doing in the top frame: the interop
  // frame's own history is not what routes the page.
  if (isTopFrame()) {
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

  // URL poll. Catches LinkedIn's in-page SPA navigation reliably regardless of which
  // JS context performed the pushState — the only thing that matters is location.href
  // updates synchronously and is visible to both worlds. It is also the *only* signal the
  // interop frame gets, since the navigation happens in a document it doesn't own.
  //
  // Only in the two frames that can ever own the shell. `all_frames: true` puts this script
  // in every same-origin LinkedIn frame, and a subframe's *own* path never changes without a
  // navigation that reloads this script — so a frame that isn't `/preload/` can never
  // satisfy shouldMountHere(), and a 10 Hz timer in it is pure waste. LinkedIn runs several
  // such frames per page, each of which was paying for one.
  if (isTopFrame() || isInteropFrame()) setInterval(fire, 100)
}

installSpaNavWatcher()
void reconcileToUrl()

onDisabledChange((next) => {
  disabled = next
  void reconcileToUrl()
})
