import { useState } from 'react'
import { SPIcon } from './SPIcon'
import { TagPopover } from './TagPopover'
import type { TagColorMode } from './palette'
import type { Tag } from '../types/models'

type Props = {
  count: number
  /** How many posts the current filter shows, for "select all". */
  filteredCount: number
  tags: Tag[]
  tagColorMode: TagColorMode
  /** Tags every selected post already carries — what the popover shows as checked. */
  sharedTagIds: string[]
  onToggleTag: (tagId: string, on: boolean) => void
  onCreateTag: (label: string) => void
  onSetRead: (isRead: boolean) => void
  onStageUnsave: () => void
  onExport: () => void
  onSelectAll: () => void
  onClear: () => void
  onExit: () => void
}

/**
 * The bulk action bar.
 *
 * Fixed to the bottom of the viewport rather than the list, because the selection is made by
 * scrolling and the actions have to stay reachable. Destructive actions use `--warn`, which
 * is the token the design already reserved for them.
 */
export function SelectionBar({
  count, filteredCount, tags, tagColorMode, sharedTagIds,
  onToggleTag, onCreateTag, onSetRead, onStageUnsave, onExport, onSelectAll, onClear, onExit,
}: Props) {
  const [tagsOpen, setTagsOpen] = useState(false)
  const none = count === 0

  return (
    <div className="sel-bar" role="toolbar" aria-label="Bulk actions">
      <span className="sel-bar-count">
        <SPIcon name="check-square" size={14} stroke={1.8} />
        {none ? 'Select posts' : `${count} selected`}
      </span>

      {count < filteredCount && (
        <button className="sel-bar-btn" onClick={onSelectAll} type="button">
          Select all {filteredCount}
        </button>
      )}

      <div className="sel-bar-divider" />

      <div className="sel-bar-tagwrap">
        <button
          className={'sel-bar-btn' + (tagsOpen ? ' is-active' : '')}
          onClick={() => setTagsOpen((o) => !o)}
          disabled={none}
          type="button"
        >
          <SPIcon name="tag" size={13} stroke={1.9} />
          Tag
        </button>
        {tagsOpen && (
          <TagPopover
            allTags={tags}
            postTagIds={sharedTagIds}
            // Checked means "all of them have it", so toggling off removes it from all.
            onToggleTag={(tagId) => onToggleTag(tagId, !sharedTagIds.includes(tagId))}
            onCreateTag={onCreateTag}
            onClose={() => setTagsOpen(false)}
            tagColorMode={tagColorMode}
          />
        )}
      </div>

      <button className="sel-bar-btn" onClick={() => onSetRead(true)} disabled={none} type="button">
        <SPIcon name="check-circle" size={13} stroke={1.9} />
        Read
      </button>
      <button className="sel-bar-btn" onClick={() => onSetRead(false)} disabled={none} type="button">
        <SPIcon name="circle" size={13} stroke={1.9} />
        Unread
      </button>
      <button className="sel-bar-btn" onClick={onExport} disabled={none} type="button">
        <SPIcon name="download" size={13} stroke={1.9} />
        Export
      </button>
      <button className="sel-bar-btn is-warn" onClick={onStageUnsave} disabled={none} type="button">
        <SPIcon name="bookmark-x" size={13} stroke={1.9} />
        Unsave
      </button>

      <div className="sel-bar-divider" />

      {!none && (
        <button className="sel-bar-plain" onClick={onClear} type="button">Clear</button>
      )}
      <button className="sel-bar-plain" onClick={onExit} type="button" aria-label="Leave select mode">
        Done
      </button>
    </div>
  )
}
