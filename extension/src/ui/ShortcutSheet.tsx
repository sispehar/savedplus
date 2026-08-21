import { SPIcon } from './SPIcon'
import { SHORTCUTS } from './useKeyboardNav'

/**
 * The `?` sheet. Reads its rows from the same table the handler switches on, so a shortcut
 * can't exist without being documented — or be documented without existing.
 */
export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="onboard-scrim" onClick={onClose}>
      <div className="keys-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
        <div className="keys-hd">
          <span className="keys-hd-title">
            <SPIcon name="command" size={13} stroke={1.9} />
            Keyboard
          </span>
          <button className="set-close" onClick={onClose} aria-label="Close">
            <SPIcon name="x" size={13} stroke={2.2} />
          </button>
        </div>
        <div className="keys-list">
          {SHORTCUTS.map((row) => (
            <div className="keys-row" key={row.keys}>
              <span className="kbd">{row.keys}</span>
              <span className="keys-row-label">{row.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
