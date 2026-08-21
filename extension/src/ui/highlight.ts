import { Fragment, type ReactNode, createElement } from 'react'

/** Wrap query matches in <mark> for highlight; safe regex escape. */
export function spHighlight(text: string, query: string): ReactNode {
  if (!query) return text
  const q = query.trim()
  if (!q) return text
  try {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
    if (parts.length === 1) return text
    return createElement(
      Fragment,
      null,
      // String.split with a capturing group always puts the matches at odd indices, so
      // parity is the classifier. Re-testing each part against the regex is wrong here:
      // a /g regex carries lastIndex between .test() calls and mis-classifies alternating
      // parts (every other match would render unhighlighted).
      ...parts.map((p, i) => (i % 2 === 1 ? createElement('mark', { key: i }, p) : p)),
    )
  } catch {
    return text
  }
}
