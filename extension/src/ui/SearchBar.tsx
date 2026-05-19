import { useEffect, useRef } from 'react'
import { SPIcon } from './SPIcon'
import type { PaletteEntry } from '../types/models'

type ActiveTag = { id: string; label: string; palette: PaletteEntry }

type Props = {
  value: string
  onChange: (v: string) => void
  activeTag: ActiveTag | null
  onClearTag: () => void
  onToggleUnread: () => void
  unreadOnly: boolean
  resultCount: number
  totalCount: number
  /** The shadow root we mount into — keydown listener attached here, not on window. */
  hostRoot: ShadowRoot | Document
  onReindex?: () => void
  indexing?: boolean
}

export function SearchBar({
  value, onChange, activeTag, onClearTag, onToggleUnread, unreadOnly,
  resultCount, totalCount, hostRoot, onReindex, indexing,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)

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
  }, [hostRoot])

  const hasFilter = value || activeTag || unreadOnly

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
              activeTag
                ? `Searching within #${activeTag.label}…`
                : 'Search saved posts by author or text…'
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
            {activeTag && (
              <span
                className="filter-chip"
                style={{
                  background: activeTag.palette.bg,
                  borderColor: activeTag.palette.border,
                  color: activeTag.palette.ink,
                }}
              >
                <span className="post-tag-dot" style={{ background: activeTag.palette.color }} />
                {activeTag.label}
                <button className="filter-chip-x" onClick={onClearTag} aria-label="Clear tag filter">
                  <SPIcon name="x" size={9} stroke={2.8} />
                </button>
              </span>
            )}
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
          style={unreadOnly ? {} : {
            background: 'transparent',
            borderColor: 'var(--border-strong)',
            color: 'var(--ink-3)',
          }}
        >
          <SPIcon name={unreadOnly ? 'eye-off' : 'eye'} size={10} stroke={2.2} />
          {unreadOnly ? 'Unread only' : 'All'}
          {unreadOnly && (
            <span
              className="filter-chip-x"
              onClick={(e) => { e.stopPropagation(); onToggleUnread() }}
              role="button"
            >
              <SPIcon name="x" size={9} stroke={2.8} />
            </span>
          )}
        </button>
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
                title="Wipe local cache and re-scrape from LinkedIn"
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
