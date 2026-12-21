import { useRef, useState } from 'react'
import { useProjectStore } from '../stores/project'
import { BrandMark, ChevronIcon, ExportIcon, HistoryIcon, RedoIcon, UndoIcon } from './icons'
import { ProjectMenu } from './ProjectMenu'

export function TopBar() {
  const project = useProjectStore((s) => s.project)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  if (!project) return null

  return (
    <header className="topbar">
      <div className="tb-left">
        <span className="brand">
          <BrandMark />
          <span className="brand-name">Roughcut</span>
        </span>
        <span className="tb-sep" aria-hidden="true" />
        <button
          type="button"
          className="project-btn"
          ref={buttonRef}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Project menu — rename, switch or delete"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span>{project.name}</span>
          <ChevronIcon />
        </button>
        {menuOpen && buttonRef.current ? (
          <ProjectMenu anchor={buttonRef.current} onClose={() => setMenuOpen(false)} />
        ) : null}
      </div>

      <div className="tb-right">
        <button type="button" className="tb-btn" disabled title="Undo history arrives in M5">
          <HistoryIcon />
          <span>History</span>
        </button>
        <div className="tb-undo" role="toolbar" aria-label="Undo and redo">
          <button
            type="button"
            className="icon-btn"
            disabled
            title="Undo arrives in M5"
            aria-label="Undo"
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled
            title="Redo arrives in M5"
            aria-label="Redo"
          >
            <RedoIcon />
          </button>
        </div>
        <button type="button" className="btn-primary" disabled title="Export arrives in M8">
          <ExportIcon />
          Export
        </button>
      </div>
    </header>
  )
}
