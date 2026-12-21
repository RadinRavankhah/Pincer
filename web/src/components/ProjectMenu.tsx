import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { closeProjectToPicker, deleteProjectById, revealFolder } from '../lib/projectActions'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { pushToast, useUiStore } from '../stores/ui'

interface ProjectMenuProps {
  anchor: HTMLElement
  onClose: () => void
}

export function ProjectMenu({ anchor, onClose }: ProjectMenuProps) {
  const project = useProjectStore((s) => s.project)
  const folder = useProjectStore((s) => s.folder)
  const rename = useProjectStore((s) => s.rename)
  const canReveal = useSystemStore((s) => s.canReveal)
  const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen)
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [draft, setDraft] = useState(project?.name ?? '')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect()
    const menuWidth = 268
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - menuWidth - 8))
    setPosition({ left, top: rect.bottom + 6 })
  }, [anchor])

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && (menuRef.current?.contains(target) || anchor.contains(target))) return
      onClose()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [anchor, onClose])

  if (!project) return null
  const currentProject = project

  function saveName() {
    const trimmed = draft.trim()
    if (!trimmed) {
      pushToast('A project needs a name.')
      return
    }
    if (trimmed !== currentProject.name) rename(trimmed)
    onClose()
  }

  async function handleShowFolder() {
    if (!folder) {
      pushToast('This project folder has not been located yet.')
      return
    }
    await revealFolder(folder)
    onClose()
  }

  async function handleDelete() {
    setBusy(true)
    const ok = await deleteProjectById(currentProject.id)
    setBusy(false)
    if (ok) onClose()
  }

  async function handleAllProjects() {
    setBusy(true)
    const ok = await closeProjectToPicker()
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <div
      className="popover project-menu"
      ref={menuRef}
      role="menu"
      aria-label="Project menu"
      style={position ? { left: position.left, top: position.top } : { left: -9999, top: -9999 }}
    >
      <div className="menu-label">Project</div>
      <div className="menu-rename">
        <input
          className="text-input"
          value={draft}
          maxLength={80}
          aria-label="Project name"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') saveName()
          }}
        />
        <button type="button" className="menu-item" onClick={saveName} disabled={busy}>
          <span>Save name</span>
          <span className="hint">Enter</span>
        </button>
      </div>
      <div className="menu-sep" />
      <button
        type="button"
        className="menu-item"
        onClick={() => void handleAllProjects()}
        disabled={busy}
      >
        <span>All projects</span>
      </button>
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          onClose()
          setShortcutsOpen(true)
        }}
      >
        <span>Keyboard shortcuts</span>
        <span className="hint">?</span>
      </button>
      {canReveal ? (
        <button
          type="button"
          className="menu-item"
          onClick={() => void handleShowFolder()}
          disabled={busy}
        >
          <span>Show in folder</span>
        </button>
      ) : null}
      <div className="menu-sep" />
      {confirming ? (
        <div className="menu-confirm">
          <div className="menu-note">
            Delete “{currentProject.name}” and its whole folder? This cannot be undone.
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={() => void handleDelete()}
              disabled={busy}
            >
              {busy ? 'Deleting…' : 'Delete'}
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setConfirming(false)}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="menu-item danger"
          onClick={() => setConfirming(true)}
          disabled={busy}
        >
          <span>Delete project…</span>
        </button>
      )}
    </div>
  )
}
