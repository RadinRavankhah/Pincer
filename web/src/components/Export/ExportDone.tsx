import { exportPreset, fmtTC, type Project } from '@roughcut/shared'
import { fmtBytes, folderDisplayName, joinDisplayPath, prettyPath } from '../../lib/format'
import { useSystemStore } from '../../stores/system'

export interface ExportDoneData {
  file: string
  sizeBytes: number
  duration: number
}

interface ExportDoneProps {
  project: Project
  folder: string | null
  done: ExportDoneData
  fast: boolean
  resolution: string
  onClose: () => void
  onReveal: (relativePath: string) => void
}

export function ExportDone({
  project,
  folder,
  done,
  fast,
  resolution,
  onClose,
  onReveal,
}: ExportDoneProps) {
  const projectsDir = useSystemStore((s) => s.projectsDir)
  const fileName = done.file.split('/').pop() ?? done.file
  const displayFolder = folderDisplayName(folder, project.name)
  const base = joinDisplayPath(prettyPath(projectsDir), displayFolder)
  const sep = base.includes('\\') ? '\\' : '/'
  const fullPath = `${base}${sep}${done.file.split('/').join(sep)}`
  const preset = exportPreset(project.export.presetId)
  const outputLabel = fast ? 'Source resolution' : resolution
  const meta = `${fmtTC(done.duration)} · ${fmtBytes(done.sizeBytes)} · ${outputLabel} · ${preset.title}`

  return (
    <>
      <div className="ex-head">
        <div>
          <h2>Exported</h2>
          <p>Your cut is ready.</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close export" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="ex-body done-body">
        <div className="ex-done">
          <div className="done-ring">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path
                d="M5 10.5l3.2 3.2L15 6.8"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h3 title={fileName}>{fileName}</h3>
          <div className="path">
            <span className="path-k">Saved to</span>
            <span className="path-v">{fullPath}</span>
          </div>
          <p className="sec-note" style={{ margin: '10px 0 0' }}>
            {meta}
          </p>
        </div>
      </div>
      <div className="ex-foot">
        <button
          type="button"
          className="btn-secondary"
          style={{ flex: 1 }}
          onClick={() => onReveal(`${displayFolder}/${done.file}`)}
        >
          Show in folder
        </button>
        <button type="button" className="btn-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </>
  )
}
