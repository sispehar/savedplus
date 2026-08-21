import { useEffect, useState } from 'react'
import {
  getDisabled, setDisabled,
  getStats, getLastIndexedAt,
  onPopupStateChange,
  type SpStats,
} from '../lib/extensionState'
import { SPIcon } from '../ui/SPIcon'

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

/** Tagged and Tags sit next to each other and read alike, so each figure says what it counts. */
const FIGURES: Array<{ key: keyof SpStats; label: string; hint: string }> = [
  { key: 'total', label: 'Saved', hint: 'Saved posts indexed' },
  { key: 'unread', label: 'Unread', hint: 'Not yet marked read' },
  { key: 'tagged', label: 'Tagged', hint: 'Posts carrying at least one tag' },
  { key: 'tagCount', label: 'Tags', hint: 'Tags you have created' },
]

export function Popup() {
  const [disabled, setDisabledState] = useState<boolean | null>(null)
  // undefined while storage is still answering, null once it confirms nothing is indexed.
  // Worth the extra state: the two look different, and treating "loading" as "empty" means
  // every popup open flashes the first-run copy before the figures land.
  const [stats, setStats] = useState<SpStats | null | undefined>(undefined)
  const [lastIndexedAt, setLastIndexedAtState] = useState<number | null>(null)
  // Frozen at open time — calling Date.now() during render is impure, and the popup's
  // lifetime is far shorter than the resolution of the "3h ago" text anyway.
  const [now] = useState(() => Date.now())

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

  const indexed = stats !== null
  const total = stats?.total ?? 0
  const read = stats ? Math.max(0, stats.total - stats.unread) : 0
  const readPct = total > 0 ? Math.round((read / total) * 100) : 0

  return (
    <div className="pop" data-paused={!enabled}>
      <div className="pop-hd">
        <span className="pop-dot" />
        <div className="pop-id">
          <div className="pop-name">SavedPlus</div>
          <div className="pop-state">{enabled ? 'Active on LinkedIn' : 'Paused on LinkedIn'}</div>
        </div>
        <label
          className="pop-switch"
          title={enabled ? 'Turn SavedPlus off on LinkedIn' : 'Turn SavedPlus on for LinkedIn'}
        >
          <input
            type="checkbox"
            checked={enabled}
            disabled={isLoading}
            onChange={onToggle}
            aria-label={enabled ? 'Turn SavedPlus off on LinkedIn' : 'Turn SavedPlus on for LinkedIn'}
          />
          <span className="pop-track" />
          <span className="pop-thumb" />
        </label>
      </div>

      {/* Before the first index there are no readings to show, so the band carries the
          invitation to press the button below it instead of four empty dashes. */}
      {indexed ? (
        <div className="pop-ledger">
          {FIGURES.map((f) => (
            <div className="pop-fig" key={f.key} title={f.hint}>
              <span className="pop-fig-v" data-empty={stats?.[f.key] === undefined}>
                {stats?.[f.key] ?? '—'}
              </span>
              <span className="pop-fig-k">{f.label}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="pop-ledger pop-invite">
          Open your saved posts once and SavedPlus will index them.
        </p>
      )}

      <div
        className="pop-read"
        role="progressbar"
        aria-label="Saved posts read"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={readPct}
        title={total > 0 ? `${read} of ${total} read (${readPct}%)` : 'Nothing indexed yet'}
      >
        {/* A sub-1% fill rounds down to nothing, so keep a visible tick once anything is read. */}
        <span
          className="pop-read-fill"
          style={{ width: `${readPct}%`, minWidth: read > 0 ? 4 : 0 }}
        />
      </div>

      <div className="pop-act">
        <button className="pop-open" onClick={onOpenSavedPosts}>
          Open saved posts
          <SPIcon name="arrow-right" size={15} stroke={2} />
        </button>
        <div className="pop-foot">
          {/* Nothing to re-do before the first index — the button above already does it. */}
          {indexed && (
            <button
              className="pop-reindex"
              onClick={onReindex}
              disabled={isLoading || !enabled}
              title={enabled
                ? 'Re-scan every saved post from LinkedIn. Tags, read marks and notes are kept.'
                : 'Turn SavedPlus on to re-index'}
            >
              <SPIcon name="refresh" size={14} />
              Re-index
            </button>
          )}
          <span className="pop-stamp">
            {lastIndexedAt ? `Indexed ${formatRelativeAgo(lastIndexedAt, now)}` : 'Not indexed yet'}
          </span>
        </div>
      </div>
    </div>
  )
}
