import { useEffect, useRef, useState } from 'react'
import { SPIcon } from './SPIcon'
import { spGetPalette, type TagColorMode } from './palette'
import type { Tag } from '../types/models'

type Props = {
  allTags: Tag[]
  postTagIds: string[]
  onToggleTag: (tagId: string) => void
  onCreateTag: (label: string) => void
  onClose: () => void
  tagColorMode: TagColorMode
}

export function TagPopover({
  allTags, postTagIds, onToggleTag, onCreateTag, onClose, tagColorMode,
}: Props) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])

  // Escape used to be handled only on the search input, so once focus moved to a tag row
  // or the create button the popover could only be dismissed by clicking the scrim.
  useEffect(() => {
    const onKey = (e: Event) => {
      if ((e as KeyboardEvent).key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    // Capture on the document so it fires wherever focus has landed inside the shadow root.
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const createTag = (label: string) => {
    onCreateTag(label)
    setQuery('')
    // Keep the keyboard where the user left it, so they can add another tag or hit Escape.
    inputRef.current?.focus()
  }

  const filtered = allTags.filter((t) =>
    t.label.toLowerCase().includes(query.toLowerCase()),
  )
  const exactMatch = allTags.some(
    (t) => t.label.toLowerCase() === query.toLowerCase().trim(),
  )
  const canCreate = !!query.trim() && !exactMatch

  return (
    <>
      <div className="popover-scrim" onClick={onClose} />
      <div className="tag-popover" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="tag-popover-search"
          placeholder="Search or create a tag…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canCreate) createTag(query.trim())
          }}
        />
        <div className="tag-popover-list">
          {filtered.map((t) => {
            const palette = spGetPalette(t, tagColorMode)
            const isChecked = postTagIds.includes(t.id)
            return (
              <button
                key={t.id}
                className={'tag-popover-row ' + (isChecked ? 'checked' : '')}
                onClick={() => onToggleTag(t.id)}
              >
                <span className="tag-popover-row-check">
                  {isChecked && <SPIcon name="check" size={11} stroke={2.6} />}
                </span>
                <span className="tag-popover-row-dot" style={{ background: palette.color }} />
                <span className="tag-popover-row-label">{t.label}</span>
              </button>
            )
          })}
          {filtered.length === 0 && !canCreate && (
            <div style={{ padding: '16px 8px', textAlign: 'center', color: 'var(--ink-4)', fontSize: 12 }}>
              No tags match
            </div>
          )}
        </div>
        {canCreate && (
          <>
            <div className="tag-popover-divider" />
            <button
              className="tag-popover-create"
              onClick={() => createTag(query.trim())}
            >
              <SPIcon name="plus" size={13} stroke={2.2} />
              Create "{query.trim()}"
            </button>
          </>
        )}
      </div>
    </>
  )
}
