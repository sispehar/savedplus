import { memo, useState } from 'react'
import { SPIcon } from './SPIcon'
import { TagPopover } from './TagPopover'
import { spGetPalette, type TagColorMode } from './palette'
import { spHighlight } from './highlight'
import { formatAge } from './sortGroup'
import type { StoredPost, Tag, Avatar, Thumbnail } from '../types/models'

export type Density = 'compact' | 'regular'
export type ReadStyle = 'dim' | 'strike' | 'collapse' | 'badge'

/** Which inline editor is open on this card. Owned by App, so the keyboard can open them. */
export type CardEditor = 'tags' | 'notes'

type Props = {
  post: StoredPost
  tags: Tag[]
  query: string
  density: Density
  readStyle: ReadStyle
  tagColorMode: TagColorMode
  onToggleRead: (postId: string) => void
  onAddTag: (postId: string, tagId: string) => void
  onRemoveTag: (postId: string, tagId: string) => void
  onCreateTag: (input: { label: string; paletteIdx?: number }) => Tag
  onSelectTag: (tagId: string) => void
  onExpand: (postId: string) => void
  expanded: boolean
  editor: CardEditor | null
  onOpenEditor: (postId: string, kind: CardEditor | null) => void
  onSetNotes: (postId: string, notes: string) => void
  onStageUnsave: (postId: string, on: boolean) => void
  selectMode: boolean
  selected: boolean
  onToggleSelect: (postId: string, range: boolean) => void
  /** Keyboard cursor. Rendered as an inset ring — see the note in components.css. */
  focused: boolean
  /**
   * "Now", frozen when the shell mounted, for the relative age.
   *
   * A prop rather than a `Date.now()` in the body: reading the clock during render makes the
   * component impure, and it stays a primitive that never changes for the life of the mount,
   * so the memo below still holds.
   */
  now: number
}

function PostAvatar({ avatar, isCompany, size = 48 }: { avatar: Avatar; isCompany: boolean; size?: number }) {
  const [c1, c2] = avatar.grad
  const [imgErrored, setImgErrored] = useState(false)
  const showImg = !!avatar.src && !imgErrored
  return (
    <div
      className={'post-avatar ' + (isCompany ? 'is-company' : '')}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.32,
        background: showImg ? 'var(--surface-3)' : `linear-gradient(135deg, ${c1}, ${c2})`,
        color: 'white',
        border: 'none',
      }}
    >
      {showImg ? (
        <img
          className="post-avatar-img"
          src={avatar.src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgErrored(true)}
        />
      ) : (
        avatar.initials
      )}
    </div>
  )
}

function PostThumb({ thumbnail }: { thumbnail: Thumbnail }) {
  const [imgErrored, setImgErrored] = useState(false)
  const showImg = !!thumbnail.src && !imgErrored
  return (
    <div className={'post-thumb ' + (showImg ? 'has-img' : '')}>
      {showImg ? (
        <img
          className="post-thumb-img"
          src={thumbnail.src}
          alt={thumbnail.caption}
          loading="lazy"
          decoding="async"
          onError={() => setImgErrored(true)}
        />
      ) : (
        <span style={{ position: 'relative', zIndex: 1 }}>{thumbnail.caption}</span>
      )}
    </div>
  )
}

/**
 * The note editor.
 *
 * Mounted only while open and keyed on the post, so the draft starts from what's stored and
 * an abandoned draft can't leak onto the next post. Escape is handled here and stopped from
 * propagating, so it cancels this editor rather than reaching the global handler.
 */
function NoteEditor({
  initial, onSave, onCancel,
}: { initial: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial)
  return (
    <div className="post-note-edit" onClick={(e) => e.stopPropagation()}>
      <textarea
        autoFocus
        value={draft}
        placeholder="Why you saved this, what to do with it…"
        rows={3}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); onCancel() }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(draft) }
        }}
      />
      <div className="post-note-edit-actions">
        {/* ↵ and ⏎ are both absent from the mono subset we ship, and render as tofu. */}
        <span className="post-note-hint">⌘ Enter to save</span>
        <button type="button" className="post-note-btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="post-note-btn is-primary" onClick={() => onSave(draft)}>
          Save note
        </button>
      </div>
    </div>
  )
}

function PostCardImpl({
  post, tags, query, density, readStyle, tagColorMode,
  onToggleRead, onAddTag, onRemoveTag, onCreateTag, onSelectTag, onExpand, expanded,
  editor, onOpenEditor, onSetNotes, onStageUnsave,
  selectMode, selected, onToggleSelect, focused, now,
}: Props) {
  const postTags = post.tagIds
    .map((id) => tags.find((t) => t.id === id))
    .filter((t): t is Tag => Boolean(t))

  const popoverOpen = editor === 'tags'
  const pending = !!post.pendingUnsave

  const classes = [
    'post',
    'density-' + density,
    'read-' + readStyle,
    post.isRead ? 'is-read' : '',
    expanded ? 'is-expanded' : '',
    popoverOpen ? 'has-popover' : '',
    selected ? 'is-selected' : '',
    focused ? 'is-focused' : '',
    pending ? 'is-pending-unsave' : '',
    post.archivedAt ? 'is-archived' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const handleToggleTag = (tagId: string) => {
    if (post.tagIds.includes(tagId)) onRemoveTag(post.id, tagId)
    else onAddTag(post.id, tagId)
  }

  const handleCreateAndAdd = (label: string) => {
    const newTag = onCreateTag({ label })
    onAddTag(post.id, newTag.id)
  }

  const avatarSize = density === 'compact' ? 36 : 48

  return (
    <article className={classes} data-sp-post-id={post.id}>
      <div className="post-actions">
        <button
          className={'post-action ' + (post.isRead ? 'is-read' : '')}
          onClick={() => onToggleRead(post.id)}
          title={post.isRead ? 'Mark as unread' : 'Mark as read'}
          aria-label={post.isRead ? 'Mark as unread' : 'Mark as read'}
        >
          <SPIcon name={post.isRead ? 'check-circle' : 'circle'} size={15} stroke={1.8} />
        </button>
        <button
          className={'post-action ' + (popoverOpen ? 'is-active' : '')}
          onClick={() => onOpenEditor(post.id, popoverOpen ? null : 'tags')}
          title="Add tags"
          aria-label="Add tags"
        >
          <SPIcon name="tag" size={14} stroke={1.8} />
        </button>
        <button
          className={'post-action ' + (editor === 'notes' ? 'is-active' : '') + (post.notes ? ' has-note' : '')}
          onClick={() => onOpenEditor(post.id, editor === 'notes' ? null : 'notes')}
          title={post.notes ? 'Edit note' : 'Add a note'}
          aria-label={post.notes ? 'Edit note' : 'Add a note'}
        >
          <SPIcon name="note" size={14} stroke={1.8} />
        </button>
        <div className="post-action-divider" />
        <button
          className={'post-action ' + (pending ? 'is-warn' : '')}
          onClick={() => onStageUnsave(post.id, !pending)}
          title={pending ? 'Cancel the pending unsave' : 'Unsave on LinkedIn (staged, applied later)'}
          aria-label={pending ? 'Cancel the pending unsave' : 'Unsave on LinkedIn'}
        >
          <SPIcon name="bookmark-x" size={14} stroke={1.8} />
        </button>
        <a
          href={post.permalink}
          target="_blank"
          rel="noopener noreferrer"
          className="post-action"
          title="Open original post"
          aria-label="Open original post"
        >
          <SPIcon name="link" size={14} stroke={1.8} />
        </a>
      </div>

      {popoverOpen && (
        <TagPopover
          allTags={tags}
          postTagIds={post.tagIds}
          onToggleTag={handleToggleTag}
          onCreateTag={handleCreateAndAdd}
          onClose={() => onOpenEditor(post.id, null)}
          tagColorMode={tagColorMode}
        />
      )}

      <div className="post-row">
        {selectMode && (
          <button
            className={'post-select ' + (selected ? 'is-on' : '')}
            // Shift-click extends the range; the handler needs the raw modifier state.
            onClick={(e) => { e.stopPropagation(); onToggleSelect(post.id, e.shiftKey) }}
            role="checkbox"
            aria-checked={selected}
            aria-label={selected ? 'Deselect post' : 'Select post'}
            title="Select (shift-click for a range)"
          >
            <SPIcon name={selected ? 'check-square' : 'square'} size={17} stroke={1.7} />
          </button>
        )}
        <PostAvatar avatar={post.avatar} isCompany={post.isCompany} size={avatarSize} />
        <div className="post-meta">
          <div className="post-author">
            <a
              className="post-author-name"
              href={post.permalink.split('?')[0]}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              {spHighlight(post.author, query)}
            </a>
            {post.network && <span className="post-author-deg">· {post.network}</span>}
            <span className="read-badge">
              <SPIcon name="check" size={9} stroke={3} /> Read
            </span>
          </div>
          {post.role && <div className="post-role">{post.role}</div>}
          {/*
            Computed from postedAt, not the scraped string. `relativeTimeAtScrape` is
            LinkedIn's "3d" frozen at the moment we read the card, so a post indexed six
            months ago still claimed to be three days old. postedAt is an exact timestamp
            decoded from the URN and is backfilled onto every stored post, so this is right
            for the whole library; the frozen string is the fallback for the rare row whose
            URN wouldn't decode.
          */}
          <div className="post-time" title={post.postedAt ? new Date(post.postedAt).toLocaleString() : undefined}>
            {formatAge(post.postedAt, now) || post.relativeTimeAtScrape} ·{' '}
            <SPIcon name="globe" size={10} stroke={2} />
          </div>
        </div>
      </div>

      <div className="post-body" onClick={() => onExpand(post.id)}>
        {spHighlight(post.body, query)}
      </div>

      {/* Rendered in both states. Clicking the body toggles too, but that's a mouse-only
          affordance — with the button gone once expanded, there was no keyboard route back. */}
      {post.body.length > 220 && (
        <button
          className="see-more"
          type="button"
          aria-expanded={expanded}
          onClick={(e) => { e.stopPropagation(); onExpand(post.id) }}
        >
          {expanded ? 'see less' : '…see more'}
        </button>
      )}

      {post.thumbnail && <PostThumb thumbnail={post.thumbnail} />}

      {post.linkPreview && (
        <div className="post-thumb-link">
          <div className="post-thumb-link-icon">
            <SPIcon name="link" size={16} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="post-thumb-link-title">{post.linkPreview.title}</div>
            <div className="post-thumb-link-src">{post.linkPreview.site}</div>
          </div>
        </div>
      )}

      {editor === 'notes' ? (
        <NoteEditor
          key={post.id}
          initial={post.notes ?? ''}
          onSave={(text) => { onSetNotes(post.id, text); onOpenEditor(post.id, null) }}
          onCancel={() => onOpenEditor(post.id, null)}
        />
      ) : post.notes ? (
        <button
          type="button"
          className="post-note"
          onClick={() => onOpenEditor(post.id, 'notes')}
          title="Edit note"
          aria-label={`Edit note: ${post.notes}`}
        >
          <SPIcon name="note" size={12} stroke={1.9} className="post-note-icon" />
          <span className="post-note-text">{spHighlight(post.notes, query)}</span>
          <SPIcon name="pencil" size={11} stroke={1.9} className="post-note-pencil" />
        </button>
      ) : null}

      {(postTags.length > 0 || post.isRead || pending || !!post.unsaveError) && (
        <div className="post-tags-row">
          {postTags.map((t) => {
            const p = spGetPalette(t, tagColorMode)
            return (
              <span
                key={t.id}
                className="post-tag"
                style={{
                  ['--t-bg' as string]: p.bg,
                  ['--t-ink' as string]: p.ink,
                  ['--t-border' as string]: p.border,
                  ['--t-color' as string]: p.color,
                }}
              >
                <button
                  type="button"
                  className="post-tag-main"
                  onClick={(e) => { e.stopPropagation(); onSelectTag(t.id) }}
                  title={`Filter by ${t.label}`}
                >
                  <span className="post-tag-dot" />
                  {t.label}
                </button>
                <button
                  type="button"
                  className="post-tag-x"
                  onClick={(e) => { e.stopPropagation(); onRemoveTag(post.id, t.id) }}
                  title="Remove tag"
                  aria-label={`Remove the ${t.label} tag`}
                >
                  <SPIcon name="x" size={8} stroke={2.6} />
                </button>
              </span>
            )
          })}
          {pending && (
            <span
              className="post-tag is-pending"
              title={post.unsaveError
                ? `Still saved on LinkedIn — ${post.unsaveError}`
                : 'Staged to unsave on LinkedIn. Nothing happens until you apply it.'}
            >
              {/* Not a button: this half of the chip is a status, with nothing to activate. */}
              <span className="post-tag-main">
                <SPIcon name="bookmark-x" size={9} stroke={2.4} />
                {post.unsaveError ? 'Unsave failed' : 'Unsave pending'}
              </span>
              <button
                type="button"
                className="post-tag-x"
                onClick={(e) => { e.stopPropagation(); onStageUnsave(post.id, false) }}
                title="Keep this post saved"
                aria-label="Cancel the staged unsave and keep this post saved"
              >
                <SPIcon name="x" size={8} stroke={2.6} />
              </button>
            </span>
          )}
          {post.isRead && (
            <span
              className="post-tag"
              style={{
                marginLeft: 'auto',
                ['--t-bg' as string]: 'var(--accent-tint)',
                ['--t-ink' as string]: 'var(--accent-ink)',
                ['--t-border' as string]: 'var(--accent-soft)',
                ['--t-color' as string]: 'var(--accent)',
              }}
              title="Marked as read"
            >
              <span className="post-tag-main">
                <SPIcon name="check" size={9} stroke={3} />
                Read
              </span>
              <button
                type="button"
                className="post-tag-x"
                onClick={(e) => { e.stopPropagation(); onToggleRead(post.id) }}
                title="Mark as unread"
                aria-label="Mark as unread"
              >
                <SPIcon name="x" size={8} stroke={2.6} />
              </button>
            </span>
          )}
        </div>
      )}
    </article>
  )
}

/**
 * Memoized because a library this size re-renders the whole revealed window otherwise —
 * every keystroke in the search box, every `j`, every selection click. The props are all
 * primitives or stable callbacks from App, so the default shallow compare is enough.
 */
export const PostCard = memo(PostCardImpl)
