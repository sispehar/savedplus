type Stats = { total: number; unread: number; tagged: number; tags: number }

type Props = { stats: Stats; onToggle?: () => void }

export function StatsStrip({ stats, onToggle }: Props) {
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
  )
}
