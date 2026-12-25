import {
  EXPORT_PRESETS,
  type ExportCalibration,
  type ExportPresetId,
  fmtTC,
  type Project,
} from '@pincer/shared'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import { exportEstimate, formatEstimateSeconds } from '../../lib/exportMath'

interface ExportConfigProps {
  project: Project
  total: number
  calibration?: ExportCalibration
  starting: boolean
  onPick: (presetId: ExportPresetId) => void
  onStart: () => void
  onClose: () => void
  firstCardRef: RefObject<HTMLButtonElement | null>
}

export function ExportConfig({
  project,
  total,
  calibration,
  starting,
  onPick,
  onStart,
  onClose,
  firstCardRef,
}: ExportConfigProps) {
  const selected = project.export.presetId
  const estimate = exportEstimate(project, total, selected, calibration)
  const fast = estimate.fast
  const reasons = estimate.reasons

  function handleFormatKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (starting) return
    const target = event.target as HTMLElement
    if (!target.classList.contains('ex-card')) return
    const current = EXPORT_PRESETS.findIndex((preset) => preset.id === selected)
    let next = current
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      next = (current + 1) % EXPORT_PRESETS.length
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      next = (current - 1 + EXPORT_PRESETS.length) % EXPORT_PRESETS.length
    } else if (event.key === 'Home') {
      next = 0
    } else if (event.key === 'End') {
      next = EXPORT_PRESETS.length - 1
    } else return
    event.preventDefault()
    const nextPreset = EXPORT_PRESETS[next]
    if (!nextPreset) return
    onPick(nextPreset.id)
    window.requestAnimationFrame(() => {
      document.getElementById(`ex-card-${nextPreset.id}`)?.focus()
    })
  }

  return (
    <>
      <div className="ex-head">
        <div>
          <h2>Export</h2>
          <p>One file. Saved in the project’s exports folder.</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close export" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="ex-body">
        <div className="ex-label">Format</div>
        {/* biome-ignore lint/a11y/useSemanticElements: cards are styled radio buttons as prototyped */}
        <div
          className="ex-formats"
          role="radiogroup"
          aria-label="Export format"
          onKeyDown={handleFormatKeys}
        >
          {EXPORT_PRESETS.map((preset) => {
            const on = preset.id === selected
            const cardEstimate = exportEstimate(project, total, preset.id, calibration)
            return (
              // biome-ignore lint/a11y/useSemanticElements: format card is a styled radio button as prototyped
              <button
                key={preset.id}
                id={`ex-card-${preset.id}`}
                ref={on ? firstCardRef : undefined}
                type="button"
                className={`ex-card${on ? ' on' : ''}`}
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                disabled={starting}
                onClick={() => onPick(preset.id)}
              >
                <span className="radio" aria-hidden="true" />
                <span className="ex-card-main">
                  <span className="ex-card-title">{preset.title}</span>
                  <span className="ex-card-sub">{preset.sub}</span>
                </span>
                <span className="ex-card-meta">{cardEstimate.sizeMb} MB</span>
              </button>
            )
          })}
        </div>

        {fast ? (
          <div className="fast-row eligible">
            <span className="check" style={{ pointerEvents: 'none' }}>
              <input type="checkbox" checked disabled aria-label="Fast export on" readOnly />
            </span>
            <div>
              <div style={{ font: '600 12.5px var(--font)', color: 'var(--paper)' }}>
                Fast export — trims without re-encoding
              </div>
              <div className="sec-note" style={{ marginTop: 2 }}>
                Nothing but cuts? Then the picture is never re-compressed. Same quality, a fraction
                of the time. Cuts snap to the nearest keyframe and the picture keeps its source
                resolution.
              </div>
            </div>
          </div>
        ) : reasons.length > 0 ? (
          <div className="fast-row">
            <div>
              <div style={{ font: '500 12.5px var(--font)', color: 'var(--paper-dim)' }}>
                Re-encoding needed for:
              </div>
              <ul className="fast-reasons">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="fast-row">
            <div className="sec-note" style={{ margin: 0 }}>
              Trims only — choose <strong style={{ color: 'var(--paper)' }}>MP4 · 1080p</strong> to
              skip re-encoding.
            </div>
          </div>
        )}

        <div className="ex-summary">
          <div className="ex-row">
            <span>Length</span>
            <span className="v">{fmtTC(total)}</span>
          </div>
          <div className="ex-row">
            <span>Canvas</span>
            <span className="v">{fast ? 'Source size · stream copy' : estimate.resolution}</span>
          </div>
          <div className="ex-row">
            <span>Time estimate</span>
            <span className={`v${fast ? ' tape' : ''}`}>
              {formatEstimateSeconds(estimate.seconds)}
            </span>
          </div>
          <div className="ex-row">
            <span>File size</span>
            <span className="v">≈ {estimate.sizeMb} MB</span>
          </div>
        </div>
        <p className="sec-note">
          Runs on this computer with ffmpeg. Nothing is uploaded. Estimates are approximate and tune
          themselves from your last real export on this machine; the final file size and time depend
          on your footage.
        </p>
      </div>
      <div className="ex-foot">
        <button
          type="button"
          className="btn-primary"
          disabled={starting || total <= 0}
          onClick={onStart}
        >
          {starting
            ? 'Starting…'
            : `${fast ? 'Fast export' : 'Export'} · ${formatEstimateSeconds(estimate.seconds)}`}
        </button>
      </div>
    </>
  )
}
