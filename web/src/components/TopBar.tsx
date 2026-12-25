import { hasTimelineContent, layout } from '@pincer/shared'
import { useRef, useState } from 'react'
import { exportEstimate, formatEstimateSeconds } from '../lib/exportMath'
import { getActivePlayer } from '../lib/player'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { HistoryPopover } from './HistoryPopover'
import { BrandMark, ChevronIcon, ExportIcon, HistoryIcon, RedoIcon, UndoIcon } from './icons'
import { ProjectMenu } from './ProjectMenu'

export function TopBar() {
  const project = useProjectStore((s) => s.project)
  const past = useProjectStore((s) => s.past)
  const future = useProjectStore((s) => s.future)
  const currentLabel = useProjectStore((s) => s.currentLabel)
  const undo = useProjectStore((s) => s.undo)
  const redo = useProjectStore((s) => s.redo)
  const exportOpen = useEditorStore((s) => s.exportOpen)
  const setExportOpen = useEditorStore((s) => s.setExportOpen)
  const calibration = useSystemStore((s) => s.config.exportCalibration)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const historyButtonRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  if (!project) return null

  const redoLabel = future[future.length - 1]?.label
  const total = layout(project).total
  const hasContent = hasTimelineContent(project)
  const estimate = hasContent
    ? exportEstimate(project, total, project.export.presetId, calibration)
    : null

  function toggleExport() {
    if (!hasContent) return
    if (exportOpen) {
      setExportOpen(false)
      return
    }
    const player = getActivePlayer()
    if (player?.isPlaying) player.pause()
    setExportOpen(true)
  }

  return (
    <header className="topbar">
      <div className="tb-left">
        <span className="brand">
          <BrandMark />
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
        <button
          type="button"
          className="tb-btn"
          ref={historyButtonRef}
          aria-haspopup="dialog"
          aria-expanded={historyOpen}
          title="Jump to any labelled edit state"
          onClick={() => setHistoryOpen((open) => !open)}
        >
          <HistoryIcon />
          <span>History</span>
        </button>
        {historyOpen && historyButtonRef.current ? (
          <HistoryPopover anchor={historyButtonRef.current} onClose={() => setHistoryOpen(false)} />
        ) : null}
        <div className="tb-undo" role="toolbar" aria-label="Undo and redo">
          <button
            type="button"
            className="icon-btn"
            disabled={past.length === 0}
            title={past.length > 0 ? `Undo “${currentLabel}” (Ctrl/⌘Z)` : 'Nothing to undo'}
            aria-label="Undo"
            onClick={undo}
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={future.length === 0}
            title={redoLabel ? `Redo “${redoLabel}” (Shift-Ctrl/⌘Z)` : 'Nothing to redo'}
            aria-label="Redo"
            onClick={redo}
          >
            <RedoIcon />
          </button>
        </div>
        <span
          className="cost"
          title={
            estimate
              ? 'Estimated export time for the current format on this machine'
              : 'Add a clip, audio, text or caption to export'
          }
        >
          {estimate ? formatEstimateSeconds(estimate.seconds) : ''}
        </span>
        <button
          type="button"
          id="export-trigger"
          className={`btn-primary${exportOpen ? ' sheet-open' : ''}`}
          disabled={!hasContent}
          aria-haspopup="dialog"
          aria-expanded={exportOpen}
          aria-controls="export-sheet"
          title={
            hasContent
              ? 'Export your cut as a local file'
              : 'Add a clip, audio, text or caption before exporting'
          }
          onClick={toggleExport}
        >
          <ExportIcon />
          Export
        </button>
      </div>
    </header>
  )
}
