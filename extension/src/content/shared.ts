/**
 * Constants and predicates shared between the content-script router and the lazily-loaded
 * app bundle. Nothing here may import React, the UI, or the stylesheets — this module is
 * pulled into the router chunk that runs on *every* LinkedIn page, in *every* frame.
 */

export const SP_HOST_ID = 'savedplus-root'

export const SAVED_PATH_RE = /^\/my-items\/saved-posts\/?$/

/**
 * LinkedIn's interop frame.
 *
 * Arriving at saved-posts by SPA navigation does not re-render the page. The top document
 * stays whatever the new React app was showing, LinkedIn hides that route's whole subtree
 * (`display:none` on an ancestor of `<main>`) and drops the *legacy* saved-posts document
 * into a full-viewport same-origin iframe at `/preload/?_bprMode=vanilla`. That frame is
 * the page as far as the user is concerned; the top document is a husk.
 *
 * The frame's own URL never becomes the saved-posts URL, so nothing about `location` in
 * here identifies it — hence a separate path test plus the top frame's URL.
 */
export const INTEROP_PATH_RE = /^\/preload\/?$/

/** Below this the frame is one of LinkedIn's hidden prefetch/beacon iframes, not the page. */
const INTEROP_MIN_PX = 200

export function isTopFrame(): boolean {
  return window.top === window.self
}

/**
 * The pathname that decides the route.
 *
 * Always the top frame's: in the interop frame our own `location.pathname` is `/preload/`,
 * which matches nothing. Same-origin by construction (the manifest only matches
 * www.linkedin.com), but a cross-origin top would throw, so fall back to our own URL.
 */
function routePathname(): string {
  try {
    return window.top?.location.pathname ?? location.pathname
  } catch {
    return location.pathname
  }
}

/** True when the *route* — not necessarily this frame's URL — is the saved-posts page. */
export function isSavedPostsRoute(): boolean {
  return SAVED_PATH_RE.test(routePathname())
}

/** True when this frame is LinkedIn's interop frame rather than the top document. */
export function isInteropFrame(): boolean {
  return !isTopFrame() && INTEROP_PATH_RE.test(location.pathname)
}

/** True when a laid-out interop frame is on screen, i.e. the top document is a husk. */
export function interopFrameOwnsPage(): boolean {
  for (const f of document.querySelectorAll<HTMLIFrameElement>('iframe[src*="/preload/"]')) {
    const r = f.getBoundingClientRect()
    if (r.width >= INTEROP_MIN_PX && r.height >= INTEROP_MIN_PX) return true
  }
  return false
}

/**
 * Should *this frame* be the one holding the shell right now?
 *
 * Exactly one frame may answer yes, or the user gets two Apps syncing over each other.
 * The top frame owns the page on a direct load (where the legacy saved-posts document *is*
 * the top document) and hands ownership to the interop frame the moment LinkedIn swaps one
 * in. Ownership flips mid-life, so this has to be re-checked on DOM mutations, not just on
 * URL changes.
 */
export function shouldMountHere(): boolean {
  if (!isSavedPostsRoute()) return false
  return isTopFrame() ? !interopFrameOwnsPage() : isInteropFrame()
}

/**
 * The `<main>` the current route actually renders into.
 *
 * Deliberately not just the first one. LinkedIn's router can leave the previous route's
 * `<main>` in the document — display:none'd, and sometimes still *ahead* of the new one in
 * document order — so `querySelector('main')` can hand back a page the user navigated away
 * from. Mounting into that puts the entire shell inside a hidden subtree, where it renders
 * perfectly and is completely invisible.
 *
 * A `<main>` generating no layout boxes is never a candidate, *including when it is the
 * only one in the document*. That case is not hypothetical: after an SPA navigation the
 * husk top document holds exactly one `<main>`, hidden, and the old `mains.length < 2`
 * short-circuit returned it before this filter ever ran. The shell then mounted inside it
 * and went on to render, paint and complete a sync at zero width — indistinguishable, from
 * the outside, from the extension never having loaded.
 */
export function pickMain(): HTMLElement | null {
  const laidOut = Array.from(document.querySelectorAll<HTMLElement>('main'))
    .filter((m) => m.getClientRects().length > 0)

  if (laidOut.length < 2) return laidOut[0] ?? null
  return laidOut.find((m) => m.querySelector('section[class*="grid__col"]')) ?? laidOut[0]
}

/**
 * True when the shell isn't where the user can see it: no host at all, or a host stranded
 * in a `<main>` the router has moved on from. The old "is there a host?" test passed in
 * the stranded case, which is what left the page looking like the extension never loaded.
 */
export function hostNeedsMount(): boolean {
  const host = document.getElementById(SP_HOST_ID)
  if (!host?.isConnected) return true

  // Measure rather than infer. Comparing parents catches the host being left behind in a
  // <main> we can still see, but not the subtree above it being hidden — and by the time
  // that has happened there may be no laid-out <main> left to compare against, so the test
  // below silently passes a shell nobody can see. checkVisibility() answers the question
  // the user is actually asking. It reports display:none only, so the deliberately 0×0
  // host of a first-run overlay mount is still visible by this measure.
  if (!host.checkVisibility()) return true

  const main = pickMain()
  return main !== null && host.parentElement !== main
}
