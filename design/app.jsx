/* SavedPlus — main app */

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accent": "#0e7c66",
  "density": "regular",
  "searchPosition": "panel-top",
  "tagsPosition": "left",
  "readStyle": "dim",
  "showStats": true,
  "tagColorMode": "auto",
  "tagCreationMode": "hover"
}/*EDITMODE-END*/;

const ACCENT_OPTIONS = [
  { value: "#0e7c66", tone: "#08493c", tint: "#def0eb", soft: "#bfe0d6", tintLight: "#f3f9f7" },  // emerald
  { value: "#4f46e5", tone: "#26239e", tint: "#e7e5fb", soft: "#cdc9f5", tintLight: "#f4f3fd" },  // indigo
  { value: "#b95620", tone: "#6f3210", tint: "#fbe6d2", soft: "#f0cda3", tintLight: "#fdf4ea" },  // amber
  { value: "#0e7490", tone: "#073e4e", tint: "#d6eef3", soft: "#a8d8e3", tintLight: "#eef8fb" },  // teal
];

function applyAccent(hex) {
  const opt = ACCENT_OPTIONS.find((o) => o.value === hex) || ACCENT_OPTIONS[0];
  const root = document.documentElement;
  root.style.setProperty("--accent", opt.value);
  root.style.setProperty("--accent-2", opt.tone);
  root.style.setProperty("--accent-ink", opt.tone);
  root.style.setProperty("--accent-soft", opt.soft);
  root.style.setProperty("--accent-tint", opt.tint);
}

/* Fuzzy-ish search across author, role, body, tag labels */
function searchMatch(post, tagsById, q) {
  if (!q) return true;
  const needle = q.toLowerCase().trim();
  if (!needle) return true;
  const hay = [
    post.author, post.role || "", post.body,
    ...(post.linkPreview ? [post.linkPreview.title, post.linkPreview.site] : []),
    ...post.tagIds.map((id) => tagsById[id]?.label || ""),
  ].join(" ").toLowerCase();
  return hay.includes(needle);
}

function App() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);

  // Mock data state
  const [tags, setTags] = React.useState(() => SP_INITIAL_TAGS);
  const [posts, setPosts] = React.useState(() => SP_POSTS);

  // UI state
  const [query, setQuery] = React.useState("");
  const [activeTagId, setActiveTagId] = React.useState(null);
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [expandedIds, setExpandedIds] = React.useState(() => new Set());
  const [showOnboarding, setShowOnboarding] = React.useState(() => {
    try { return localStorage.getItem("sp.onboarded.v1") !== "1"; }
    catch { return true; }
  });
  const [showStats, setShowStats] = React.useState(true);

  React.useEffect(() => { applyAccent(t.accent); }, [t.accent]);

  const tagsById = React.useMemo(() => Object.fromEntries(tags.map((tg) => [tg.id, tg])), [tags]);

  /* derived */
  const stats = React.useMemo(() => ({
    total: posts.length,
    unread: posts.filter((p) => !p.isRead).length,
    tagged: posts.filter((p) => p.tagIds.length > 0).length,
    tags: tags.length,
  }), [posts, tags]);

  const postsByTag = React.useMemo(() => {
    const out = {};
    for (const p of posts) {
      for (const tid of p.tagIds) out[tid] = (out[tid] || 0) + 1;
    }
    return out;
  }, [posts]);

  const filtered = React.useMemo(() => {
    return posts.filter((p) => {
      if (activeTagId && !p.tagIds.includes(activeTagId)) return false;
      if (unreadOnly && p.isRead) return false;
      if (!searchMatch(p, tagsById, query)) return false;
      return true;
    });
  }, [posts, activeTagId, unreadOnly, query, tagsById]);

  const activeTag = activeTagId ? tags.find((x) => x.id === activeTagId) : null;
  const activeTagWithPalette = activeTag ? {
    ...activeTag,
    palette: spGetPalette(activeTag, t.tagColorMode),
  } : null;

  /* handlers */
  const onToggleRead = (postId) => {
    setPosts((ps) => ps.map((p) => p.id === postId ? { ...p, isRead: !p.isRead } : p));
  };
  const onAddTag = (postId, tagId) => {
    setPosts((ps) => ps.map((p) =>
      p.id === postId && !p.tagIds.includes(tagId) ? { ...p, tagIds: [...p.tagIds, tagId] } : p
    ));
  };
  const onRemoveTag = (postId, tagId) => {
    setPosts((ps) => ps.map((p) =>
      p.id === postId ? { ...p, tagIds: p.tagIds.filter((x) => x !== tagId) } : p
    ));
  };
  const onCreateTag = ({ label, paletteIdx }) => {
    const id = "t-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Math.random().toString(36).slice(2, 5);
    const idx = paletteIdx ?? (tags.length % SP_TAG_PALETTE.length);
    const newTag = { id, label, paletteIdx: idx };
    setTags((tt) => [...tt, newTag]);
    return newTag;
  };
  const onDeleteTag = (tagId) => {
    setTags((tt) => tt.filter((x) => x.id !== tagId));
    setPosts((ps) => ps.map((p) => ({ ...p, tagIds: p.tagIds.filter((x) => x !== tagId) })));
    if (activeTagId === tagId) setActiveTagId(null);
  };
  const onSelectTag = (tagId) => {
    setActiveTagId(tagId);
    setQuery("");  // tag filter replaces text query for clarity
  };
  const onExpand = (postId) => {
    setExpandedIds((s) => {
      const n = new Set(s);
      if (n.has(postId)) n.delete(postId); else n.add(postId);
      return n;
    });
  };
  const dismissOnboarding = () => {
    setShowOnboarding(false);
    try { localStorage.setItem("sp.onboarded.v1", "1"); } catch {}
  };
  const resetOnboarding = () => {
    try { localStorage.removeItem("sp.onboarded.v1"); } catch {}
    setShowOnboarding(true);
  };

  /* layout */
  const tagsPanel = (
    <TagsPanel
      tags={tags}
      activeTagId={activeTagId}
      onSelect={onSelectTag}
      onCreate={onCreateTag}
      onDelete={onDeleteTag}
      postsByTag={postsByTag}
      tagColorMode={t.tagColorMode}
    />
  );

  const leftCol = (
    <div className="col-side left-col">
      <MyItemsCard />
      {t.tagsPosition === "left" && tagsPanel}
    </div>
  );

  const rightCol = (
    <div className="col-side right-col">
      {t.tagsPosition === "right" && tagsPanel}
      <RightRailAd />
    </div>
  );

  return (
    <div className="page">
      <ChromeNav />

      <div className={"shell " + (t.tagsPosition === "right" ? "tags-right" : "")}>
        {leftCol}

        <div className="col-center">
          <div className="center-card">
            <div className="posts-header">
              <h1 className="posts-title">Saved Posts</h1>
              <div className="posts-tabs">
                <button className="posts-tab active">All</button>
                <button className="posts-tab">Articles</button>
              </div>
            </div>

            {t.showStats && showStats && (
              <StatsStrip stats={stats} onToggle={() => setShowStats(false)} />
            )}
            {t.showStats && !showStats && (
              <div style={{ padding: "8px 20px", borderBottom: "1px solid var(--border)", fontSize: 11, color: "var(--ink-3)" }}>
                Stats hidden ·{" "}
                <button
                  onClick={() => setShowStats(true)}
                  style={{ fontSize: 11, color: "var(--accent-ink)", textDecoration: "underline" }}
                >
                  Show
                </button>
              </div>
            )}

            <SearchBar
              value={query}
              onChange={(v) => { setQuery(v); }}
              activeTag={activeTagWithPalette}
              onClearTag={() => setActiveTagId(null)}
              onToggleUnread={() => setUnreadOnly((u) => !u)}
              unreadOnly={unreadOnly}
              resultCount={filtered.length}
              totalCount={posts.length}
            />

            <div className="posts-list">
              {filtered.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state-icon">
                    <SPIcon name="search" size={20} />
                  </div>
                  <div className="empty-state-title">No matching posts</div>
                  <div className="empty-state-sub">
                    Try a different search or{" "}
                    <button
                      onClick={() => { setQuery(""); setActiveTagId(null); setUnreadOnly(false); }}
                      style={{ color: "var(--accent-ink)", textDecoration: "underline" }}
                    >
                      clear filters
                    </button>
                  </div>
                </div>
              ) : (
                filtered.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    tags={tags}
                    query={query}
                    density={t.density}
                    readStyle={t.readStyle}
                    tagCreationMode={t.tagCreationMode}
                    tagColorMode={t.tagColorMode}
                    onToggleRead={onToggleRead}
                    onAddTag={onAddTag}
                    onRemoveTag={onRemoveTag}
                    onCreateTag={onCreateTag}
                    onSelectTag={onSelectTag}
                    onExpand={onExpand}
                    expanded={expandedIds.has(post.id)}
                  />
                ))
              )}
            </div>
          </div>
        </div>

        {rightCol}
      </div>

      {showOnboarding && (
        <OnboardingOverlay totalPosts={posts.length} onDone={dismissOnboarding} />
      )}

      <TweaksPanel title="SavedPlus tweaks">
        <TweakSection label="Brand" />
        <TweakColor
          label="Accent"
          value={t.accent}
          options={ACCENT_OPTIONS.map((o) => o.value)}
          onChange={(v) => setTweak("accent", v)}
        />

        <TweakSection label="Layout" />
        <TweakRadio
          label="Tags panel"
          value={t.tagsPosition}
          options={["left", "right"]}
          onChange={(v) => setTweak("tagsPosition", v)}
        />
        <TweakRadio
          label="Density"
          value={t.density}
          options={["compact", "regular"]}
          onChange={(v) => setTweak("density", v)}
        />
        <TweakToggle
          label="Show stats strip"
          value={t.showStats}
          onChange={(v) => setTweak("showStats", v)}
        />

        <TweakSection label="Posts" />
        <TweakSelect
          label="Read style"
          value={t.readStyle}
          options={[
            { value: "dim",       label: "Dim (fade)" },
            { value: "strike",    label: "Strikethrough + dim" },
            { value: "collapse",  label: "Collapse to one line" },
            { value: "badge",     label: "Read badge only" },
          ]}
          onChange={(v) => setTweak("readStyle", v)}
        />
        <TweakSelect
          label="Tag a post"
          value={t.tagCreationMode}
          options={[
            { value: "hover",  label: "Hover action bar" },
            { value: "inline", label: "Inline + Tag chip" },
            { value: "menu",   label: "From … menu" },
          ]}
          onChange={(v) => setTweak("tagCreationMode", v)}
        />
        <TweakRadio
          label="Tag colors"
          value={t.tagColorMode}
          options={[
            { value: "auto",    label: "Auto" },
            { value: "neutral", label: "Neutral" },
          ]}
          onChange={(v) => setTweak("tagColorMode", v)}
        />

        <TweakSection label="Onboarding" />
        <div style={{ display: "flex", gap: 6 }}>
          <TweakButton label="Show first-run overlay" onClick={resetOnboarding} />
        </div>
      </TweaksPanel>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
