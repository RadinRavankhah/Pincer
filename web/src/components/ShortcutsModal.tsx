import { useEffect, useRef } from 'react'
import { useUiStore } from '../stores/ui'

const ROWS: Array<{ keys: string[]; label: string; future?: boolean }> = [
  { keys: ['S'], label: 'Split at playhead' },
  { keys: ['I'], label: 'Trim selected shot start here' },
  { keys: ['O'], label: 'Trim selected shot end here' },
  { keys: ['[', ']'], label: 'Jump to previous / next cut' },
  { keys: ['←', '→'], label: 'Step one frame' },
  { keys: ['Shift', '←', '→'], label: 'Nudge selected clip 0.1 s' },
  { keys: ['Alt', 'Shift', '←', '→'], label: 'Nudge selected clip 1 s' },
  { keys: ['Delete'], label: 'Remove selected shot, audio, text or caption' },
  { keys: ['Ctrl', 'Z'], label: 'Undo' },
  { keys: ['Shift', 'Ctrl', 'Z'], label: 'Redo' },
  { keys: ['?'], label: 'This shortcuts card' },
  { keys: ['Space'], label: 'Play / pause' },
  { keys: ['\\'], label: 'Hold to compare with the original look' },
  { keys: ['F'], label: 'Fullscreen viewer' },
  { keys: ['Ctrl', 'E'], label: 'Open the export sheet' },
]

export function ShortcutsModal() {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const setOpen = useUiStore((s) => s.setShortcutsOpen)

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex="0"]'),
      ).filter((element) => !element.hasAttribute('disabled'))
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      previousFocus?.focus()
    }
  }, [setOpen])

  return (
    <div className="modal-scrim">
      <button
        type="button"
        className="modal-backdrop"
        aria-label="Close shortcuts"
        onClick={() => setOpen(false)}
      />
      <div
        className="modal shortcuts-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        ref={dialogRef}
      >
        <div className="modal-head">
          <h2>Keyboard shortcuts</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close shortcuts"
            ref={closeButtonRef}
            onClick={() => setOpen(false)}
          >
            ×
          </button>
        </div>
        <div className="keys-grid">
          {ROWS.map((row) => (
            <div className="key-row" key={row.label}>
              <span>
                {row.label}
                {row.future ? <span className="key-future">M6</span> : null}
              </span>
              <span className="ks">
                {row.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
        <p className="sec-note shortcuts-note">
          On a Mac, Ctrl is ⌘. <kbd>Esc</kbd> closes this card. Preview approximates transitions and
          ducking; the exported file is exact.
        </p>
      </div>
    </div>
  )
}
