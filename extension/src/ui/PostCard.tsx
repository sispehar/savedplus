import { useState } from 'react'
import { SPIcon } from './SPIcon'
import { TagPopover } from './TagPopover'
import { spGetPalette, type TagColorMode } from './palette'
import { spHighlight } from './highlight'
import type { StoredPost, Tag, Avatar, Thumbnail } from '../types/models'

export type Density = 'compact' | 'regular'
export type ReadStyle = 'dim' | 'strike' | 'collapse' | 'badge'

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

export function PostCard({
  post, tags, query, density, readStyle, tagColorMode,
  onToggleRead, onAddTag, onRemoveTag, onCreateTag, onSelectTag, onExpand, expanded,
}: Props) {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const postTags = post.tagIds
    .map((id) => tags.find((t) => t.id === id))
    .filter((t): t is Tag => Boolean(t))

  const classes = [
    'post',
    'density-' + density,
    'read-' + readStyle,
    post.isRead ? 'is-read' : '',
    expanded ? 'is-expanded' : '',
    popoverOpen ? 'has-popover' : '',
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

  const copyLink = () => {
    try { navigator.clipboard.writeText(post.permalink) } catch { /* ignore */ }
  }

  const avatarSize = density === 'compact' ? 36 : 48

  return (
    <article className={classes}>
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
          onClick={() => setPopoverOpen((o) => !o)}
          title="Add tags"
          aria-label="Add tags"
        >
          <SPIcon name="tag" size={14} stroke={1.8} />
        </button>
        <div className="post-action-divider" />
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
        <div className="post-action-menu">
          <button
            className="post-action"
            title="More"
            aria-label="More actions"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <SPIcon name="dot-3" size={16} />
          </button>
          {menuOpen && (
            <>
              <div className="popover-scrim" onClick={() => setMenuOpen(false)} />
              <div
                style={{
                  position: 'absolute', top: 32, right: 0, width: 180,
                  background: 'var(--surface)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 8,
                  boxShadow: 'var(--shadow-lg)',
                  padding: 4,
                  zIndex: 30,
                }}
              >
                <button
                  onClick={() => { setMenuOpen(false); copyLink() }}
                  style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', fontSize: 13, fontWeight: 500, borderRadius: 5, color: 'var(--ink-2)' }}
                >
                  <SPIcon name="link" size={13} />
                  Copy link
                </button>
                <button
                  onClick={() => { setMenuOpen(false); onToggleRead(post.id) }}
                  style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', fontSize: 13, fontWeight: 500, borderRadius: 5, color: 'var(--ink-2)' }}
                >
                  <SPIcon name={post.isRead ? 'circle' : 'check-circle'} size={13} />
                  {post.isRead ? 'Mark unread' : 'Mark read'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {popoverOpen && (
        <TagPopover
          allTags={tags}
          postTagIds={post.tagIds}
          onToggleTag={handleToggleTag}
          onCreateTag={handleCreateAndAdd}
          onClose={() => setPopoverOpen(false)}
          tagColorMode={tagColorMode}
        />
      )}

      <div className="post-row">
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
          <div className="post-time">
            {post.relativeTimeAtScrape} · <SPIcon name="globe" size={10} stroke={2} />
          </div>
        </div>
      </div>

      <div className="post-body" onClick={() => onExpand(post.id)}>
        {spHighlight(post.body, query)}
      </div>

      {!expanded && post.body.length > 220 && (
        <button
          className="see-more"
          onClick={(e) => { e.stopPropagation(); onExpand(post.id) }}
        >
          …see more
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

      {(postTags.length > 0 || post.isRead) && (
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
                onClick={(e) => { e.stopPropagation(); onSelectTag(t.id) }}
                role="button"
                title={`Filter by ${t.label}`}
              >
                <span className="post-tag-dot" />
                {t.label}
                <span
                  className="post-tag-x"
                  onClick={(e) => { e.stopPropagation(); onRemoveTag(post.id, t.id) }}
                  title="Remove tag"
                  role="button"
                >
                  <SPIcon name="x" size={8} stroke={2.6} />
                </span>
              </span>
            )
          })}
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
              <SPIcon name="check" size={9} stroke={3} />
              Read
              <span
                className="post-tag-x"
                onClick={(e) => { e.stopPropagation(); onToggleRead(post.id) }}
                title="Mark as unread"
                role="button"
              >
                <SPIcon name="x" size={8} stroke={2.6} />
              </span>
            </span>
          )}
        </div>
      )}
    </article>
  )
}
