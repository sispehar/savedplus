import { SPIcon } from './SPIcon'
import { BackupRow } from './BackupRow'
import { SP_ACCENTS } from './palette'
import { SORT_LABELS, type Prefs, type SortKey } from '../lib/prefs'
import type { SyncResult } from '../lib/sync/types'

type Props = {
  prefs: Prefs
  set: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void
  reset: () => void
  onClose: () => void
  onImported: () => void
  onOpenCleanup: () => void
  onOpenShortcuts: () => void
  lastSync: SyncResult | null
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-row-label">
        {label}
        {hint && <span className="set-row-hint">{hint}</span>}
      </div>
      <div className="set-row-control">{children}</div>
    </div>
  )
}

function Segmented<T extends string>({
  value, options, onChange,
}: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="set-seg">
      {options.map((o) => (
        <button
          key={o.value}
          className={'set-seg-btn' + (o.value === value ? ' is-active' : '')}
          onClick={() => onChange(o.value)}
          type="button"
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function describeSync(r: SyncResult): string {
  const bits = [`${r.added} new`, `${r.updated} refreshed`]
  if (r.archived > 0) bits.push(`${r.archived} archived`)
  if (r.duplicates) bits.push(`${r.duplicates} duplicates`)
  if (r.dead) bits.push(`${r.dead} unavailable`)
  // Mode, not the completion flag, decides the label: an incremental sync stopping the
  // instant it sees nothing new is working as intended, not a failure worth flagging. A
  // full sweep that stops without seeing the whole list is the one case worth calling out.
  const how = r.aborted
    ? 'cancelled'
    : r.mode === 'full'
      ? (r.complete ? 'full sweep' : 'incomplete sweep')
      : 'quick sync'
  return `${how} via ${r.sourceId === 'api' ? 'LinkedIn API' : 'page scrape'} — ${bits.join(', ')} in ${(r.durationMs / 1000).toFixed(1)}s`
}

/**
 * Settings.
 *
 * Every knob here existed in the design prototype's tweaks panel and then shipped as a
 * frozen constant. This is where they become the user's again.
 */
export function SettingsPanel({
  prefs, set, reset, onClose, onImported, onOpenCleanup, onOpenShortcuts, lastSync,
}: Props) {
  return (
    <>
      <div className="popover-scrim" onClick={onClose} />
      <div className="set-panel" role="dialog" aria-label="SavedPlus settings">
        <div className="set-hd">
          <span className="set-hd-title">Settings</span>
          <button className="set-close" onClick={onClose} aria-label="Close settings">
            <SPIcon name="x" size={13} stroke={2.2} />
          </button>
        </div>

        <div className="set-body">
          <Row label="Theme">
            <Segmented
              value={prefs.theme}
              onChange={(v) => set('theme', v)}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </Row>

          <Row label="Accent">
            <div className="set-swatches">
              {Object.entries(SP_ACCENTS).map(([key, ramp]) => (
                <button
                  key={key}
                  className={'set-swatch' + (prefs.accent === key ? ' is-active' : '')}
                  style={{ background: ramp.accent }}
                  onClick={() => set('accent', key)}
                  aria-label={ramp.name}
                  title={ramp.name}
                  type="button"
                />
              ))}
            </div>
          </Row>

          <Row label="Density">
            <Segmented
              value={prefs.density}
              onChange={(v) => set('density', v)}
              options={[
                { value: 'regular', label: 'Regular' },
                { value: 'compact', label: 'Compact' },
              ]}
            />
          </Row>

          <Row label="Read posts" hint="How posts you've marked read are shown">
            <select
              className="set-select"
              value={prefs.readStyle}
              onChange={(e) => set('readStyle', e.target.value as Prefs['readStyle'])}
            >
              <option value="dim">Dim</option>
              <option value="strike">Strikethrough + dim</option>
              <option value="collapse">Collapse to one line</option>
              <option value="badge">Badge only</option>
            </select>
          </Row>

          <Row label="Tag colours">
            <Segmented
              value={prefs.tagColorMode}
              onChange={(v) => set('tagColorMode', v)}
              options={[
                { value: 'auto', label: 'Colourful' },
                { value: 'neutral', label: 'Neutral' },
              ]}
            />
          </Row>

          <Row label="Tags panel">
            <Segmented
              value={prefs.tagsPosition}
              onChange={(v) => set('tagsPosition', v)}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
              ]}
            />
          </Row>

          <Row label="Sort">
            <select
              className="set-select"
              value={prefs.sort}
              onChange={(e) => set('sort', e.target.value as SortKey)}
            >
              {Object.entries(SORT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </Row>

          <Row label="Group by date" hint="Section headers using each post's real publication date">
            <Segmented
              value={prefs.groupByDate ? 'on' : 'off'}
              onChange={(v) => set('groupByDate', v === 'on')}
              options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]}
            />
          </Row>

          <Row label="Stats strip">
            <Segmented
              value={prefs.showStats ? 'on' : 'off'}
              onChange={(v) => set('showStats', v === 'on')}
              options={[{ value: 'off', label: 'Hide' }, { value: 'on', label: 'Show' }]}
            />
          </Row>

          <Row label="Authors panel" hint="Facet of who fills your library, in the side column">
            <Segmented
              value={prefs.showAuthors ? 'on' : 'off'}
              onChange={(v) => set('showAuthors', v === 'on')}
              options={[{ value: 'off', label: 'Hide' }, { value: 'on', label: 'Show' }]}
            />
          </Row>

          <Row
            label="Fast indexing"
            hint={prefs.useApi
              ? "Reads the list by repeating LinkedIn's own request. Seconds instead of minutes, and it returns complete post text."
              : "Reads the list by clicking LinkedIn's own “Show more results” button. Slower, and long posts stay clipped to three lines."}
          >
            <Segmented
              value={prefs.useApi ? 'on' : 'off'}
              onChange={(v) => set('useApi', v === 'on')}
              options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]}
            />
          </Row>

          <Row label="Cleanup" hint="Duplicates, posts LinkedIn no longer shows, the archive">
            <button className="clean-btn" onClick={onOpenCleanup} type="button">Open</button>
          </Row>

          <Row label="Keyboard" hint="j / k to move, e to mark read, ? for the full list">
            <button className="clean-btn" onClick={onOpenShortcuts} type="button">Shortcuts</button>
          </Row>

          <div className="set-divider" />

          <div className="set-note">
            {lastSync ? describeSync(lastSync) : 'No sync yet this session.'}
          </div>

          <BackupRow onImported={onImported} />

          <button className="set-reset" onClick={reset} type="button">
            Reset all settings
          </button>
        </div>
      </div>
    </>
  )
}
