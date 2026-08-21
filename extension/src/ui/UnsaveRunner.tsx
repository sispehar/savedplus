import { useRef, useState } from 'react'
import { SPIcon } from './SPIcon'
import type { UnsaveOutcome, UnsaveProgress } from '../lib/unsave'

type Props = {
  /** How many posts are staged right now. */
  count: number
  onApply: (options: {
    onProgress: (p: UnsaveProgress) => void
    signal: AbortSignal
  }) => Promise<UnsaveOutcome>
  onClose: () => void
}

/**
 * The apply-on-LinkedIn run.
 *
 * Three states, and the first one matters most: this is the only thing in SavedPlus that
 * changes something on LinkedIn, so it explains itself and waits to be told to go. The
 * summary afterwards reports failures individually rather than rounding up to "done" —
 * a post the runner couldn't confirm is still saved, and the user needs to know which.
 */
export function UnsaveRunner({ count, onApply, onClose }: Props) {
  const [phase, setPhase] = useState<'confirm' | 'running' | 'done'>('confirm')
  const [progress, setProgress] = useState<UnsaveProgress>({ done: 0, failed: 0, total: count })
  const [outcome, setOutcome] = useState<UnsaveOutcome | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const start = () => {
    const controller = new AbortController()
    abortRef.current = controller
    setPhase('running')
    void onApply({ onProgress: setProgress, signal: controller.signal })
      .then((result) => {
        setOutcome(result)
        setPhase('done')
      })
      .catch((err) => {
        console.error('[SavedPlus] unsave run failed:', err)
        setOutcome({ unsaved: [], failed: [], aborted: true })
        setPhase('done')
      })
      .finally(() => { abortRef.current = null })
  }

  const pct = progress.total > 0
    ? Math.round(((progress.done + progress.failed) / progress.total) * 100)
    : 0

  return (
    <div className="onboard-scrim">
      <div className="onboard-card" role="dialog" aria-label="Unsave on LinkedIn">
        <div className={'onboard-icon' + (phase === 'done' && outcome?.failed.length ? ' is-error' : '')}>
          <SPIcon name="bookmark-x" size={24} stroke={1.9} />
        </div>

        {phase === 'confirm' && (
          <>
            <h2 className="onboard-title">Unsave {count} post{count === 1 ? '' : 's'} on LinkedIn?</h2>
            <p className="onboard-sub">
              This clicks LinkedIn's own unsave control for each post, one at a time, on this
              page. They stay in SavedPlus — with their tags and notes — in the archive.
              <br />
              Leave the tab in the foreground while it runs.
            </p>
            <div className="onboard-actions">
              <button className="onboard-btn" onClick={onClose} type="button">Not now</button>
              <button className="onboard-btn onboard-btn-primary" onClick={start} type="button">
                Unsave on LinkedIn
              </button>
            </div>
          </>
        )}

        {phase === 'running' && (
          <>
            <h2 className="onboard-title">Unsaving on LinkedIn…</h2>
            <p className="onboard-sub">
              Working through the list at a human pace. LinkedIn's own menus may flash on the
              page behind this — that's the clicks landing.
            </p>
            <div className="onboard-progress-wrap">
              <div className="onboard-progress-bar" style={{ width: `${pct}%` }} />
            </div>
            <div className="onboard-status">
              <span className="onboard-status-now">
                {progress.done + progress.failed} of {progress.total}
              </span>
              <span>{progress.failed > 0 ? `${progress.failed} failed` : 'unsaving'}</span>
            </div>
            <div className="onboard-actions" style={{ marginTop: 14 }}>
              <button
                className="onboard-btn"
                onClick={() => abortRef.current?.abort()}
                type="button"
              >
                Stop
              </button>
            </div>
          </>
        )}

        {phase === 'done' && outcome && (
          <>
            <h2 className="onboard-title">
              {outcome.unsaved.length} unsaved
              {outcome.failed.length > 0 && `, ${outcome.failed.length} not`}
            </h2>
            <p className="onboard-sub">
              {outcome.unsaved.length > 0 && (
                <>Unsaved on LinkedIn and moved to your archive here. </>
              )}
              {outcome.failed.length > 0 && (
                <>
                  The rest are still saved and still staged — SavedPlus only archives what it
                  can confirm. {outcome.aborted && 'The run was stopped early. '}
                  Reasons: {summarize(outcome)}.
                </>
              )}
              {outcome.failed.length === 0 && outcome.aborted && 'Stopped early; nothing else was touched.'}
            </p>
            <div className="onboard-actions">
              <button className="onboard-btn onboard-btn-primary" onClick={onClose} type="button">
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Group the failures by reason, so ten identical ones read as one line. */
function summarize(outcome: UnsaveOutcome): string {
  const byReason = new Map<string, number>()
  for (const f of outcome.failed) {
    byReason.set(f.message, (byReason.get(f.message) ?? 0) + 1)
  }
  return Array.from(byReason).map(([msg, n]) => `${n}× ${msg}`).join('; ')
}
