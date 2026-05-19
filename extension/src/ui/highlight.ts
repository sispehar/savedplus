import { Fragment, type ReactNode, createElement } from 'react'

/** Wrap query matches in <mark> for highlight; safe regex escape. */
export function spHighlight(text: string, query: string): ReactNode {
  if (!query) return text
  const q = query.trim()
  if (!q) return text
  try {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(${escaped})`, 'gi')
    const parts = text.split(re)
    return createElement(
      Fragment,
      null,
      ...parts.map((p, i) =>
        re.test(p) ? createElement('mark', { key: i }, p) : p,
      ),
    )
  } catch {
    return text
  }
}
