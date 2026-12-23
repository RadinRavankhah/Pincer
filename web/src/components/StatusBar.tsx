import { fmtTC, layout } from '@roughcut/shared'
import { useRef, useState } from 'react'
import { folderDisplayName, joinDisplayPath, prettyPath } from '../lib/format'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { HoodPopover } from './HoodPopover'

export function StatusBar() {
  const project = useProjectStore((s) => s.project)
  const saveState = useProjectStore((s) => s.saveState)
  const folder = useProjectStore((s) => s.folder)
  const projectsDir = useSystemStore((s) => s.projectsDir)
  const hoodButtonRef = useRef<HTMLButtonElement>(null)
  const [hoodOpen, setHoodOpen] = useState(false)
  if (!project) return null

  const total = layout(project).total
  const shotCount = project.shots.length
  const saveLabel =
    saveState === 'saving' ? 'Saving…' : saveState === 'error' ? "Couldn't save" : 'Saved'
  const pathText = joinDisplayPath(prettyPath(projectsDir), folderDisplayName(folder, project.name))

  return (
    <footer className="statusbar">
      <span className="sb-path" title={pathText}>
        <span className={`save-state ${saveState}`}>
          <span className="dot" aria-hidden="true" />
          {saveLabel}
        </span>
        <span className="sb-sep" aria-hidden="true">
          ·
        </span>
        <span className="sb-path-text">{pathText}</span>
      </span>
      <span className="sb-info">
        {shotCount > 0
          ? `${shotCount} shot${shotCount === 1 ? '' : 's'} · ${fmtTC(total)} · ${project.canvas.ratio}`
          : 'No clips yet'}
      </span>
      <button
        type="button"
        className="hood-btn"
        ref={hoodButtonRef}
        disabled={shotCount === 0}
        aria-haspopup="dialog"
        aria-expanded={hoodOpen}
        title={
          shotCount === 0
            ? 'Add a clip to see the ffmpeg command'
            : 'See the exact ffmpeg command this edit will run'
        }
        onClick={() => setHoodOpen((open) => !open)}
      >
        <span>Under the hood</span>
        <kbd>⌃</kbd>
      </button>
      {hoodOpen && hoodButtonRef.current && shotCount > 0 ? (
        <HoodPopover anchor={hoodButtonRef.current} onClose={() => setHoodOpen(false)} />
      ) : null}
    </footer>
  )
}
