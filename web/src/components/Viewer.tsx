import { clamp, frameSize, layout, RATIOS, shotAtTime } from '@pincer/shared'
import {
  type CSSProperties,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { mediaUrl } from '../lib/api'
import { countRender } from '../lib/perf'
import { startCompare, stopCompare } from '../lib/playback'
import {
  getActivePlayer,
  PlayerController,
  type PlayerStatus,
  setActivePlayer,
  subscribePlayerTime,
} from '../lib/player'
import { importFiles } from '../lib/projectActions'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { ChevronIcon } from './icons'
import { RatioMenu } from './RatioMenu'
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
  countRender('viewerRenders')
  const project = useProjectStore((s) => s.project)
  const hasShots = (project?.shots.length ?? 0) > 0
  const hasContent = project ? layout(project).total > 0 : false
  const playheadSec = useEditorStore((s) => s.playheadSec)
  const uploadingName = useEditorStore((s) => s.uploadingName)
  const comparing = useEditorStore((s) => s.comparing)
  const quality = useSystemStore((s) => s.config.previewQuality)
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const videoARef = useRef<HTMLVideoElement>(null)
  const videoBRef = useRef<HTMLVideoElement>(null)
  const imageARef = useRef<HTMLImageElement>(null)
  const imageBRef = useRef<HTMLImageElement>(null)
  const textOverlayRef = useRef<HTMLDivElement>(null)
  const captionSpanRef = useRef<HTMLSpanElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const ratioButtonRef = useRef<HTMLButtonElement>(null)
  const controllerRef = useRef<PlayerController | null>(null)
  const projectRef = useRef<typeof project>(null)
  const [dragOver, setDragOver] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>({ state: 'idle', message: '' })
  const [ratioMenuOpen, setRatioMenuOpen] = useState(false)
  const stage = useStageSize(stageRef)

  // One controller per mounted editor with content; it owns the pooled elements and master clock.
  useEffect(() => {
    if (!hasContent) return
    const frame = frameRef.current
    const videoA = videoARef.current
    const videoB = videoBRef.current
    const imageA = imageARef.current
    const imageB = imageBRef.current
    if (!frame || !videoA || !videoB || !imageA || !imageB) return
    let controller: PlayerController | null = null
    controller = new PlayerController({
      videos: [videoA, videoB],
      images: [imageA, imageB],
      frame,
      onPlaying: (playing) => {
        const editor = useEditorStore.getState()
        editor.setPlaying(playing)
        if (!playing && controller) editor.setPlayhead(controller.currentTime)
      },
      onStatus: (status) => setPlayerStatus(status),
      onReady: (ready) => setVideoReady(ready),
    })
    controllerRef.current = controller
    setActivePlayer(controller)
    return () => {
      controllerRef.current = null
      if (controller) controller.destroy()
    }
  }, [hasContent])

  // Structural edits, quality changes and compare state feed the controller.
  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) return
    controller.setQuality(quality)
    controller.setComparing(comparing)
    controller.setProject(project)
  }, [project, quality, comparing])

  // Tick updates are imperative: caption text and text-overlay visibility only.
  useEffect(() => {
    return subscribePlayerTime((time) => {
      const current = projectRef.current
      if (!current) return
      const total = layout(current).total
      const t = Math.min(time, total)

      const text = current.text
      if (textOverlayRef.current && text) {
        textOverlayRef.current.hidden = !(t >= text.start && t <= text.end)
      }
      const cue = current.captions?.cues.find((item) => t >= item.start && t <= item.end)
      if (captionSpanRef.current) {
        if (cue) {
          if (captionSpanRef.current.textContent !== cue.text) {
            captionSpanRef.current.textContent = cue.text
          }
          captionSpanRef.current.hidden = false
        } else {
          captionSpanRef.current.textContent = ''
          captionSpanRef.current.hidden = true
        }
      }
    })
  }, [])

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

  projectRef.current = project

  if (!project) return null

  const layoutResult = layout(project)
  const total = layoutResult.total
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
  const showText = Boolean(
    text && hasContent && playheadSec >= text.start && playheadSec <= text.end,
  )
  const cue = project.captions?.cues.find(
    (item) => playheadSec >= item.start && playheadSec <= item.end,
  )
  const footNote =
    playerStatus.state === 'ready'
      ? `${playerStatus.message} · transitions & ducking approximate — export is exact`
      : playerStatus.message || 'Preparing preview…'

  function startTextDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const store = useProjectStore.getState()
    const current = store.project?.text
    const frame = frameRef.current
    if (!current || !frame) return
    event.preventDefault()
    event.stopPropagation()
    useEditorStore.getState().select({ kind: 'text' })
    const player = getActivePlayer()
    if (player?.isPlaying) player.pause()
    const rect = frame.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const startX = event.clientX
    const startY = event.clientY
    const originX = current.x
    const originY = current.y
    store.beginGesture('Moved text overlay')
    function move(pointerEvent: PointerEvent) {
      useProjectStore.getState().gestureEdit((draft) => {
        if (!draft.text) return
        draft.text.x =
          Math.round(
            clamp(originX + (pointerEvent.clientX - startX) / rect.width, 0.08, 0.92) * 1000,
          ) / 1000
        draft.text.y =
          Math.round(
            clamp(originY + (pointerEvent.clientY - startY) / rect.height, 0.08, 0.92) * 1000,
          ) / 1000
      })
    }
    function finish() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      useProjectStore.getState().endGesture()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  function nudgeText(dx: number, dy: number) {
    if (!project?.text) return
    useProjectStore
      .getState()
      .setTextPosition(
        clamp(project.text.x + dx, 0.08, 0.92),
        clamp(project.text.y + dy, 0.08, 0.92),
      )
  }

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
            ref={ratioButtonRef}
            aria-haspopup="dialog"
            aria-expanded={ratioMenuOpen}
            title={`Project canvas: ${canvasPixels.width}×${canvasPixels.height} — click to change`}
            onClick={() => setRatioMenuOpen((open) => !open)}
          >
            <span
              className="ratio-glyph"
              aria-hidden="true"
              style={{ width: glyphWidth, height: glyphHeight }}
            />
            <span>{project.canvas.ratio}</span>
            <ChevronIcon />
          </button>
          {ratioMenuOpen && ratioButtonRef.current ? (
            <RatioMenu anchor={ratioButtonRef.current} onClose={() => setRatioMenuOpen(false)} />
          ) : null}
          {hasShots ? (
            <button
              type="button"
              className={`compare-btn${comparing ? ' on' : ''}`}
              title="Hold to compare with the original look and no vignette (\\)"
              aria-label="Hold to compare with the original"
              aria-pressed={comparing}
              onPointerDown={(event) => {
                event.preventDefault()
                startCompare()
              }}
              onPointerUp={stopCompare}
              onPointerLeave={stopCompare}
              onPointerCancel={stopCompare}
              onKeyDown={(event) => {
                if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
                  event.preventDefault()
                  startCompare()
                }
              }}
              onKeyUp={(event) => {
                if (event.key === ' ' || event.key === 'Enter') stopCompare()
              }}
              onBlur={stopCompare}
            >
              <kbd>\</kbd>
              <span>{comparing ? 'Original' : 'Hold to compare'}</span>
            </button>
          ) : null}
        </div>

        <div
          className={`frame${videoReady ? ' video-ready' : ''}`}
          ref={frameRef}
          style={{ width: frameDims.width || undefined, height: frameDims.height || undefined }}
        >
          {hasContent ? (
            <>
              {/* biome-ignore lint/a11y/useMediaCaption: decorative preview frame; captions render as the visible DOM overlay */}
              <video className="player-video" ref={videoARef} preload="auto" muted playsInline />
              {/* biome-ignore lint/a11y/useMediaCaption: decorative preview frame; captions render as the visible DOM overlay */}
              <video className="player-video" ref={videoBRef} preload="auto" muted playsInline />
              {/* biome-ignore lint/a11y/useAltText: still preview frames are decorative; the library names the asset */}
              <img className="player-image" ref={imageARef} alt="" />
              {/* biome-ignore lint/a11y/useAltText: still preview frames are decorative; the library names the asset */}
              <img className="player-image" ref={imageBRef} alt="" />
              <div
                className="frame-poster"
                style={posterStyle}
                hidden={videoReady}
                aria-hidden="true"
              />
              <div className="player-vignette" aria-hidden="true" />
              <div className="player-veil" aria-hidden="true" />
              {text ? (
                // biome-ignore lint/a11y/useSemanticElements: draggable overlay with arrow-key nudging; a button would break inline positioning
                <div
                  className="overlay-text"
                  ref={textOverlayRef}
                  data-style={text.style}
                  hidden={!showText}
                  role="button"
                  tabIndex={showText ? 0 : -1}
                  aria-label="Text overlay — drag or use arrow keys to move"
                  title="Drag or use arrow keys to move the text (Shift moves faster)"
                  onPointerDown={startTextDrag}
                  onKeyDown={(event) => {
                    const step = event.shiftKey ? 0.05 : 0.01
                    if (event.key === 'ArrowLeft') nudgeText(-step, 0)
                    else if (event.key === 'ArrowRight') nudgeText(step, 0)
                    else if (event.key === 'ArrowUp') nudgeText(0, -step)
                    else if (event.key === 'ArrowDown') nudgeText(0, step)
                    else return
                    event.preventDefault()
                    event.stopPropagation()
                  }}
                  style={{
                    left: `${text.x * 100}%`,
                    top: `${text.y * 100}%`,
                    color: text.style === 'Tape' ? '#FFFFFF' : text.color,
                    fontSize: `${Math.max(9, (text.size * (frameDims.height || 360)) / 720)}px`,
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
                  <span className="cap-line" ref={captionSpanRef} hidden={!cue}>
                    {cue?.text ?? ''}
                  </span>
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

        {hasContent ? (
          <div className="stage-foot">
            <span className="synthetic-note" title="Preview is approximate; export is exact">
              {footNote}
            </span>
          </div>
        ) : null}
      </div>
      <Transport />
    </section>
  )
}
