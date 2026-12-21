import { clamp, fmtTC, frameSize, layout, RATIOS, shotAtTime } from '@roughcut/shared'
import { type CSSProperties, type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { mediaUrl } from '../lib/api'
import { importFiles } from '../lib/projectActions'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { ChevronIcon } from './icons'
import { Transport } from './Transport'

const ACCEPT =
  'video/*,audio/*,image/*,.mp4,.mov,.m4v,.mkv,.webm,.mp3,.m4a,.wav,.aac,.ogg,.flac,.png,.jpg,.jpeg,.webp'

function useStageSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

export function Viewer() {
  const project = useProjectStore((s) => s.project)
  const playheadSec = useEditorStore((s) => s.playheadSec)
  const uploadingName = useEditorStore((s) => s.uploadingName)
  const stageRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const stage = useStageSize(stageRef)

  const frameDims = useMemo(() => {
    if (!project || !stage.width || !stage.height) return { width: 0, height: 0 }
    const pixels = frameSize(project.canvas.ratio, 1080)
    const aspect = pixels.width / pixels.height
    const maxW = Math.max(160, stage.width - 76)
    const maxH = Math.max(120, stage.height - 78)
    let width = maxW
    let height = width / aspect
    if (height > maxH) {
      height = maxH
      width = height * aspect
    }
    return { width: Math.round(width), height: Math.round(height) }
  }, [project, stage.width, stage.height])

  if (!project) return null

  const layoutResult = layout(project)
  const total = layoutResult.total
  const hasShots = project.shots.length > 0
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]))
  const active = shotAtTime(project, Math.min(playheadSec, total))
  const displayShot = active?.shot ?? project.shots[project.shots.length - 1]
  const posterAsset = displayShot ? assetsById.get(displayShot.assetId) : undefined
  const spriteUrl =
    posterAsset && posterAsset.sprite.state === 'ready'
      ? mediaUrl(project.id, posterAsset.id, 'sprite')
      : ''
  const placed = displayShot
    ? layoutResult.shots[project.shots.findIndex((shot) => shot.id === displayShot.id)]
    : undefined
  const sourceTime = displayShot
    ? clamp(
        displayShot.srcIn +
          (Math.min(playheadSec, total) - (placed?.start ?? 0)) * displayShot.speed,
        displayShot.srcIn,
        displayShot.srcOut,
      )
    : 0
  const spriteCols = posterAsset?.sprite.cols ?? 10
  const spriteIndex =
    posterAsset && posterAsset.duration > 0
      ? Math.min(
          spriteCols - 1,
          Math.max(0, Math.floor((sourceTime / posterAsset.duration) * spriteCols)),
        )
      : 0
  const posterStyle: CSSProperties = spriteUrl
    ? {
        backgroundImage: `url("${spriteUrl}")`,
        backgroundSize: `${spriteCols * 100}% 100%`,
        backgroundPosition: `${spriteCols > 1 ? (spriteIndex / (spriteCols - 1)) * 100 : 0}% 50%`,
        backgroundRepeat: 'no-repeat',
      }
    : {}

  const ratio = RATIOS[project.canvas.ratio]
  const glyphWidth = ratio.w >= ratio.h ? 14 : Math.max(7, Math.round((14 * ratio.w) / ratio.h))
  const glyphHeight = ratio.w >= ratio.h ? Math.max(7, Math.round((14 * ratio.h) / ratio.w)) : 14
  const canvasPixels = frameSize(project.canvas.ratio, 1080)

  const text = project.text
  const showText = Boolean(text && hasShots && playheadSec >= text.start && playheadSec <= text.end)
  const cue = project.captions?.cues.find(
    (item) => playheadSec >= item.start && playheadSec <= item.end,
  )

  function openPicker() {
    inputRef.current?.click()
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault()
      setDragOver(true)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragOver(false)
    const files = Array.from(event.dataTransfer.files ?? [])
    if (files.length > 0) void importFiles(files)
  }

  return (
    <section className="viewer" aria-label="Viewer">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: file drop zone */}
      <div
        className={`viewer-stage${dragOver ? ' drag-over' : ''}`}
        ref={stageRef}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <div className="stage-top">
          <button
            type="button"
            className="ratio-chip"
            disabled
            title={`Project canvas: ${canvasPixels.width}×${canvasPixels.height} — switching shape arrives in M7`}
          >
            <span
              className="ratio-glyph"
              aria-hidden="true"
              style={{ width: glyphWidth, height: glyphHeight }}
            />
            <span>{project.canvas.ratio}</span>
            <ChevronIcon />
          </button>
          {hasShots ? (
            <button
              type="button"
              className="compare-btn"
              disabled
              title="Hold to compare arrives with the preview player in M6"
            >
              <kbd>\</kbd>
              <span>Hold to compare</span>
            </button>
          ) : null}
        </div>

        <div
          className="frame"
          style={{ width: frameDims.width || undefined, height: frameDims.height || undefined }}
        >
          {hasShots ? (
            <>
              <div className="frame-poster" style={posterStyle} aria-hidden="true" />
              {showText && text ? (
                <div
                  className="overlay-text"
                  data-style={text.style}
                  style={{
                    left: `${text.x * 100}%`,
                    top: `${text.y * 100}%`,
                    color: text.color,
                    fontSize: `${Math.max(9, (text.size * (frameDims.width || 640)) / 1280)}px`,
                  }}
                >
                  {text.text}
                </div>
              ) : null}
              {project.captions ? (
                <div
                  className="caption-overlay"
                  data-style={project.captions.style}
                  aria-live="off"
                >
                  {cue ? <span className="cap-line">{cue.text}</span> : null}
                </div>
              ) : null}
            </>
          ) : (
            <div className="frame-empty">
              <div className="empty-card">
                <div className="empty-kicker">
                  {project.assets.length === 0 ? 'New project' : 'Empty cut'}
                </div>
                <h1>Drop a video here</h1>
                <p>It never leaves your computer.</p>
                <div className="empty-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={openPicker}
                    disabled={uploadingName !== null}
                  >
                    {uploadingName ? `Importing ${uploadingName}…` : 'Choose a file…'}
                  </button>
                </div>
                <p className="empty-fine">
                  or drag an MP4 or MOV from your desktop — then press + on its card to add it to
                  the cut
                </p>
              </div>
            </div>
          )}
        </div>

        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          multiple
          accept={ACCEPT}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length > 0) void importFiles(files)
          }}
          tabIndex={-1}
          aria-hidden="true"
        />

        {hasShots ? (
          <div className="stage-foot">
            <span className="synthetic-note">
              Poster frame · {fmtTC(Math.min(playheadSec, total))} / {fmtTC(total)} · playback
              arrives in M6
            </span>
          </div>
        ) : null}
      </div>
      <Transport />
    </section>
  )
}
