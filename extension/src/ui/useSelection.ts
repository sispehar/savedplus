/**
 * Bulk selection.
 *
 * The only interesting part is the range: shift-clicking selects everything between the
 * last click and this one *in the order currently displayed*, which is why the ordered id
 * list is passed in on every toggle rather than held here. Sorting or filtering between two
 * clicks changes what "between" means, and the visible order is the only answer that
 * matches what the user sees.
 */

import { useCallback, useMemo, useState } from 'react'

export type SelectionApi = {
  selected: Set<string>
  count: number
  isSelected: (id: string) => boolean
  /** Click a card's checkbox. `range` extends from the previous click instead of toggling. */
  toggle: (id: string, orderedIds: string[], range?: boolean) => void
  set: (ids: string[]) => void
  clear: () => void
}

export function useSelection(): SelectionApi {
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [anchor, setAnchor] = useState<string | null>(null)

  const toggle = useCallback((id: string, orderedIds: string[], range = false) => {
    setSelected((current) => {
      const next = new Set(current)
      const from = anchor !== null ? orderedIds.indexOf(anchor) : -1
      const to = orderedIds.indexOf(id)

      if (range && from !== -1 && to !== -1) {
        const [lo, hi] = from < to ? [from, to] : [to, from]
        // A range always selects. Shift-clicking to *deselect* a span reads as a bug the
        // first time it happens by accident, and the selection bar has a clear-all anyway.
        for (let i = lo; i <= hi; i++) next.add(orderedIds[i])
        return next
      }

      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    // The anchor follows the last plain click, not the last range — so a range can be
    // extended from where it started.
    if (!range) setAnchor(id)
  }, [anchor])

  const set = useCallback((ids: string[]) => {
    setSelected(new Set(ids))
    setAnchor(ids.length > 0 ? ids[ids.length - 1] : null)
  }, [])

  const clear = useCallback(() => {
    setSelected(new Set())
    setAnchor(null)
  }, [])

  return useMemo<SelectionApi>(() => ({
    selected,
    count: selected.size,
    isSelected: (id: string) => selected.has(id),
    toggle,
    set,
    clear,
  }), [selected, toggle, set, clear])
}
