import { useMemo, useState } from 'react'
import { SPIcon } from './SPIcon'
import type { AuthorFacet } from './filters'

const COLLAPSED_ROWS = 8

type Props = {
  facets: AuthorFacet[]
  selected: string[]
  onToggle: (authorKey: string) => void
  onClear: () => void
  onHide: () => void
}

/**
 * Who fills the library.
 *
 * The facet is computed over the *unfiltered* active posts, so the counts don't collapse to
 * 1 as soon as one author is picked — a filter panel whose numbers change to match itself is
 * useless for deciding what to click next. Selecting several authors is an OR.
 */
export function AuthorPanel({ facets, selected, onToggle, onClear, onHide }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [needle, setNeedle] = useState('')

  const shown = useMemo(() => {
    const q = needle.trim().toLowerCase()
    const matched = q ? facets.filter((f) => f.label.toLowerCase().includes(q)) : facets
    // Selected authors are pinned so an active filter never hides below the fold.
    const chosen = matched.filter((f) => selected.includes(f.key))
    const rest = matched.filter((f) => !selected.includes(f.key))
    const list = [...chosen, ...rest]
    return expanded || q ? list : list.slice(0, COLLAPSED_ROWS)
  }, [facets, needle, expanded, selected])

  if (facets.length === 0) return null

  return (
    <div className="tags-panel">
      <div className="tags-panel-hd">
        <span className="tags-panel-hd-title">
          <SPIcon name="users" size={11} stroke={2} />
          Authors
        </span>
        {selected.length > 0 && (
          <button className="tags-panel-hd-clear" onClick={onClear} type="button">clear</button>
        )}
        <button
          className="tags-panel-hd-add"
          onClick={onHide}
          aria-label="Hide the authors panel"
          title="Hide"
          type="button"
        >
          <SPIcon name="minus" size={13} stroke={2.2} />
        </button>
      </div>

      {(expanded || facets.length > COLLAPSED_ROWS) && (
        <div className="tags-panel-filter">
          <input
            value={needle}
            onChange={(e) => setNeedle(e.target.value)}
            placeholder={`Filter ${facets.length} authors…`}
            spellCheck={false}
          />
        </div>
      )}

      <div className="tags-list">
        {shown.map((f) => {
          const isActive = selected.includes(f.key)
          return (
            <div key={f.key} className={'tag-row ' + (isActive ? 'active' : '')}>
              <button
                type="button"
                className="tag-row-main"
                onClick={() => onToggle(f.key)}
                title={`${f.count} post${f.count === 1 ? '' : 's'} by ${f.label}`}
                aria-pressed={isActive}
              >
                <span className="tag-row-check">
                  {isActive && <SPIcon name="check" size={10} stroke={3} />}
                </span>
                <span className="tag-row-label">{f.label}</span>
                <span className="tag-row-count">{f.count}</span>
              </button>
            </div>
          )
        })}
        {!needle.trim() && facets.length > COLLAPSED_ROWS && (
          <button className="tag-create-row" onClick={() => setExpanded((x) => !x)} type="button">
            <SPIcon name={expanded ? 'chevron-down' : 'chevron-right'} size={12} stroke={2} />
            {expanded ? 'Show fewer' : `Show all ${facets.length}`}
          </button>
        )}
      </div>
    </div>
  )
}
