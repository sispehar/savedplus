import { useState } from 'react'
import { SPIcon } from './SPIcon'
import type { Scope } from './filters'

export type CleanupCounts = {
  dead: number
  duplicates: number
  duplicateGroups: number
  archived: number
  pendingUnsave: number
  total: number
}

type Props = {
  counts: CleanupCounts
  onReview: (scope: Scope) => void
  onReviewPending: () => void
  onMergeDuplicates: () => Promise<number>
  onDeleteDead: () => Promise<void>
  onDeleteArchived: () => Promise<void>
  onRecheck: () => Promise<{ dead: number; duplicates: number }>
  onApplyUnsaves: () => void
  onClose: () => void
}

function Row({
  icon, label, hint, children,
}: {
  icon: React.ReactNode
  label: string
  hint: string
  children: React.ReactNode
}) {
  return (
    <div className="set-row">
      <div className="set-row-label">
        <span className="clean-row-title">{icon}{label}</span>
        <span className="set-row-hint">{hint}</span>
      </div>
      <div className="set-row-control clean-row-actions">{children}</div>
    </div>
  )
}

/**
 * Cleanup.
 *
 * The flags come from the hygiene pass at the end of a full sweep (lib/hygiene.ts); this is
 * where they turn into decisions. Nothing here runs without a confirm naming the number of
 * rows involved, because deleting from the index — unlike everything a sync does — cannot be
 * undone: the post's tags and notes go with it.
 */
export function CleanupPanel({
  counts, onReview, onReviewPending, onMergeDuplicates, onDeleteDead, onDeleteArchived,
  onRecheck, onApplyUnsaves, onClose,
}: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const run = async (name: string, fn: () => Promise<string>) => {
    setBusy(name)
    try {
      setNote(await fn())
    } catch (err) {
      setNote((err as Error)?.message ?? 'That did not work.')
    } finally {
      setBusy(null)
    }
  }

  const nothingToDo =
    counts.dead === 0 && counts.duplicates === 0 && counts.archived === 0 && counts.pendingUnsave === 0

  return (
    <>
      <div className="popover-scrim" onClick={onClose} />
      <div className="set-panel" role="dialog" aria-label="Cleanup">
        <div className="set-hd">
          <span className="set-hd-title">Cleanup</span>
          <button className="set-close" onClick={onClose} aria-label="Close cleanup">
            <SPIcon name="x" size={13} stroke={2.2} />
          </button>
        </div>

        <div className="set-body">
          <Row
            icon={<SPIcon name="alert" size={13} stroke={1.9} />}
            label="Unavailable"
            hint="Posts LinkedIn no longer shows — deleted, or from an account that's gone."
          >
            {counts.dead > 0 ? (
              <>
                <button className="clean-btn" onClick={() => onReview('dead')} type="button">
                  Review {counts.dead}
                </button>
                <button
                  className="clean-btn is-warn"
                  disabled={busy !== null}
                  type="button"
                  onClick={() => {
                    if (!confirm(
                      `Delete ${counts.dead} unavailable post${counts.dead === 1 ? '' : 's'} from your index?\n\n` +
                      'Their tags and notes go with them. This cannot be undone.',
                    )) return
                    void run('dead', async () => {
                      await onDeleteDead()
                      return `Deleted ${counts.dead} unavailable post${counts.dead === 1 ? '' : 's'}.`
                    })
                  }}
                >
                  Delete
                </button>
              </>
            ) : (
              <span className="clean-none">none</span>
            )}
          </Row>

          <Row
            icon={<SPIcon name="copy" size={13} stroke={1.9} />}
            label="Duplicates"
            hint="The same post saved twice. Merging keeps one row with the tags and notes of both."
          >
            {counts.duplicates > 0 ? (
              <>
                <button className="clean-btn" onClick={() => onReview('duplicates')} type="button">
                  Review {counts.duplicates}
                </button>
                <button
                  className="clean-btn"
                  disabled={busy !== null}
                  type="button"
                  onClick={() => {
                    if (!confirm(
                      `Merge ${counts.duplicateGroups} duplicate group${counts.duplicateGroups === 1 ? '' : 's'}?\n\n` +
                      `${counts.duplicates} extra row${counts.duplicates === 1 ? '' : 's'} will be removed. Tags, ` +
                      'notes and read marks are combined into the row that stays.',
                    )) return
                    void run('dupes', async () => {
                      const removed = await onMergeDuplicates()
                      return `Merged ${counts.duplicateGroups} group${counts.duplicateGroups === 1 ? '' : 's'}, removed ${removed} row${removed === 1 ? '' : 's'}.`
                    })
                  }}
                >
                  Merge
                </button>
              </>
            ) : (
              <span className="clean-none">none</span>
            )}
          </Row>

          <Row
            icon={<SPIcon name="bookmark" size={13} stroke={1.9} />}
            label="Archive"
            hint="Unsaved on LinkedIn, kept here so their tags and notes survive."
          >
            {counts.archived > 0 ? (
              <>
                <button className="clean-btn" onClick={() => onReview('archived')} type="button">
                  Review {counts.archived}
                </button>
                <button
                  className="clean-btn is-warn"
                  disabled={busy !== null}
                  type="button"
                  onClick={() => {
                    if (!confirm(
                      `Delete ${counts.archived} archived post${counts.archived === 1 ? '' : 's'} from your index?\n\n` +
                      'Their tags and notes go with them. This cannot be undone.',
                    )) return
                    void run('archived', async () => {
                      await onDeleteArchived()
                      return `Deleted ${counts.archived} archived post${counts.archived === 1 ? '' : 's'}.`
                    })
                  }}
                >
                  Delete
                </button>
              </>
            ) : (
              <span className="clean-none">none</span>
            )}
          </Row>

          <Row
            icon={<SPIcon name="bookmark-x" size={13} stroke={1.9} />}
            label="Staged to unsave"
            hint="Marked here, still saved on LinkedIn. Applying drives LinkedIn's own unsave control."
          >
            {counts.pendingUnsave > 0 ? (
              <>
                <button className="clean-btn" onClick={onReviewPending} type="button">
                  Review {counts.pendingUnsave}
                </button>
                <button className="clean-btn is-warn" onClick={onApplyUnsaves} type="button">
                  Apply
                </button>
              </>
            ) : (
              <span className="clean-none">none</span>
            )}
          </Row>

          <div className="set-divider" />

          <div className="set-note">
            {note ?? (nothingToDo
              ? `Nothing to clean up — all ${counts.total} posts look healthy.`
              : 'Flags are recalculated at the end of every full re-index.')}
          </div>

          <button
            className="clean-btn"
            disabled={busy !== null}
            type="button"
            onClick={() => void run('recheck', async () => {
              const found = await onRecheck()
              return `Re-checked ${counts.total} posts: ${found.dead} unavailable, ${found.duplicates} duplicates.`
            })}
          >
            {busy === 'recheck' ? 'Checking…' : 'Re-check now'}
          </button>
        </div>
      </div>
    </>
  )
}
