import { useState } from 'react'
import { SPIcon } from './SPIcon'
import { SP_TAG_PALETTE, spGetPalette, type TagColorMode } from './palette'
import type { Tag } from '../types/models'

type Props = {
  tags: Tag[]
  activeTagId: string | null
  onSelect: (tagId: string | null) => void
  onCreate: (input: { label: string; paletteIdx: number }) => Tag
  onDelete: (tagId: string) => void
  postsByTag: Record<string, number>
  tagColorMode: TagColorMode
}

export function TagsPanel({
  tags, activeTagId, onSelect, onCreate, onDelete, postsByTag, tagColorMode,
}: Props) {
  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftPaletteIdx, setDraftPaletteIdx] = useState(0)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const submit = () => {
    const name = draftName.trim()
    if (!name) { setCreating(false); return }
    onCreate({ label: name, paletteIdx: draftPaletteIdx })
    setDraftName('')
    setDraftPaletteIdx((draftPaletteIdx + 1) % SP_TAG_PALETTE.length)
    setCreating(false)
  }

  const total = Object.values(postsByTag).reduce((a, b) => a + b, 0)

  return (
    <div className="tags-panel">
      <div className="tags-panel-hd">
        <span className="tags-panel-hd-title">
          <SPIcon name="tag" size={11} stroke={2} />
          Tags
        </span>
        <button
          className="tags-panel-hd-add"
          onClick={() => setCreating((c) => !c)}
          aria-label="New tag"
        >
          <SPIcon name={creating ? 'minus' : 'plus'} size={13} stroke={2.2} />
        </button>
      </div>

      {creating && (
        <div className="tag-create-form">
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') setCreating(false)
            }}
            placeholder="Tag name"
          />
          <div className="tag-create-form-row">
            {SP_TAG_PALETTE.map((p, i) => (
              <button
                key={p.name}
                className={'tag-create-form-swatch ' + (i === draftPaletteIdx ? 'active' : '')}
                style={{ background: p.color }}
                onClick={() => setDraftPaletteIdx(i)}
                aria-label={p.name}
              />
            ))}
          </div>
          <div className="tag-create-form-actions">
            <button
              type="button"
              onClick={() => setCreating(false)}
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
              Create
            </button>
          </div>
        </div>
      )}

      <div className="tags-list">
        <div
          className={'tag-row ' + (!activeTagId ? 'active' : '')}
          onClick={() => onSelect(null)}
        >
          <span className="tag-row-dot" style={{ background: 'var(--ink-4)' }} />
          <span className="tag-row-label">All saved</span>
          <span className="tag-row-count">{total || ''}</span>
        </div>
        {tags.map((t) => {
          const palette = spGetPalette(t, tagColorMode)
          const isActive = activeTagId === t.id
          const count = postsByTag[t.id] || 0
          return (
            <div
              key={t.id}
              className={'tag-row ' + (isActive ? 'active' : '')}
              onClick={() => onSelect(t.id)}
              onMouseEnter={() => setHoveredId(t.id)}
              onMouseLeave={() => setHoveredId(null)}
              style={isActive ? { background: palette.bg, color: palette.ink } : {}}
            >
              <span className="tag-row-dot" style={{ background: palette.color }} />
              <span className="tag-row-label">{t.label}</span>
              {hoveredId === t.id ? (
                <button
                  className="tag-row-count"
                  style={{ color: 'var(--ink-4)', padding: 2 }}
                  onClick={(e) => {
                    e.stopPropagation()
                    const n = count || 0
                    const msg = n > 0
                      ? `Delete the "${t.label}" tag? It will be removed from ${n} post${n === 1 ? '' : 's'}. The posts themselves stay indexed.`
                      : `Delete the "${t.label}" tag?`
                    if (confirm(msg)) onDelete(t.id)
                  }}
                  aria-label="Delete tag"
                  title="Delete tag"
                >
                  <SPIcon name="trash" size={12} />
                </button>
              ) : (
                <span className="tag-row-count">{count || '—'}</span>
              )}
            </div>
          )
        })}
        {!creating && (
          <button className="tag-create-row" onClick={() => setCreating(true)}>
            <SPIcon name="plus" size={12} stroke={2} />
            New tag
          </button>
        )}
      </div>
    </div>
  )
}
