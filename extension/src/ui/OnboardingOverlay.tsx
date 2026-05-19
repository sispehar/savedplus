import { useEffect, useState } from 'react'
import type { IndexingEvent } from '../types/indexing'

type Props = {
  /** Live indexing events bus from the scraper. When null, runs in a fake "done" animation. */
  bus?: EventTarget | null
  onDone: () => void
}

const STAGE_LABELS: Record<string, string> = {
  scan: 'Scanning saved posts…',
  extract: 'Extracting authors and text…',
  index: 'Building search index…',
  done: 'Ready.',
}

export function OnboardingOverlay({ bus, onDone }: Props) {
  const [done, setDone] = useState(0)
  const [stage, setStage] = useState<'scan' | 'extract' | 'index' | 'done'>('scan')
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    if (!bus) {
      // No live source — show a brief greeting then dismiss.
      const t = setTimeout(() => { setFinished(true); setTimeout(onDone, 450) }, 1600)
      return () => clearTimeout(t)
    }
    const onEvent = (ev: Event) => {
      const e = (ev as CustomEvent<IndexingEvent>).detail
      if (e.kind === 'progress') {
        setDone(e.done)
        setStage(e.stage)
      } else if (e.kind === 'done') {
        setStage('done')
        setFinished(true)
        setTimeout(onDone, 600)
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
