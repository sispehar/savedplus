/* Extension components: stats, search, tags panel, popover, onboarding */

/* ─── Stats strip ──────────────────────────────────────────── */

function StatsStrip({ stats, onToggle }) {
  return (
    <div className="stats">
      <span className="stats-mark">
        <span className="stats-mark-dot" />
        SavedPlus
      </span>
      <div className="stat">
        <div className="stat-val">{stats.total}</div>
        <div className="stat-lbl">Saved</div>
      </div>
      <div className="stat">
        <div className="stat-val">{stats.unread}</div>
        <div className="stat-lbl">Unread</div>
      </div>
      <div className="stat">
        <div className="stat-val">{stats.tagged}</div>
        <div className="stat-lbl">Tagged</div>
      </div>
      <div className="stat">
        <div className="stat-val">{stats.tags}</div>
        <div className="stat-lbl">Tags</div>
      </div>
      <div className="stats-spacer" />
      {onToggle && (
        <button type="button" className="stats-toggle" onClick={onToggle}>
          Hide
        </button>
      )}
    </div>
  );
}

/* ─── Search bar ───────────────────────────────────────────── */

function SearchBar({ value, onChange, activeTag, onClearTag, onToggleUnread, unreadOnly, resultCount, totalCount }) {
  const inputRef = React.useRef(null);

  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hasFilter = value || activeTag || unreadOnly;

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
                : "Search saved posts by author or text…"
            }
            spellCheck={false}
          />
          {value && (
            <button className="search-clear" onClick={() => onChange("")} aria-label="Clear">
              <SPIcon name="x" size={12} stroke={2.4} />
            </button>
          )}
          {!value && (
            <span className="kbd">⌘ K</span>
          )}
        </div>
      </div>
      <div className="search-meta">
        {hasFilter ? (
          <>
            <span className="search-result-count">
              {resultCount}
              <span style={{ color: "var(--ink-4)" }}> of {totalCount}</span>
            </span>
            {activeTag && (
              <span className="filter-chip" style={{
                "--accent-tint": activeTag.palette.bg,
                "--accent-soft": activeTag.palette.border,
                "--accent-ink": activeTag.palette.ink,
                background: activeTag.palette.bg,
                borderColor: activeTag.palette.border,
                color: activeTag.palette.ink,
              }}>
                <span className="post-tag-dot" style={{ background: activeTag.palette.color }} />
                {activeTag.label}
                <button className="filter-chip-x" onClick={onClearTag} aria-label="Clear tag filter">
                  <SPIcon name="x" size={9} stroke={2.8} />
                </button>
              </span>
            )}
            <button
              type="button"
              className="filter-chip"
              onClick={onToggleUnread}
              style={unreadOnly ? {} : {
                background: "transparent",
                borderColor: "var(--border-strong)",
                color: "var(--ink-3)",
              }}
            >
              <SPIcon name={unreadOnly ? "eye-off" : "eye"} size={10} stroke={2.2} />
              {unreadOnly ? "Unread only" : "All"}
              {unreadOnly && (
                <button className="filter-chip-x" onClick={(e) => { e.stopPropagation(); onToggleUnread(); }}>
                  <SPIcon name="x" size={9} stroke={2.8} />
                </button>
              )}
            </button>
          </>
        ) : (
          <span style={{ color: "var(--ink-4)" }}>
            <span className="search-result-count">{totalCount}</span> saved posts · click a tag to filter
          </span>
        )}
        <span className="search-hint">indexed locally</span>
      </div>
    </>
  );
}

/* ─── Tags panel ───────────────────────────────────────────── */

function TagsPanel({ tags, activeTagId, onSelect, onDelete, onCreate, postsByTag, tagColorMode }) {
  const [creating, setCreating] = React.useState(false);
  const [draftName, setDraftName] = React.useState("");
  const [draftPaletteIdx, setDraftPaletteIdx] = React.useState(0);
  const [hoveredId, setHoveredId] = React.useState(null);

  const submit = () => {
    const name = draftName.trim();
    if (!name) { setCreating(false); return; }
    onCreate({ label: name, paletteIdx: draftPaletteIdx });
    setDraftName("");
    setDraftPaletteIdx((draftPaletteIdx + 1) % SP_TAG_PALETTE.length);
    setCreating(false);
  };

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
          <SPIcon name={creating ? "minus" : "plus"} size={13} stroke={2.2} />
        </button>
      </div>

      {creating && (
        <div className="tag-create-form">
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") setCreating(false);
            }}
            placeholder="Tag name"
          />
          <div className="tag-create-form-row">
            {SP_TAG_PALETTE.map((p, i) => (
              <button
                key={p.name}
                className={"tag-create-form-swatch " + (i === draftPaletteIdx ? "active" : "")}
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
              style={{ fontSize: 12, color: "var(--ink-3)", padding: "4px 8px" }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              style={{
                fontSize: 12, fontWeight: 600,
                background: "var(--accent)", color: "white",
                padding: "5px 12px", borderRadius: 6,
              }}
            >
              Create
            </button>
          </div>
        </div>
      )}

      <div className="tags-list">
        <div
          className={"tag-row " + (!activeTagId ? "active" : "")}
          onClick={() => onSelect(null)}
        >
          <span className="tag-row-dot" style={{ background: "var(--ink-4)" }} />
          <span className="tag-row-label">All saved</span>
          <span className="tag-row-count">{Object.values(postsByTag).reduce((a, b) => a + b, 0) || ""}</span>
        </div>
        {tags.map((t) => {
          const palette = spGetPalette(t, tagColorMode);
          const isActive = activeTagId === t.id;
          const count = postsByTag[t.id] || 0;
          return (
            <div
              key={t.id}
              className={"tag-row " + (isActive ? "active" : "")}
              onClick={() => onSelect(t.id)}
              onMouseEnter={() => setHoveredId(t.id)}
              onMouseLeave={() => setHoveredId(null)}
              style={isActive ? {
                background: palette.bg, color: palette.ink,
              } : {}}
            >
              <span className="tag-row-dot" style={{ background: palette.color }} />
              <span className="tag-row-label">{t.label}</span>
              {hoveredId === t.id && onDelete ? (
                <button
                  className="tag-row-count"
                  style={{ color: "var(--ink-4)", padding: 2 }}
                  onClick={(e) => { e.stopPropagation(); onDelete(t.id); }}
                  aria-label="Delete tag"
                  title="Delete tag"
                >
                  <SPIcon name="trash" size={12} />
                </button>
              ) : (
                <span className="tag-row-count">{count || "—"}</span>
              )}
            </div>
          );
        })}
        {!creating && (
          <button
            className="tag-create-row"
            onClick={() => setCreating(true)}
          >
            <SPIcon name="plus" size={12} stroke={2} />
            New tag
          </button>
        )}
      </div>
    </div>
  );
}

/* ─── Tag popover (added inline on a post) ─────────────────── */

function TagPopover({ allTags, postTagIds, onToggleTag, onCreateTag, onClose, tagColorMode }) {
  const [query, setQuery] = React.useState("");
  const inputRef = React.useRef(null);
  React.useEffect(() => { inputRef.current?.focus(); }, []);

  const filtered = allTags.filter((t) =>
    t.label.toLowerCase().includes(query.toLowerCase())
  );
  const exactMatch = allTags.some((t) => t.label.toLowerCase() === query.toLowerCase().trim());
  const canCreate = query.trim() && !exactMatch;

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
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && canCreate) {
              onCreateTag(query.trim());
              setQuery("");
            }
          }}
        />
        <div className="tag-popover-list">
          {filtered.map((t) => {
            const palette = spGetPalette(t, tagColorMode);
            const isChecked = postTagIds.includes(t.id);
            return (
              <button
                key={t.id}
                className={"tag-popover-row " + (isChecked ? "checked" : "")}
                onClick={() => onToggleTag(t.id)}
                style={{ width: "100%", textAlign: "left" }}
              >
                <span className="tag-popover-row-check">
                  {isChecked && <SPIcon name="check" size={11} stroke={2.6} />}
                </span>
                <span className="tag-popover-row-dot" style={{ background: palette.color }} />
                <span className="tag-popover-row-label">{t.label}</span>
              </button>
            );
          })}
          {filtered.length === 0 && !canCreate && (
            <div style={{ padding: "16px 8px", textAlign: "center", color: "var(--ink-4)", fontSize: 12 }}>
              No tags match
            </div>
          )}
        </div>
        {canCreate && (
          <>
            <div className="tag-popover-divider" />
            <button
              className="tag-popover-create"
              onClick={() => { onCreateTag(query.trim()); setQuery(""); }}
              style={{ width: "100%", textAlign: "left" }}
            >
              <SPIcon name="plus" size={13} stroke={2.2} />
              Create "{query.trim()}"
            </button>
          </>
        )}
      </div>
    </>
  );
}

/* ─── Onboarding ───────────────────────────────────────────── */

function OnboardingOverlay({ totalPosts, onDone }) {
  const [progress, setProgress] = React.useState(0);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    const start = Date.now();
    const duration = 2200;
    let raf;
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      setProgress(t);
      if (t < 1) raf = requestAnimationFrame(tick);
      else {
        setDone(true);
        setTimeout(onDone, 450);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  const indexed = Math.round(progress * totalPosts);
  const stages = [
    "Scanning saved posts…",
    "Extracting authors and text…",
    "Building search index…",
    "Ready.",
  ];
  const stageIdx = Math.min(3, Math.floor(progress * 4));

  return (
    <div className="onboard-scrim">
      <div className="onboard-card">
        <div className="onboard-icon">SP</div>
        <h2 className="onboard-title">
          {done ? "You're all set." : "Indexing your saved posts"}
        </h2>
        <p className="onboard-sub">
          {done
            ? "Search, tag, and mark-read are ready. Nothing leaves your browser."
            : "SavedPlus is reading every post you've saved so you can search them. This only happens once."}
        </p>
        <div className="onboard-progress-wrap">
          <div className="onboard-progress-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <div className="onboard-status">
          <span className="onboard-status-now">{stages[stageIdx]}</span>
          <span>{indexed} / {totalPosts}</span>
        </div>
      </div>
    </div>
  );
}

window.StatsStrip = StatsStrip;
window.SearchBar = SearchBar;
window.TagsPanel = TagsPanel;
window.TagPopover = TagPopover;
window.OnboardingOverlay = OnboardingOverlay;
