/* Post card with hover actions, tag chips, read toggle, expandable body */

/* Highlight matches in body text. Returns array of strings/JSX. */
function spHighlight(text, query) {
  if (!query) return text;
  const q = query.trim();
  if (!q) return text;
  try {
    const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
    const parts = text.split(re);
    return parts.map((p, i) =>
      re.test(p) ? <mark key={i}>{p}</mark> : p
    );
  } catch {
    return text;
  }
}

function PostAvatar({ avatar, isCompany, size = 48 }) {
  const grad = avatar?.grad || ["#aaa", "#777"];
  return (
    <div
      className={"post-avatar " + (isCompany ? "is-company" : "")}
      style={{
        width: size, height: size, fontSize: size * 0.32,
        background: `linear-gradient(135deg, ${grad[0]}, ${grad[1]})`,
        color: "white",
        border: "none",
      }}
    >
      {avatar?.initials}
    </div>
  );
}

function PostCard({
  post, tags, query, density, readStyle, tagCreationMode, tagColorMode,
  onToggleRead, onAddTag, onRemoveTag, onCreateTag, onSelectTag, onExpand, expanded,
}) {
  const [popoverOpen, setPopoverOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);

  const postTags = post.tagIds
    .map((id) => tags.find((t) => t.id === id))
    .filter(Boolean);

  const classes = [
    "post",
    "density-" + density,
    "read-" + readStyle,
    post.isRead ? "is-read" : "",
    expanded ? "is-expanded" : "",
    popoverOpen ? "has-popover" : "",
  ].join(" ");

  const handleToggleTag = (tagId) => {
    if (post.tagIds.includes(tagId)) onRemoveTag(post.id, tagId);
    else onAddTag(post.id, tagId);
  };

  const handleCreateAndAdd = (label) => {
    const newTag = onCreateTag({ label });
    onAddTag(post.id, newTag.id);
  };

  // For inline mode, the "+ Tag" affordance lives in the tag row.
  // For menu mode, "Add tags" appears in the ... dropdown.
  // For hover mode (default), it's an icon in the hover action bar.

  return (
    <article className={classes}>
      <div className="post-actions">
        <button
          className={"post-action " + (post.isRead ? "is-read" : "")}
          onClick={() => onToggleRead(post.id)}
          title={post.isRead ? "Mark as unread" : "Mark as read"}
        >
          <SPIcon name={post.isRead ? "check-circle" : "circle"} size={15} stroke={1.8} />
        </button>
        {tagCreationMode === "hover" && (
          <button
            className={"post-action " + (popoverOpen ? "is-active" : "")}
            onClick={() => setPopoverOpen((o) => !o)}
            title="Add tags"
          >
            <SPIcon name="tag" size={14} stroke={1.8} />
          </button>
        )}
        <div className="post-action-divider" />
        <button className="post-action" title="Unsave">
          <SPIcon name="bookmark-filled" size={14} stroke={1.8} />
        </button>
        <div className="post-action-menu" style={{ position: "relative" }}>
          <button
            className="post-action"
            title="More"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <SPIcon name="dot-3" size={16} />
          </button>
          {menuOpen && tagCreationMode === "menu" && (
            <>
              <div className="popover-scrim" onClick={() => setMenuOpen(false)} />
              <div style={{
                position: "absolute", top: 32, right: 0, width: 180,
                background: "var(--surface)",
                border: "1px solid var(--border-strong)",
                borderRadius: 8,
                boxShadow: "var(--shadow-lg)",
                padding: 4,
                zIndex: 30,
              }}>
                <button
                  onClick={() => { setMenuOpen(false); setPopoverOpen(true); }}
                  style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", fontSize: 13, fontWeight: 500, borderRadius: 5 }}
                  onMouseEnter={(e) => e.currentTarget.style.background = "var(--surface-3)"}
                  onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                >
                  <SPIcon name="tag" size={13} />
                  Add tags…
                </button>
                <button
                  onClick={() => { setMenuOpen(false); onToggleRead(post.id); }}
                  style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", fontSize: 13, fontWeight: 500, borderRadius: 5 }}
                  onMouseEnter={(e) => e.currentTarget.style.background = "var(--surface-3)"}
                  onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                >
                  <SPIcon name={post.isRead ? "circle" : "check-circle"} size={13} />
                  {post.isRead ? "Mark unread" : "Mark read"}
                </button>
                <div style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />
                <button
                  onClick={() => setMenuOpen(false)}
                  style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", fontSize: 13, fontWeight: 500, borderRadius: 5, color: "var(--ink-3)" }}
                  onMouseEnter={(e) => e.currentTarget.style.background = "var(--surface-3)"}
                  onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                >
                  <SPIcon name="link" size={13} />
                  Copy link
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
        <PostAvatar avatar={post.avatar} isCompany={post.isCompany} size={density === "compact" ? 36 : 48} />
        <div className="post-meta">
          <div className="post-author">
            <span className="post-author-name">
              {spHighlight(post.author, query)}
            </span>
            {post.network && <span className="post-author-deg">· {post.network}</span>}
            <span className="read-badge">
              <SPIcon name="check" size={9} stroke={3} /> Read
            </span>
          </div>
          <div className="post-role">{post.role}</div>
          <div className="post-time">
            {post.time} · <SPIcon name="globe" size={10} stroke={2} />
          </div>
        </div>
      </div>

      <div className="post-body" onClick={() => onExpand(post.id)}>
        {spHighlight(post.body, query)}
      </div>

      {!expanded && post.body.length > 220 && (
        <button
          className="see-more"
          onClick={(e) => { e.stopPropagation(); onExpand(post.id); }}
        >
          …see more
        </button>
      )}

      {post.thumbnail && (
        <div className="post-thumb">
          <span style={{ position: "relative", zIndex: 1 }}>{post.thumbnail.caption}</span>
        </div>
      )}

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

      {(postTags.length > 0 || tagCreationMode === "inline") && (
        <div className="post-tags-row">
          {postTags.map((t) => {
            const p = spGetPalette(t, tagColorMode);
            return (
              <span
                key={t.id}
                className="post-tag"
                style={{ "--t-bg": p.bg, "--t-ink": p.ink, "--t-border": p.border, "--t-color": p.color }}
                onClick={(e) => { e.stopPropagation(); onSelectTag(t.id); }}
                role="button"
                title={`Filter by ${t.label}`}
              >
                <span className="post-tag-dot" />
                {t.label}
                <span
                  className="post-tag-x"
                  onClick={(e) => { e.stopPropagation(); onRemoveTag(post.id, t.id); }}
                  title="Remove tag"
                >
                  <SPIcon name="x" size={8} stroke={2.6} />
                </span>
              </span>
            );
          })}
          {tagCreationMode === "inline" && (
            <button
              className="post-add-tag"
              onClick={() => setPopoverOpen(true)}
            >
              <SPIcon name="plus" size={10} stroke={2.5} />
              Tag
            </button>
          )}
        </div>
      )}
    </article>
  );
}

window.PostCard = PostCard;
window.spHighlight = spHighlight;
