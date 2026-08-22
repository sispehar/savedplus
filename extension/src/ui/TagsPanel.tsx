import { useState } from 'react'
import { SPIcon } from './SPIcon'
import { SP_TAG_PALETTE, spGetPalette, type TagColorMode } from './palette'
import type { TagMode } from './filters'
import type { Tag } from '../types/models'

type Props = {
  tags: Tag[]
  /** Several tags can be active at once; the mode below decides how they combine. */
  activeTagIds: string[]
  tagMode: TagMode
  untagged: boolean
  onToggleTag: (tagId: string) => void
  onSetTagMode: (mode: TagMode) => void
  onToggleUntagged: () => void
  onClearTags: () => void
  onCreate: (input: { label: string; paletteIdx: number }) => Tag
  onDelete: (tagId: string) => void
  onRename: (tagId: string, label: string) => void
  onRecolor: (tagId: string, paletteIdx: number) => void
  onMerge: (fromId: string, intoId: string) => void
  /** New order, top to bottom. */
  onReorder: (orderedIds: string[]) => void
  postsByTag: Record<string, number>
  untaggedCount: number
  totalCount: number
  tagColorMode: TagColorMode
}

/**
 * Rename, recolour, merge, reorder, delete — one popover per tag.
 *
 * Merge is the one that touches posts, so it names the number it will move and asks. It is
 * also the only non-reversible action here: the source tag stops existing.
 */
function TagEditor({
  tag, tags, count, onRename, onRecolor, onMerge, onDelete, onMove, onClose,
}: {
  tag: Tag
  tags: Tag[]
  count: number
  onRename: (label: string) => void
  onRecolor: (paletteIdx: number) => void
  onMerge: (intoId: string) => void
  onDelete: () => void
  onMove: (delta: number) => void
  onClose: () => void
}) {
  const [label, setLabel] = useState(tag.label)

  const commit = () => {
    const trimmed = label.trim()
    if (trimmed && trimmed !== tag.label) onRename(trimmed)
    onClose()
  }

  return (
    <>
      <div className="popover-scrim" onClick={onClose} />
      <div className="tag-editor" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Edit ${tag.label}`}>
        <input
          autoFocus
          className="tag-editor-name"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') { e.stopPropagation(); onClose() }
          }}
          aria-label="Tag name"
        />
        <div className="tag-editor-row">
          {SP_TAG_PALETTE.map((p, i) => (
            <button
              key={p.name}
              className={'tag-create-form-swatch ' + (i === tag.paletteIdx ? 'active' : '')}
              style={{ background: p.color }}
              onClick={() => onRecolor(i)}
              aria-label={p.name}
              title={p.name}
              type="button"
            />
          ))}
        </div>

        <div className="tag-editor-row is-split">
          <button className="tag-editor-btn" onClick={() => onMove(-1)} type="button" title="Move up">
            <SPIcon name="arrow-up" size={12} stroke={2} />
          </button>
          <button className="tag-editor-btn" onClick={() => onMove(1)} type="button" title="Move down">
            <SPIcon name="arrow-down" size={12} stroke={2} />
          </button>
          <span className="tag-editor-hint">{count} post{count === 1 ? '' : 's'}</span>
        </div>

        {tags.length > 1 && (
          <label className="tag-editor-merge">
            <SPIcon name="merge" size={12} stroke={1.9} />
            <select
              value=""
              onChange={(e) => {
                const intoId = e.target.value
                if (!intoId) return
                const into = tags.find((t) => t.id === intoId)
                if (!into) return
                if (confirm(
                  `Merge “${tag.label}” into “${into.label}”?\n\n` +
                  `${count} post${count === 1 ? '' : 's'} will carry “${into.label}” instead, and ` +
                  `“${tag.label}” will be deleted. No posts are removed.`,
                )) {
                  onMerge(intoId)
                  onClose()
                }
              }}
            >
              <option value="">Merge into…</option>
              {tags.filter((t) => t.id !== tag.id).map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </label>
        )}

        <div className="tag-editor-foot">
          <button
            className="tag-editor-del"
            onClick={() => {
              const msg = count > 0
                ? `Delete the “${tag.label}” tag? It will be removed from ${count} post${count === 1 ? '' : 's'}. The posts themselves stay indexed.`
                : `Delete the “${tag.label}” tag?`
              if (confirm(msg)) { onDelete(); onClose() }
            }}
            type="button"
          >
            <SPIcon name="trash" size={11} />
            Delete
          </button>
          <button className="tag-editor-save" onClick={commit} type="button">Done</button>
        </div>
      </div>
    </>
  )
}

export function TagsPanel({
  tags, activeTagIds, tagMode, untagged, onToggleTag, onSetTagMode, onToggleUntagged,
  onClearTags, onCreate, onDelete, onRename, onRecolor, onMerge, onReorder,
  postsByTag, untaggedCount, totalCount, tagColorMode,
}: Props) {
  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftPaletteIdx, setDraftPaletteIdx] = useState(0)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const submit = () => {
    const name = draftName.trim()
    if (!name) { setCreating(false); return }
    onCreate({ label: name, paletteIdx: draftPaletteIdx })
    setDraftName('')
    setDraftPaletteIdx((draftPaletteIdx + 1) % SP_TAG_PALETTE.length)
    setCreating(false)
  }

  /** Drop `dragId` where `overId` currently sits. */
  const dropOn = (overId: string) => {
    if (!dragId || dragId === overId) return
    const ids = tags.map((t) => t.id).filter((id) => id !== dragId)
    const at = ids.indexOf(overId)
    ids.splice(at < 0 ? ids.length : at, 0, dragId)
    onReorder(ids)
    setDragId(null)
  }

  const move = (tagId: string, delta: number) => {
    const ids = tags.map((t) => t.id)
    const from = ids.indexOf(tagId)
    const to = from + delta
    if (from < 0 || to < 0 || to >= ids.length) return
    ids.splice(to, 0, ids.splice(from, 1)[0])
    onReorder(ids)
  }

  const editing = editingId ? tags.find((t) => t.id === editingId) ?? null : null
  const noFilter = activeTagIds.length === 0 && !untagged

  return (
    <div className="tags-panel">
      <div className="tags-panel-hd">
        <span className="tags-panel-hd-title">
          <SPIcon name="tag" size={11} stroke={2} />
          Tags
        </span>
        {!noFilter && (
          <button className="tags-panel-hd-clear" onClick={onClearTags} type="button">clear</button>
        )}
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
              if (e.key === 'Escape') { e.stopPropagation(); setCreating(false) }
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

      {/* Only meaningful with two or more tags picked, so it appears exactly then. */}
      {activeTagIds.length > 1 && (
        <div className="tag-mode">
          <span className="tag-mode-label">Match</span>
          <div className="set-seg">
            <button
              className={'set-seg-btn' + (tagMode === 'any' ? ' is-active' : '')}
              onClick={() => onSetTagMode('any')}
              type="button"
            >
              Any
            </button>
            <button
              className={'set-seg-btn' + (tagMode === 'all' ? ' is-active' : '')}
              onClick={() => onSetTagMode('all')}
              type="button"
            >
              All
            </button>
          </div>
        </div>
      )}

      <div className="tags-list">
        <div className={'tag-row ' + (noFilter ? 'active' : '')}>
          <button
            type="button"
            className="tag-row-main"
            onClick={onClearTags}
            aria-pressed={noFilter}
          >
            <span className="tag-row-dot" style={{ background: 'var(--ink-4)' }} />
            <span className="tag-row-label">All saved</span>
            <span className="tag-row-count">{totalCount || ''}</span>
          </button>
        </div>

        <div className={'tag-row ' + (untagged ? 'active' : '')}>
          <button
            type="button"
            className="tag-row-main"
            onClick={onToggleUntagged}
            title="Posts with no tags at all"
            aria-pressed={untagged}
          >
            <span className="tag-row-check">
              {untagged && <SPIcon name="check" size={10} stroke={3} />}
            </span>
            <span className="tag-row-label">Untagged</span>
            <span className="tag-row-count">{untaggedCount || '—'}</span>
          </button>
        </div>

        {tags.map((t) => {
          const palette = spGetPalette(t, tagColorMode)
          const isActive = activeTagIds.includes(t.id)
          const count = postsByTag[t.id] || 0
          return (
            <div
              key={t.id}
              className={'tag-row is-draggable ' + (isActive ? 'active' : '') + (dragId === t.id ? ' is-dragging' : '')}
              style={isActive ? { background: palette.bg, color: palette.ink } : {}}
              draggable
              onDragStart={() => setDragId(t.id)}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => { if (dragId) e.preventDefault() }}
              onDrop={(e) => { e.preventDefault(); dropOn(t.id) }}
            >
              <button
                type="button"
                className="tag-row-main"
                onClick={() => onToggleTag(t.id)}
                aria-pressed={isActive}
              >
                {/* Decorative: dragging is mouse-only, and the tag editor's ↑/↓ buttons are
                    the keyboard route to the same reordering. */}
                <span className="tag-row-grip" aria-hidden="true">
                  <SPIcon name="grip" size={11} />
                </span>
                <span className="tag-row-dot" style={{ background: palette.color }} />
                <span className="tag-row-label">{t.label}</span>
                <span className="tag-row-count">{count || '—'}</span>
              </button>
              <button
                className="tag-row-icon"
                onClick={(e) => { e.stopPropagation(); setEditingId(t.id) }}
                aria-label={`Edit the ${t.label} tag`}
                title="Rename, recolour, merge…"
                type="button"
              >
                <SPIcon name="pencil" size={11} />
              </button>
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

      {editing && (
        <TagEditor
          tag={editing}
          tags={tags}
          count={postsByTag[editing.id] || 0}
          onRename={(label) => onRename(editing.id, label)}
          onRecolor={(idx) => onRecolor(editing.id, idx)}
          onMerge={(intoId) => onMerge(editing.id, intoId)}
          onDelete={() => onDelete(editing.id)}
          onMove={(delta) => move(editing.id, delta)}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  )
}
