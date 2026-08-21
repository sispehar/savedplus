/**
 * Keyboard navigation.
 *
 * A thousand saved posts is a list you drive, not one you point at. `j`/`k` move, the rest
 * act on whatever is focused.
 *
 * Three things make this fiddly in a content script, and each is handled here rather than
 * in the components:
 *
 * 1. **Two listeners.** LinkedIn's own page and our shadow root are separate focus worlds,
 *    so a key pressed while LinkedIn has focus never reaches the shadow root. Both get a
 *    listener; a `handled` marker on the event stops the two from double-firing.
 * 2. **`event.target` lies through a shadow boundary.** From the window listener the target
 *    is the host element, so "am I inside a text field?" has to be asked of
 *    `composedPath()[0]`.
 * 3. **Typing always wins.** Every shortcut is a bare letter, so a listener that doesn't
 *    stand down inside inputs would make the search box unusable.
 */

import { useEffect } from 'react'

export type NavAction =
  | 'next' | 'prev' | 'first' | 'last'
  | 'toggle-read' | 'open' | 'tags' | 'notes' | 'select' | 'search' | 'help' | 'escape'

export type ShortcutRow = { keys: string; label: string }

/** The `?` sheet's contents, kept next to the handler so the two can't drift apart. */
export const SHORTCUTS: ShortcutRow[] = [
  { keys: 'j / ↓', label: 'Next post' },
  { keys: 'k / ↑', label: 'Previous post' },
  { keys: 'g g', label: 'First post' },
  { keys: 'G', label: 'Last post' },
  { keys: 'e', label: 'Mark read / unread' },
  { keys: 't', label: 'Tag this post' },
  { keys: 'n', label: 'Add or edit a note' },
  { keys: 'o', label: 'Open the original on LinkedIn' },
  { keys: 'x', label: 'Select (shift-click a card for a range)' },
  { keys: '/  or  ⌘K', label: 'Search' },
  { keys: '?', label: 'This list' },
  { keys: 'Esc', label: 'Close, or clear the selection' },
]

/** Fields where a bare letter means that letter. */
function isTypingTarget(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  const tag = node.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return node.isContentEditable
}

/** Set on events we've acted on, so the window and shadow-root listeners don't both fire. */
const HANDLED = '__spNavHandled'

type Handled = Event & { [HANDLED]?: boolean }

export function useKeyboardNav(
  hostRoot: ShadowRoot | Document,
  onAction: (action: NavAction) => void,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return

    // `g g` for "first post", the one two-key sequence. Reset by any other key.
    let lastG = 0

    const onKey = (event: Event) => {
      const e = event as KeyboardEvent & Handled
      if (e[HANDLED]) return
      if (e.altKey || e.ctrlKey || e.metaKey) return

      const target = e.composedPath?.()[0] ?? e.target
      const typing = isTypingTarget(target)

      // Escape has to work from inside a field too — it's how you get back out of one.
      if (e.key === 'Escape') {
        e[HANDLED] = true
        onAction('escape')
        return
      }
      if (typing) return

      let action: NavAction | null = null
      switch (e.key) {
        case 'j': case 'ArrowDown': action = 'next'; break
        case 'k': case 'ArrowUp': action = 'prev'; break
        case 'e': action = 'toggle-read'; break
        case 't': action = 'tags'; break
        case 'n': action = 'notes'; break
        case 'o': action = 'open'; break
        case 'x': action = 'select'; break
        case '/': action = 'search'; break
        case '?': action = 'help'; break
        case 'G': action = 'last'; break
        case 'g':
          if (Date.now() - lastG < 600) { action = 'first'; lastG = 0 }
          else lastG = Date.now()
          break
      }
      if (e.key !== 'g') lastG = 0
      if (!action) return

      e[HANDLED] = true
      // Arrow keys and `/` both do something else by default (scroll, quick-find), and `j`
      // is one of LinkedIn's own shortcuts.
      e.preventDefault()
      e.stopPropagation()
      onAction(action)
    }

    window.addEventListener('keydown', onKey)
    hostRoot.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      hostRoot.removeEventListener('keydown', onKey)
    }
  }, [hostRoot, onAction, enabled])
}
