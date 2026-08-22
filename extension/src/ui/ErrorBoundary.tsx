/**
 * The last line of defence.
 *
 * This one matters more here than in an ordinary app, because of what the shell does to the
 * page it lives in: `mount.ts` *hides* LinkedIn's own saved-posts column and takes its slot.
 * So an unhandled render error doesn't degrade to "LinkedIn's list, without the extension" —
 * React tears our tree down and the user is left looking at an empty slab where their saved
 * posts used to be, with no clue that an extension caused it.
 *
 * Worse, the likely triggers are persistent rather than transient. Every post is read back
 * out of IndexedDB, and `applyImport` writes whatever a backup file contains without
 * coercing it, so one row with a `tagIds` that isn't an array crashes the shell on this load
 * *and every future one*. Without this boundary the only way out is clearing site data for
 * linkedin.com — which deletes the entire index.
 *
 * Hence the three exits below, in order of how much they cost the user: reload, take a
 * backup (so a support conversation can start from real data), and give the page back to
 * LinkedIn for this visit.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { downloadExport } from '../lib/exportImport'

type Props = {
  children: ReactNode
  /** Hand the column back to LinkedIn — the extension's own escape hatch. */
  onStandDown: () => void
}

type State = { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The component stack is the only thing that says *which* card or panel it was, and
    // React doesn't put it in the error itself.
    console.error('[SavedPlus] UI crashed:', error, info.componentStack)
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="sp-crash" role="alert">
        <h2 className="sp-crash-title">SavedPlus hit an error</h2>
        <p className="sp-crash-sub">
          Your index is untouched — this is the interface, not your data. Nothing has been
          deleted.
        </p>
        <pre className="sp-crash-detail">{error.message || String(error)}</pre>
        <div className="sp-crash-actions">
          <button
            className="onboard-btn onboard-btn-primary"
            type="button"
            onClick={() => location.reload()}
          >
            Reload the page
          </button>
          <button
            className="onboard-btn"
            type="button"
            onClick={() => {
              void downloadExport().catch((err) =>
                console.error('[SavedPlus] crash-path export failed:', err))
            }}
          >
            Export a backup
          </button>
          {/*
            Restores LinkedIn's own column for this visit. The point is that a crash that
            repeats on every load — a bad row in IndexedDB, say — still leaves the user a
            working saved-posts page instead of an empty one.
          */}
          <button className="onboard-btn" type="button" onClick={this.props.onStandDown}>
            Show LinkedIn’s own list
          </button>
        </div>
      </div>
    )
  }
}
