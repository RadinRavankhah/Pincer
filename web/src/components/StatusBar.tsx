import { fmtTC, layout } from '@roughcut/shared'
import { folderDisplayName, joinDisplayPath, prettyPath } from '../lib/format'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'

export function StatusBar() {
  const project = useProjectStore((s) => s.project)
  const saveState = useProjectStore((s) => s.saveState)
  const folder = useProjectStore((s) => s.folder)
  const projectsDir = useSystemStore((s) => s.projectsDir)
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
      <button type="button" className="hood-btn" disabled title="The ffmpeg peek arrives in M8">
        <span>Under the hood</span>
        <kbd>⌃</kbd>
      </button>
    </footer>
  )
}
