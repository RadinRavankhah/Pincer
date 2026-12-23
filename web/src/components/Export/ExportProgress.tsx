import type { ExportPresetId } from '@roughcut/shared'
import type { ExportProgressInfo } from '../../lib/api'
import { formatEstimateSeconds } from '../../lib/exportMath'

interface ExportProgressProps {
  presetId: ExportPresetId
  total: number
  fast: boolean
  resolution: string
  progress: ExportProgressInfo | null
  logs: string[]
  showLog: boolean
  canceling: boolean
  onToggleLog: () => void
  onCancel: () => void
}

export function ExportProgress({
  presetId,
  total,
  fast,
  resolution,
  progress,
  logs,
  showLog,
  canceling,
  onToggleLog,
  onCancel,
}: ExportProgressProps) {
  const framesTotal =
    presetId === 'mp3' ? 0 : Math.max(1, Math.ceil(total * (presetId === 'gif' ? 12 : 30)))
  const pct = Math.min(100, Math.max(0, progress?.pct ?? 0))
  const frames = progress
    ? `${progress.frame} / ${framesTotal || '—'}`
    : `0 / ${framesTotal || '—'}`
  const speed = progress && progress.speed > 0 ? `${progress.speed.toFixed(2)}×` : '—'
  const left =
    progress && progress.etaSeconds >= 0.05
      ? formatEstimateSeconds(progress.etaSeconds)
      : progress
        ? 'almost there'
        : '—'

  return (
    <>
      <div className="ex-head">
        <div>
          <h2>Exporting</h2>
          <p>
            {fast
              ? 'Trimming without re-encoding — quality untouched.'
              : 'Rendering your cut. You can keep the window open, or cancel.'}
          </p>
        </div>
      </div>
      <div className="ex-body">
        <div className="ex-progress">
          <div className="ex-big" aria-live="polite">
            <span>{pct}</span>
            <small>%</small>
          </div>
          <div
            className="progress-track"
            role="progressbar"
            aria-label="Export progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="ex-stats">
            <div className="stat">
              <div className="k">Frames</div>
              <div className="v">{frames}</div>
            </div>
            <div className="stat">
              <div className="k">Speed</div>
              <div className="v">{speed}</div>
            </div>
            <div className="stat">
              <div className="k">Time left</div>
              <div className="v">{left}</div>
            </div>
            <div className="stat">
              <div className="k">Output</div>
              <div className="v">{resolution}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn-quiet btn-sm"
            style={{ paddingLeft: 0, marginTop: 4 }}
            aria-expanded={showLog}
            onClick={onToggleLog}
          >
            {showLog ? 'Hide log' : 'Show log'}
          </button>
          <pre className="log" hidden={!showLog}>
            {logs.length > 0 ? logs.join('\n') : 'Waiting for ffmpeg output…'}
          </pre>
        </div>
      </div>
      <div className="ex-foot">
        <button
          type="button"
          className="btn-secondary btn-block"
          disabled={canceling}
          onClick={onCancel}
        >
          {canceling ? 'Canceling…' : 'Cancel export'}
        </button>
      </div>
    </>
  )
}
