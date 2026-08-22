import { useState } from 'react'
import { SPIcon } from './SPIcon'
import { SORT_LABELS } from '../lib/prefs'
import type { SavedView } from '../lib/views'
import type { Filter } from './filters'

type Props = {
  views: SavedView[]
  /** Null while the current filter is the default — there'd be nothing to save. */
  currentFilter: Filter | null
  activeViewId: string | null
  onApply: (view: SavedView) => void
  onSave: (name: string) => void
  onDelete: (viewId: string) => void
  /** Renders a view's tag ids as labels for its tooltip. */
  tagLabels: (ids: string[]) => string
}

/** How a stored view reads in its tooltip, so applying one isn't a surprise. */
function describeView(view: SavedView, tagLabels: (ids: string[]) => string): string {
  const bits: string[] = []
  if (view.filter.query) bits.push(`“${view.filter.query}”`)
  if (view.filter.tagIds.length > 0) {
    bits.push(`${view.filter.tagMode === 'all' ? 'all of' : 'any of'} ${tagLabels(view.filter.tagIds)}`)
  }
  if (view.filter.untagged) bits.push('untagged')
  if (view.filter.authorKeys.length > 0) bits.push(`${view.filter.authorKeys.length} author(s)`)
  if (view.filter.unreadOnly) bits.push('unread only')
  if (view.filter.scope !== 'active') bits.push(view.filter.scope)
  bits.push(SORT_LABELS[view.sort].toLowerCase())
  return bits.join(' · ')
}

/**
 * Saved views: a named filter set.
 *
 * The whole filter plus the sort is stored, and applying one replaces the live filter
 * wholesale — half-applied state is worse than none.
 */
export function ViewsPanel({
  views, currentFilter, activeViewId, onApply, onSave, onDelete, tagLabels,
}: Props) {
  const [naming, setNaming] = useState(false)
  const [draft, setDraft] = useState('')

  const submit = () => {
    const name = draft.trim()
    if (!name) { setNaming(false); return }
    onSave(name)
    setDraft('')
    setNaming(false)
  }

  if (views.length === 0 && !currentFilter) return null

  return (
    <div className="tags-panel">
      <div className="tags-panel-hd">
        <span className="tags-panel-hd-title">
          <SPIcon name="filter" size={11} stroke={2} />
          Views
        </span>
        {currentFilter && !naming && (
          <button
            className="tags-panel-hd-add"
            onClick={() => setNaming(true)}
            aria-label="Save the current filters as a view"
            title="Save these filters as a view"
            type="button"
          >
            <SPIcon name="plus" size={13} stroke={2.2} />
          </button>
        )}
      </div>

      {naming && (
        <div className="tag-create-form">
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') { e.stopPropagation(); setNaming(false) }
            }}
            placeholder="View name"
          />
          <div className="tag-create-form-actions">
            <button
              type="button"
              onClick={() => setNaming(false)}
              style={{ fontSize: 12, color: 'var(--ink-3)', padding: '4px 8px' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              style={{
                fontSize: 12, fontWeight: 600,
                background: 'var(--accent)', color: 'white',
                padding: '5px 12px', borderRadius: 6,
              }}
            >
              Save view
            </button>
          </div>
        </div>
      )}

      <div className="tags-list">
        {views.length === 0 && !naming && (
          <div className="tags-panel-empty">
            Filter the list, then save it here to come back to it.
          </div>
        )}
        {views.map((view) => (
          <div
            key={view.id}
            className={'tag-row ' + (activeViewId === view.id ? 'active' : '')}
          >
            <button
              type="button"
              className="tag-row-main"
              onClick={() => onApply(view)}
              title={describeView(view, tagLabels)}
              aria-pressed={activeViewId === view.id}
            >
              <span className="tag-row-dot" style={{ background: 'var(--ink-4)' }} />
              <span className="tag-row-label">{view.name}</span>
            </button>
            <button
              className="tag-row-icon"
              onClick={(e) => {
                e.stopPropagation()
                if (confirm(`Delete the “${view.name}” view? Your posts and tags are untouched.`)) {
                  onDelete(view.id)
                }
              }}
              aria-label={`Delete the ${view.name} view`}
              title="Delete view"
              type="button"
            >
              <SPIcon name="trash" size={11} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
