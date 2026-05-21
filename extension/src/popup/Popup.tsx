import { useEffect, useState } from 'react'
import {
  getDisabled, setDisabled,
  getStats, getLastIndexedAt,
  onPopupStateChange,
  type SpStats,
} from '../lib/extensionState'

const SAVED_URL = 'https://www.linkedin.com/my-items/saved-posts/'

function formatRelativeAgo(ts: number, now: number): string {
  const diff = Math.max(0, now - ts)
  const s = Math.floor(diff / 1000)
  if (s < 45) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}d ago`
  const mo = Math.floor(d / 30)
  if (mo < 12) return `${mo}mo ago`
  const y = Math.floor(mo / 12)
  return `${y}y ago`
}

export function Popup() {
  const [disabled, setDisabledState] = useState<boolean | null>(null)
  const [stats, setStats] = useState<SpStats | null>(null)
  const [lastIndexedAt, setLastIndexedAtState] = useState<number | null>(null)

  useEffect(() => {
    void (async () => {
      const [d, s, t] = await Promise.all([getDisabled(), getStats(), getLastIndexedAt()])
      setDisabledState(d)
      setStats(s ?? null)
      setLastIndexedAtState(t ?? null)
    })()
    const off = onPopupStateChange((next) => {
      if (next.disabled !== undefined) setDisabledState(next.disabled)
      if (next.stats !== undefined) setStats(next.stats)
      if (next.lastIndexedAt !== undefined) setLastIndexedAtState(next.lastIndexedAt)
    })
    return off
  }, [])

  const onToggle = () => {
    if (disabled === null) return
    const next = !disabled
    setDisabledState(next)
    void setDisabled(next)
  }

  const onOpenSavedPosts = () => {
    void chrome.tabs.update({ url: SAVED_URL })
    window.close()
  }

  const onReindex = () => {
    if (disabled) return
    void chrome.tabs.update({ url: `${SAVED_URL}?sp-reindex=1` })
    window.close()
  }

  // Show shell with placeholder values while loading; avoids a layout flash.
  const isLoading = disabled === null
  const enabled = !disabled

  return (
    <>
      <div className="sp-popup-hd">
        <div>
          <div className="sp-popup-title">SavedPlus</div>
          <div className="sp-popup-sub">{enabled ? 'Active' : 'Disabled'}</div>
        </div>
        <label className="sp-toggle" title={enabled ? 'Disable on LinkedIn' : 'Enable on LinkedIn'}>
          <input
            type="checkbox"
            checked={enabled}
            disabled={isLoading}
            onChange={onToggle}
          />
          <span className="sp-toggle-track" />
          <span className="sp-toggle-thumb" />
        </label>
      </div>

      <div className="sp-stats">
        <div className="sp-stat"><span className="sp-stat-label">Saved</span><span className="sp-stat-value">{stats?.total ?? '—'}</span></div>
        <div className="sp-stat"><span className="sp-stat-label">Unread</span><span className="sp-stat-value">{stats?.unread ?? '—'}</span></div>
        <div className="sp-stat"><span className="sp-stat-label">Tagged</span><span className="sp-stat-value">{stats?.tagged ?? '—'}</span></div>
        <div className="sp-stat"><span className="sp-stat-label">Tags</span><span className="sp-stat-value">{stats?.tagCount ?? '—'}</span></div>
      </div>

      <div className="sp-last-indexed">
        {lastIndexedAt
          ? `Last indexed ${formatRelativeAgo(lastIndexedAt, Date.now())}`
          : 'Never indexed'}
      </div>

      <button className="sp-btn sp-btn-primary" onClick={onOpenSavedPosts}>
        Open Saved Posts
      </button>
      <button
        className="sp-btn"
        onClick={onReindex}
        disabled={isLoading || !enabled}
        title={!enabled ? 'Enable SavedPlus first' : 'Wipe local cache and re-scrape from LinkedIn'}
      >
        Re-index
      </button>
    </>
  )
}
