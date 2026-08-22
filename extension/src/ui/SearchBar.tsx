import { useEffect, type RefObject } from 'react'
import { SPIcon } from './SPIcon'
import type { PaletteEntry } from '../types/models'

/**
 * One active filter, as shown next to the result count.
 *
 * Generic on purpose: tags, authors, "untagged", the archive scope and the pending-unsave
 * filter all render as the same chip, and each one knows how to remove itself. The chip row
 * is the only place the whole filter state is visible, which is what keeps a persisted
 * filter from looking like an empty library.
 */
export type FilterChip = {
  key: string
  label: string
  icon?: 'tag' | 'users' | 'filter' | 'bookmark' | 'bookmark-x' | 'alert' | 'copy'
  palette?: PaletteEntry
  onRemove: () => void
}

type Props = {
  value: string
  onChange: (v: string) => void
  chips: FilterChip[]
  onClearAll: () => void
  onToggleUnread: () => void
  unreadOnly: boolean
  resultCount: number
  totalCount: number
  /** The shadow root we mount into — keydown listener attached here, not on window. */
  hostRoot: ShadowRoot | Document
  /** Held by App so `/` can focus the box from anywhere. */
  inputRef: RefObject<HTMLInputElement | null>
  onReindex?: () => void
  indexing?: boolean
}

export function SearchBar({
  value, onChange, chips, onClearAll, onToggleUnread, unreadOnly,
  resultCount, totalCount, hostRoot, inputRef, onReindex, indexing,
}: Props) {
  useEffect(() => {
    const onKey = (e: Event) => {
      const ke = e as KeyboardEvent
      if ((ke.ctrlKey || ke.metaKey) && ke.key === 'k') {
        ke.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    // Listen on both window (so it works when LinkedIn has focus) and hostRoot (when our UI has focus).
    window.addEventListener('keydown', onKey)
    hostRoot.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      hostRoot.removeEventListener('keydown', onKey)
    }
  }, [hostRoot, inputRef])

  const hasFilter = !!value || chips.length > 0 || unreadOnly

  return (
    <>
      <div className="search-wrap">
        <div className="search">
          <SPIcon name="search" size={16} className="search-icon" />
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              chips.length > 0
                ? 'Searching within your filters…'
                : 'Search saved posts, notes and authors…'
            }
            spellCheck={false}
          />
          {value && (
            <button className="search-clear" onClick={() => onChange('')} aria-label="Clear">
              <SPIcon name="x" size={12} stroke={2.4} />
            </button>
          )}
          {!value && <span className="kbd">⌘ K</span>}
        </div>
      </div>
      <div className="search-meta">
        {hasFilter ? (
          <>
            <span className="search-result-count">
              {resultCount}
              <span style={{ color: 'var(--ink-4)' }}> of {totalCount}</span>
            </span>
            {chips.map((chip) => (
              <span
                key={chip.key}
                className="filter-chip"
                style={chip.palette ? {
                  background: chip.palette.bg,
                  borderColor: chip.palette.border,
                  color: chip.palette.ink,
                } : undefined}
              >
                {chip.palette
                  ? <span className="post-tag-dot" style={{ background: chip.palette.color }} />
                  : chip.icon && <SPIcon name={chip.icon} size={10} stroke={2.2} />}
                {chip.label}
                <button
                  className="filter-chip-x"
                  onClick={chip.onRemove}
                  aria-label={`Remove the ${chip.label} filter`}
                >
                  <SPIcon name="x" size={9} stroke={2.8} />
                </button>
              </span>
            ))}
          </>
        ) : (
          <span style={{ color: 'var(--ink-4)' }}>
            <span className="search-result-count">{totalCount}</span> saved posts · click a tag to filter
          </span>
        )}
        <button
          type="button"
          className="filter-chip"
          onClick={onToggleUnread}
          aria-pressed={unreadOnly}
          title={unreadOnly ? 'Show read posts too' : 'Show only unread posts'}
          style={unreadOnly ? {} : {
            background: 'transparent',
            borderColor: 'var(--border-strong)',
            color: 'var(--ink-3)',
          }}
        >
          <SPIcon name={unreadOnly ? 'eye-off' : 'eye'} size={10} stroke={2.2} />
          {unreadOnly ? 'Unread only' : 'All'}
          {/* Decorative. This was a nested `role="button"` span running the same handler as
              the button around it — an ARIA violation for no behaviour, since clicking
              anywhere on the chip already toggles. */}
          {unreadOnly && (
            <span className="filter-chip-x" aria-hidden="true">
              <SPIcon name="x" size={9} stroke={2.8} />
            </span>
          )}
        </button>
        {/* Two or more filters is where clearing them one chip at a time gets tedious. */}
        {chips.length + (value ? 1 : 0) > 1 && (
          <button type="button" className="search-clear-all" onClick={onClearAll}>
            clear all
          </button>
        )}
        <span className="search-hint">
          indexed locally
          {onReindex && (
            <>
              {' · '}
              <button
                type="button"
                onClick={onReindex}
                disabled={indexing}
                style={{
                  color: indexing ? 'var(--ink-4)' : 'var(--accent-ink)',
                  textDecoration: 'underline',
                  fontFamily: 'inherit',
                  cursor: indexing ? 'not-allowed' : 'pointer',
                }}
                title="Re-scan every saved post from LinkedIn. Tags, read marks and notes are kept."
              >
                {indexing ? 'indexing…' : 're-index'}
              </button>
            </>
          )}
        </span>
      </div>
    </>
  )
}
