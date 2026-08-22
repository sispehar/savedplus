import { useRef, useState } from 'react'
import { downloadExport, importFromFile } from '../lib/exportImport'

type Props = {
  /** Called after a successful import so the caller can re-read IndexedDB. */
  onImported: () => void
}

/**
 * Export/import controls. Deliberately small and always visible: the entire index lives in
 * one profile's IndexedDB, so until there's a settings panel this is the only thing standing
 * between the user and losing every tag they've ever applied.
 */
export function BackupRow({ onImported }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)

  const onExport = async () => {
    setBusy(true)
    setNote(null)
    try {
      const count = await downloadExport()
      setNote({ text: `Exported ${count} post${count === 1 ? '' : 's'}.`, error: false })
    } catch (err) {
      setNote({ text: (err as Error).message || 'Export failed.', error: true })
    } finally {
      setBusy(false)
    }
  }

  const onPickFile = async (file: File) => {
    setBusy(true)
    setNote(null)
    try {
      const r = await importFromFile(file, 'merge')
      setNote({
        text:
          `Imported ${r.postsAdded} new, merged ${r.postsUpdated}, ` +
          `${r.tagsAdded} new tag${r.tagsAdded === 1 ? '' : 's'}.` +
          // Silently dropping rows would read as a successful restore of a file that was
          // partly unreadable, which is exactly when the user needs to know.
          (r.postsSkipped > 0 ? ` ${r.postsSkipped} unreadable row${r.postsSkipped === 1 ? '' : 's'} skipped.` : ''),
        error: false,
      })
      onImported()
    } catch (err) {
      setNote({ text: (err as Error).message || 'Import failed.', error: true })
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="sp-backup">
      <span>Backup</span>
      <button type="button" onClick={onExport} disabled={busy}>Export</button>
      <span>·</span>
      <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>Import</button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void onPickFile(f)
        }}
      />
      {note && (
        <span className={'sp-backup-note' + (note.error ? ' is-error' : '')}>{note.text}</span>
      )}
    </div>
  )
}
