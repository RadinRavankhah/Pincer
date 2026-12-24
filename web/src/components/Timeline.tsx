import {
  clamp,
  fmtDur,
  fmtTC,
  layout,
  lookChanged,
  MAX_STILL_DURATION,
  MIN_SHOT_SOURCE,
  shotAtTime,
  transitionDef,
  trimShot as trimShotOperation,
} from '@pincer/shared'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../lib/api'
import { splitAtPlayhead } from '../lib/editingCommands'
import { countRender } from '../lib/perf'
import { seekPlayhead } from '../lib/playback'
import { subscribePlayerTime } from '../lib/player'
import { timeAtClientX } from '../lib/timelineMath'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { ScissorsIcon, TextIcon } from './icons'
import { TransitionPicker } from './TransitionPicker'
import { Waveform } from './Waveform'

const RAIL_WIDTH = 54
const PAD_RIGHT = 40
const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120]
const TOUCH_EPSILON = 1e-3

function tickLabel(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds - mins * 60
  if (Math.abs(secs - Math.round(secs)) > 0.01) return `${seconds.toFixed(1)}s`
  return `${mins}:${String(Math.round(secs)).padStart(2, '0')}`
}

interface DropIndicator {
  lane: 'video' | 'audio'
  time: number
}

export function Timeline() {
  countRender('timelineRenders')
  const project = useProjectStore((s) => s.project)
  const selection = useEditorStore((s) => s.selection)
  const select = useEditorStore((s) => s.select)
  const zoom = useEditorStore((s) => s.zoom)
  const setZoom = useEditorStore((s) => s.setZoom)
  const playheadSec = useEditorStore((s) => s.playheadSec)
  const playheadRef = useRef<HTMLDivElement>(null)
  const timingRef = useRef({ pxPerSec: 1, total: 0 })
  const scrollRef = useRef<HTMLDivElement>(null)
  const videoLaneRef = useRef<HTMLDivElement>(null)
  const audioLaneRef = useRef<HTMLDivElement>(null)
  const [scrollWidth, setScrollWidth] = useState(0)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null)
  const [transitionAnchor, setTransitionAnchor] = useState<{
    shotId: string
    element: HTMLElement
  } | null>(null)

  useEffect(
    () =>
      subscribePlayerTime((time) => {
        const element = playheadRef.current
        const timing = timingRef.current
        if (!element) return
        element.style.left = `${(RAIL_WIDTH + Math.min(time, timing.total) * timing.pxPerSec).toFixed(1)}px`
      }),
    [],
  )

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const update = () => setScrollWidth(element.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const captions = project?.captions ?? null
  const hasCaptionRow = Boolean(captions && captions.cues.length > 0)
  useEffect(() => {
    document.documentElement.style.setProperty('--tl-h', hasCaptionRow ? '272px' : '232px')
    return () => {
      document.documentElement.style.setProperty('--tl-h', '232px')
    }
  }, [hasCaptionRow])

  if (!project) return null

  const layoutResult = layout(project)
  const total = layoutResult.total
  const avail = Math.max(260, scrollWidth - RAIL_WIDTH - PAD_RIGHT)
  const fit = avail / Math.max(total, 0.5)
  const pxPerSec = fit * zoom
  const laneWidth = Math.max(total * pxPerSec, avail) + 8
  const contentWidth = RAIL_WIDTH + laneWidth
  const playhead = Math.min(playheadSec, total)
  timingRef.current = { pxPerSec, total }

  const step = RULER_STEPS.find((candidate) => candidate * pxPerSec >= 62) ?? 120
  const ticks: Array<{ key: number; major: boolean; left: number; label: string | null }> = []
  for (let t = 0; t <= total + 0.0001; t += step / 2) {
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6
    ticks.push({
      key: ticks.length,
      major,
      left: t * pxPerSec,
      label: major ? tickLabel(t) : null,
    })
  }

  const doc = project
  const projectId = project.id
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]))
  const textOverlay = project.text
  const textLeft = textOverlay ? clamp(textOverlay.start, 0, total) * pxPerSec : 0
  const textWidth = textOverlay
    ? Math.max(
        28,
        (Math.min(textOverlay.end, total) - clamp(textOverlay.start, 0, total)) * pxPerSec,
      )
    : 0
  const splitTarget = shotAtTime(project, playhead)
  const canSplit = Boolean(
    splitTarget &&
      playhead - splitTarget.placed.start >= MIN_SHOT_SOURCE / splitTarget.shot.speed - 1e-6 &&
      splitTarget.placed.end - playhead >= MIN_SHOT_SOURCE / splitTarget.shot.speed - 1e-6,
  )

  function shotBackground(assetId: string): CSSProperties {
    const asset = assetsById.get(assetId)
    if (!asset) return {}
    if (asset.kind === 'image') {
      return {
        backgroundImage: `url("${mediaUrl(projectId, asset.id, 'file')}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }
    }
    if (asset.sprite.state === 'ready') {
      const url = mediaUrl(projectId, asset.id, 'sprite')
      return {
        backgroundImage: `url("${url}")`,
        backgroundSize: 'auto 100%',
        backgroundPosition: '0% 50%',
        backgroundRepeat: 'repeat-x',
      }
    }
    return {}
  }

  function startScrub(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    const setFromX = (clientX: number) => {
      seekPlayhead(timeAtClientX(clientX, rect.left, pxPerSec, total))
    }
    setFromX(event.clientX)
    function move(pointerEvent: PointerEvent) {
      setFromX(pointerEvent.clientX)
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startTrim(
    event: ReactPointerEvent<HTMLSpanElement>,
    shotId: string,
    edge: 'in' | 'out',
  ) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const shot = doc.shots.find((candidate) => candidate.id === shotId)
    const asset = shot ? assetsById.get(shot.assetId) : undefined
    if (!shot || !asset) return
    select({ kind: 'shot', id: shotId })
    const startX = event.clientX
    const initialIn = shot.srcIn
    const initialOut = shot.srcOut
    const initialStart = shot.start
    const initialDuration = (shot.srcOut - shot.srcIn) / shot.speed
    const speed = shot.speed
    const assetDuration = asset.duration
    const image = asset.kind === 'image'
    const store = useProjectStore.getState()
    store.beginGesture('Trimmed a shot')

    function move(pointerEvent: PointerEvent) {
      const dxSeconds = (pointerEvent.clientX - startX) / pxPerSec
      useProjectStore.getState().gestureEdit((draft) => {
        const current = draft.shots.find((candidate) => candidate.id === shotId)
        if (!current) return
        if (image) {
          if (edge === 'in') {
            // Still in-point moves the whole picture edge; the right edge stays put.
            const desiredStart = initialStart + dxSeconds
            const delta = desiredStart - current.start
            if (Math.abs(delta) > 1e-6) trimShotOperation(draft, shotId, 'in', delta)
          } else {
            const currentDuration = (current.srcOut - current.srcIn) / current.speed
            const desiredDuration = clamp(
              initialDuration + dxSeconds,
              MIN_SHOT_SOURCE,
              MAX_STILL_DURATION,
            )
            const delta = desiredDuration - currentDuration
            if (Math.abs(delta) > 1e-6) trimShotOperation(draft, shotId, 'out', delta)
          }
          return
        }
        const sourceDelta = dxSeconds * speed
        if (edge === 'in') {
          const desired = clamp(initialIn + sourceDelta, 0, initialOut - MIN_SHOT_SOURCE)
          trimShotOperation(draft, shotId, edge, desired - current.srcIn)
        } else {
          const desired = clamp(
            initialOut + sourceDelta,
            initialIn + MIN_SHOT_SOURCE,
            assetDuration,
          )
          trimShotOperation(draft, shotId, edge, desired - current.srcOut)
        }
      })
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      useProjectStore.getState().endGesture()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startShotPointer(event: ReactPointerEvent<HTMLElement>, shotId: string) {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.trim')) return
    const lane = videoLaneRef.current
    if (!lane) return
    event.preventDefault()
    select({ kind: 'shot', id: shotId })
    const shot = doc.shots.find((candidate) => candidate.id === shotId)
    if (!shot) return
    const originStart = shot.start
    const startX = event.clientX
    const laneLeft = lane.getBoundingClientRect().left
    const pointerTime = timeAtClientX(startX, laneLeft, pxPerSec, total)
    const grabOffset = pointerTime - originStart
    let dragging = false

    const targetAt = (clientX: number) => {
      const pointer = (clientX - laneLeft) / pxPerSec
      return Math.max(0, pointer - grabOffset)
    }
    function move(pointerEvent: PointerEvent) {
      if (!dragging && Math.abs(pointerEvent.clientX - startX) <= 7) return
      if (!dragging) {
        dragging = true
        setDraggingId(shotId)
      }
      setDropIndicator({ lane: 'video', time: targetAt(pointerEvent.clientX) })
    }
    function cleanup() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      setDraggingId(null)
      setDropIndicator(null)
    }
    function up(pointerEvent: PointerEvent) {
      if (dragging) {
        const target = targetAt(pointerEvent.clientX)
        if (Math.abs(target - originStart) > 1e-3) {
          useProjectStore.getState().moveShot(shotId, target)
        }
      }
      cleanup()
    }
    function cancel() {
      cleanup()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  function startAudioPointer(event: ReactPointerEvent<HTMLElement>, audioClipId: string) {
    if (event.button !== 0) return
    const lane = audioLaneRef.current
    if (!lane) return
    event.preventDefault()
    select({ kind: 'audio', id: audioClipId })
    const clip = doc.audioClips.find((candidate) => candidate.id === audioClipId)
    if (!clip) return
    const originStart = clip.start
    const startX = event.clientX
    const laneLeft = lane.getBoundingClientRect().left
    const pointerTime = timeAtClientX(startX, laneLeft, pxPerSec, total)
    const grabOffset = pointerTime - originStart
    let dragging = false

    const targetAt = (clientX: number) => {
      const pointer = (clientX - laneLeft) / pxPerSec
      return Math.max(0, pointer - grabOffset)
    }
    function move(pointerEvent: PointerEvent) {
      if (!dragging && Math.abs(pointerEvent.clientX - startX) <= 7) return
      if (!dragging) {
        dragging = true
        setDraggingId(audioClipId)
      }
      setDropIndicator({ lane: 'audio', time: targetAt(pointerEvent.clientX) })
    }
    function cleanup() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      setDraggingId(null)
      setDropIndicator(null)
    }
    function up(pointerEvent: PointerEvent) {
      if (dragging) {
        const target = targetAt(pointerEvent.clientX)
        if (Math.abs(target - originStart) > 1e-3) {
          useProjectStore.getState().moveAudioClip(audioClipId, target)
        }
      }
      cleanup()
    }
    function cancel() {
      cleanup()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="tl-bar">
        <button
          type="button"
          className="tl-btn"
          disabled={!canSplit}
          title={
            canSplit
              ? 'Split the shot at the playhead (S)'
              : 'Park the playhead inside a shot to split it'
          }
          onClick={splitAtPlayhead}
          aria-keyshortcuts="S"
        >
          <ScissorsIcon />
          <span>Split</span>
          <kbd>S</kbd>
        </button>
        <span className="tl-hint">
          Drag edges to trim · drag clips to move · gaps stay black · + adds a transition between
          touching clips
        </span>
        <div className="tl-zoom">
          <label htmlFor="tlZoom">Zoom</label>
          <input
            id="tlZoom"
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
            aria-label="Timeline zoom"
          />
          <button
            type="button"
            className="tl-btn quiet"
            onClick={() => setZoom(1)}
            title="Fit the whole cut in view"
          >
            Fit
          </button>
        </div>
      </div>

      <div className="tl-scroll" ref={scrollRef}>
        <div className="tl-content" style={{ width: `${contentWidth.toFixed(1)}px` }}>
          <div className="tl-row ruler">
            <div className="tl-head">TIME</div>
            <div
              className="tl-lane ruler-lane"
              style={{ width: `${laneWidth.toFixed(1)}px` }}
              role="slider"
              tabIndex={0}
              aria-label="Playhead"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={Number(playhead.toFixed(3))}
              aria-valuetext={fmtTC(playhead)}
              onPointerDown={startScrub}
            >
              {ticks.map((tick) => (
                <span key={tick.key}>
                  <span
                    className={`tick${tick.major ? ' major' : ''}`}
                    style={{ left: `${tick.left.toFixed(1)}px` }}
                  />
                  {tick.label ? (
                    <span className="tick-label" style={{ left: `${tick.left.toFixed(1)}px` }}>
                      {tick.label}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>

          <div className="tl-row video">
            <div className="tl-head">V1</div>
            <div
              className="tl-lane video"
              style={{ width: `${laneWidth.toFixed(1)}px` }}
              ref={videoLaneRef}
            >
              {layoutResult.shots.length === 0 ? (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Your cut appears here — add a clip or a still from the media shelf.
                </span>
              ) : (
                layoutResult.shots.map((placed) => {
                  const shot = project.shots[placed.index]
                  if (!shot) return null
                  const asset = assetsById.get(shot.assetId)
                  const selected = selection?.kind === 'shot' && selection.id === shot.id
                  const x = placed.start * pxPerSec
                  const width = Math.max(2, placed.duration * pxPerSec)
                  const compact = width < 92
                  const isImage = asset?.kind === 'image'
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      className={`clip${selected ? ' selected' : ''}${draggingId === shot.id ? ' dragging' : ''}${isImage ? ' still' : ''}`}
                      data-shot-id={shot.id}
                      style={
                        {
                          left: `${x.toFixed(1)}px`,
                          width: `${Math.max(6, width - 2).toFixed(1)}px`,
                          ...shotBackground(shot.assetId),
                        } as CSSProperties
                      }
                      onPointerDown={(event) => startShotPointer(event, shot.id)}
                      onClick={() => select({ kind: 'shot', id: shot.id })}
                      aria-label={`${asset?.name ?? 'Clip'}, ${fmtDur(placed.duration)}${selected ? ', selected' : ''}`}
                    >
                      <span className="clip-shade" />
                      {compact ? null : (
                        <span className="clip-meta">
                          <span className="clip-name">{asset?.name ?? 'Clip'}</span>
                          <span className="clip-dur">{fmtDur(placed.duration)}</span>
                          <span className="clip-badges">
                            {isImage ? (
                              <span className="badge">Still</span>
                            ) : shot.speed !== 1 ? (
                              <span className="badge tape">{shot.speed}×</span>
                            ) : null}
                            {lookChanged(shot.look) ? (
                              <span className="look-dot" title={`Look: ${shot.look.preset}`} />
                            ) : null}
                          </span>
                        </span>
                      )}
                      <span
                        className="trim left"
                        data-trim="left"
                        title="Drag to trim the start"
                        onPointerDown={(event) => startTrim(event, shot.id, 'in')}
                      />
                      <span
                        className="trim right"
                        data-trim="right"
                        title="Drag to trim the end"
                        onPointerDown={(event) => startTrim(event, shot.id, 'out')}
                      />
                    </button>
                  )
                })
              )}
              {layoutResult.shots.map((placed) => {
                const shot = project.shots[placed.index]
                if (!shot || placed.index === 0) return null
                const prev = layoutResult.shots[placed.index - 1]
                if (!prev || Math.abs(prev.end - placed.start) > TOUCH_EPSILON) return null
                const label = shot.transition ? transitionDef(shot.transition).label : null
                const gapSize = Math.min(
                  22,
                  Math.max(
                    6,
                    Math.min(prev.duration * pxPerSec, placed.duration * pxPerSec - 2) * 0.55,
                  ),
                )
                return (
                  <button
                    key={`gap-${shot.id}`}
                    type="button"
                    className={`gap-chip${shot.transition ? ' on' : ''}${transitionAnchor?.shotId === shot.id ? ' open' : ''}`}
                    style={{
                      left: `${(placed.start * pxPerSec).toFixed(1)}px`,
                      width: `${gapSize.toFixed(1)}px`,
                      height: `${gapSize.toFixed(1)}px`,
                      fontSize: `${Math.max(8, gapSize * 0.62).toFixed(1)}px`,
                    }}
                    title={label ? `${label} — click to change` : 'Add a transition here'}
                    aria-label={
                      label
                        ? `Transition: ${label}`
                        : `Add a transition before ${assetsById.get(shot.assetId)?.name ?? 'shot'}`
                    }
                    onClick={(event) =>
                      setTransitionAnchor({ shotId: shot.id, element: event.currentTarget })
                    }
                  >
                    {shot.transition ? <span className="gap-dot" /> : '+'}
                  </button>
                )
              })}
              {dropIndicator?.lane === 'video' ? (
                <span
                  className="drop-indicator"
                  style={{ left: `${(dropIndicator.time * pxPerSec).toFixed(1)}px` }}
                />
              ) : null}
            </div>
          </div>

          <div className="tl-row audio">
            <div className="tl-head">A1</div>
            <div
              className="tl-lane audio"
              style={{ width: `${laneWidth.toFixed(1)}px` }}
              ref={audioLaneRef}
            >
              {project.audioClips.length === 0 ? (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Source audio and music live here — add an audio clip from the media shelf.
                </span>
              ) : (
                project.audioClips.map((clip, index) => {
                  const placed = layoutResult.audio[index]
                  const asset = assetsById.get(clip.assetId)
                  if (!placed || !asset) return null
                  const selected = selection?.kind === 'audio' && selection.id === clip.id
                  const isMusic = clip.role === 'music'
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      className={`music${isMusic ? '' : ' source'}${clip.muted ? ' muted' : ''}${selected ? ' selected' : ''}${draggingId === clip.id ? ' dragging' : ''}`}
                      data-audio-id={clip.id}
                      style={{
                        left: `${(placed.start * pxPerSec).toFixed(1)}px`,
                        width: `${Math.max(18, placed.duration * pxPerSec).toFixed(1)}px`,
                      }}
                      onPointerDown={(event) => startAudioPointer(event, clip.id)}
                      onClick={() => select({ kind: 'audio', id: clip.id })}
                      aria-label={`${isMusic ? 'Music' : 'Audio'}: ${asset.name}${clip.muted ? ', muted' : ''}, volume ${Math.round(clip.volume * 100)}%`}
                    >
                      <Waveform
                        projectId={project.id}
                        assetId={clip.assetId}
                        className="music-wave"
                      />
                      <span className="music-meta">
                        <span className="clip-name">{asset.name}</span>
                        <span className="badge">{isMusic ? 'Music' : 'Source'}</span>
                        <span className="badge">
                          {clip.muted ? 'Muted' : `${Math.round(clip.volume * 100)}%`}
                        </span>
                      </span>
                    </button>
                  )
                })
              )}
              {dropIndicator?.lane === 'audio' ? (
                <span
                  className="drop-indicator"
                  style={{ left: `${(dropIndicator.time * pxPerSec).toFixed(1)}px` }}
                />
              ) : null}
            </div>
          </div>

          <div className="tl-row text">
            <div className="tl-head">T1</div>
            <div className="tl-lane text" style={{ width: `${laneWidth.toFixed(1)}px` }}>
              {textOverlay ? (
                <button
                  type="button"
                  className={`txt-block${selection?.kind === 'text' ? ' selected' : ''}`}
                  style={{ left: `${textLeft.toFixed(1)}px`, width: `${textWidth.toFixed(1)}px` }}
                  onClick={() => select({ kind: 'text' })}
                  title="Text overlay — click to inspect"
                  aria-label={`Text overlay: ${textOverlay.text}`}
                >
                  <TextIcon />
                  <span className="txt-ellipsis">{textOverlay.text}</span>
                </button>
              ) : (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Text overlays and captions live here.
                </span>
              )}
            </div>
          </div>

          {hasCaptionRow && captions ? (
            <div className="tl-row text">
              <div className="tl-head">C1</div>
              <div className="tl-lane text" style={{ width: `${laneWidth.toFixed(1)}px` }}>
                {captions.cues.map((item) => (
                  <button
                    key={`${item.start}-${item.end}`}
                    type="button"
                    className={`cap-block${selection?.kind === 'caption' ? ' on selected' : ''}`}
                    style={{
                      left: `${(item.start * pxPerSec).toFixed(1)}px`,
                      width: `${Math.max(18, (item.end - item.start) * pxPerSec).toFixed(1)}px`,
                    }}
                    onClick={() => select({ kind: 'caption' })}
                    title={item.text}
                  >
                    {item.text}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div
            className="playhead"
            ref={playheadRef}
            style={{ left: `${(RAIL_WIDTH + playhead * pxPerSec).toFixed(1)}px` }}
          />
        </div>
      </div>
      {transitionAnchor ? (
        <TransitionPicker
          shotId={transitionAnchor.shotId}
          anchor={transitionAnchor.element}
          onClose={() => setTransitionAnchor(null)}
        />
      ) : null}
    </section>
  )
}
