import { fmtTC, layout } from '@pincer/shared'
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
  const hasContent = total > 0
  const shotCount = project.shots.length
  const audioCount = project.audioClips.length
  const contentLabel =
    shotCount > 0
      ? `${shotCount} shot${shotCount === 1 ? '' : 's'}`
      : audioCount > 0
        ? `${audioCount} audio clip${audioCount === 1 ? '' : 's'}`
        : 'Text & captions'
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
        {hasContent
          ? `${contentLabel} · ${fmtTC(total)} · ${project.canvas.ratio}`
          : 'No clips yet'}
      </span>
      <button
        type="button"
        className="hood-btn"
        ref={hoodButtonRef}
        disabled={!hasContent}
        aria-haspopup="dialog"
        aria-expanded={hoodOpen}
        title={
          !hasContent
            ? 'Add a clip, audio, text or caption to see the ffmpeg command'
            : 'See the exact ffmpeg command this edit will run'
        }
        onClick={() => setHoodOpen((open) => !open)}
      >
        <span>Under the hood</span>
        <kbd>⌃</kbd>
      </button>
      {hoodOpen && hoodButtonRef.current && hasContent ? (
        <HoodPopover anchor={hoodButtonRef.current} onClose={() => setHoodOpen(false)} />
      ) : null}
    </footer>
  )
}
