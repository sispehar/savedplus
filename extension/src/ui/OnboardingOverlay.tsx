import { useEffect, useState } from 'react'
import type { IndexingEvent } from '../types/indexing'

type Props = {
  /** Live indexing events bus from the scraper. When null, runs in a fake "done" animation. */
  bus?: EventTarget | null
  onDone: () => void
  /** Re-run the index. Without this the overlay can only be dismissed. */
  onRetry?: () => void
  /** Leave the overlay without a completed index — the shell shows a re-index CTA. */
  onDismiss?: () => void
}

const STAGE_LABELS: Record<string, string> = {
  scan: 'Scanning saved posts…',
  extract: 'Extracting authors and text…',
  index: 'Building search index…',
  done: 'Ready.',
}

export function OnboardingOverlay({ bus, onDone, onRetry, onDismiss }: Props) {
  const [done, setDone] = useState(0)
  const [stage, setStage] = useState<'scan' | 'extract' | 'index' | 'done'>('scan')
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!bus) {
      // No live source — show a brief greeting then dismiss.
      const t = setTimeout(() => { setFinished(true); setTimeout(onDone, 450) }, 1600)
      return () => clearTimeout(t)
    }
    const onEvent = (ev: Event) => {
      const e = (ev as CustomEvent<IndexingEvent>).detail
      if (e.kind === 'start') {
        // A retry re-enters here; clear the previous failure so the progress UI comes back.
        setError(null)
        setFinished(false)
        setDone(0)
        setStage('scan')
      } else if (e.kind === 'progress') {
        setDone(e.done)
        setStage(e.stage)
      } else if (e.kind === 'done') {
        setStage('done')
        setFinished(true)
        setTimeout(onDone, 600)
      } else if (e.kind === 'error') {
        // Previously unhandled: the overlay sat at "Scanning…" forever with no way out,
        // blocking the page, because onDone is only reached from the 'done' branch.
        setError(e.message)
      }
    }
    bus.addEventListener('indexing', onEvent as EventListener)
    return () => bus.removeEventListener('indexing', onEvent as EventListener)
  }, [bus, onDone])

  // Progress bar: with no total we approximate with a log curve so it doesn't sit at 100%.
  // With a known total we'd interpolate; for v1 we just track count and stage.
  const stageOrder = ['scan', 'extract', 'index', 'done']
  const stageProgress = Math.max(0, stageOrder.indexOf(stage)) / (stageOrder.length - 1)
  const widthPct = finished ? 100 : Math.min(95, 10 + stageProgress * 70 + Math.min(done, 200) / 4)

  if (error) {
    return (
      <div className="onboard-scrim" role="dialog" aria-modal="true">
        <div className="onboard-card">
          <div className="onboard-icon is-error">!</div>
          <h2 className="onboard-title">Indexing didn’t finish</h2>
          <p className="onboard-sub">
            {error}
            {done > 0 && ` ${done} post${done === 1 ? '' : 's'} were saved before it stopped.`}
          </p>
          <div className="onboard-actions">
            {onRetry && (
              <button className="onboard-btn onboard-btn-primary" onClick={onRetry}>
                Try again
              </button>
            )}
            {onDismiss && (
              <button className="onboard-btn" onClick={onDismiss}>
                Continue without indexing
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="onboard-scrim" role="dialog" aria-modal="true">
      <div className="onboard-card">
        <div className="onboard-icon">SP</div>
        <h2 className="onboard-title">
          {finished ? "You're all set." : 'Indexing your saved posts'}
        </h2>
        <p className="onboard-sub">
          {finished
            ? 'Search, tag, and mark-read are ready. Nothing leaves your browser.'
            : "SavedPlus is reading every post you've saved so you can search them. This only happens once."}
        </p>
        <div className="onboard-progress-wrap">
          <div className="onboard-progress-bar" style={{ width: `${widthPct}%` }} />
        </div>
        <div className="onboard-status">
          <span className="onboard-status-now">{STAGE_LABELS[stage]}</span>
          <span>{done}{finished ? '' : '…'}</span>
        </div>
      </div>
    </div>
  )
}
