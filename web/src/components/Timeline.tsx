import { clamp, fmtDur, layout, lookChanged, transitionDef } from '@roughcut/shared'
import type { CSSProperties } from 'react'
import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../lib/api'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { ScissorsIcon, TextIcon } from './icons'
import { Waveform } from './Waveform'

const RAIL_WIDTH = 54
const PAD_RIGHT = 40
const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120]

function tickLabel(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds - mins * 60
  if (Math.abs(secs - Math.round(secs)) > 0.01) return `${seconds.toFixed(1)}s`
  return `${mins}:${String(Math.round(secs)).padStart(2, '0')}`
}

export function Timeline() {
  const project = useProjectStore((s) => s.project)
  const selection = useEditorStore((s) => s.selection)
  const select = useEditorStore((s) => s.select)
  const zoom = useEditorStore((s) => s.zoom)
  const setZoom = useEditorStore((s) => s.setZoom)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollWidth, setScrollWidth] = useState(0)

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

  const projectId = project.id
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]))
  const musicAsset = project.music ? assetsById.get(project.music.assetId) : undefined
  const textOverlay = project.text
  const textLeft = textOverlay ? clamp(textOverlay.start, 0, total) * pxPerSec : 0
  const textWidth = textOverlay
    ? Math.max(
        28,
        (Math.min(textOverlay.end, total) - clamp(textOverlay.start, 0, total)) * pxPerSec,
      )
    : 0

  function shotBackground(assetId: string): CSSProperties {
    const asset = assetsById.get(assetId)
    if (asset && asset.sprite.state === 'ready') {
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

  return (
    <section className="timeline preview-only" aria-label="Timeline">
      <div className="tl-bar">
        <button
          type="button"
          className="tl-btn"
          disabled
          title="Splitting arrives with timeline editing in M5"
        >
          <ScissorsIcon />
          <span>Split</span>
          <kbd>S</kbd>
        </button>
        <span className="tl-hint">
          Timeline preview — trimming, reordering and transitions arrive in M5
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
        <div className="tl-content" style={{ width: contentWidth }}>
          <div className="tl-row ruler">
            <div className="tl-head">TIME</div>
            <div className="tl-lane ruler-lane" style={{ width: laneWidth }}>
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
            <div className="tl-lane video" style={{ width: laneWidth }}>
              {layoutResult.shots.length === 0 ? (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Your cut appears here — add a clip from the media shelf.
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
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      className={`clip${selected ? ' selected' : ''}`}
                      style={{
                        left: `${x.toFixed(1)}px`,
                        width: `${Math.max(6, width - 2).toFixed(1)}px`,
                        ...shotBackground(shot.assetId),
                      }}
                      onClick={() => select({ kind: 'shot', id: shot.id })}
                      aria-label={`${asset?.name ?? 'Clip'}, ${fmtDur(placed.duration)}${selected ? ', selected' : ''}`}
                    >
                      <span className="clip-shade" />
                      {compact ? null : (
                        <span className="clip-meta">
                          <span className="clip-name">{asset?.name ?? 'Clip'}</span>
                          <span className="clip-dur">{fmtDur(placed.duration)}</span>
                          <span className="clip-badges">
                            {shot.speed !== 1 ? (
                              <span className="badge tape">{shot.speed}×</span>
                            ) : null}
                            {lookChanged(shot.look) ? (
                              <span className="look-dot" title={`Look: ${shot.look.preset}`} />
                            ) : null}
                          </span>
                        </span>
                      )}
                    </button>
                  )
                })
              )}
              {layoutResult.shots.map((placed) => {
                const shot = project.shots[placed.index]
                if (!shot?.transition || placed.index === 0) return null
                return (
                  <span
                    key={`gap-${shot.id}`}
                    className="gap-chip on"
                    style={{ left: `${(placed.start * pxPerSec).toFixed(1)}px` }}
                    title={`Transition: ${transitionDef(shot.transition).label}`}
                  >
                    <span className="gap-dot" />
                  </span>
                )
              })}
            </div>
          </div>

          <div className="tl-row audio">
            <div className="tl-head">A1</div>
            <div className="tl-lane audio" style={{ width: laneWidth }}>
              {project.music && musicAsset ? (
                <button
                  type="button"
                  className={`music${selection?.kind === 'music' ? ' selected' : ''}`}
                  style={{ width: `${Math.max(40, total * pxPerSec).toFixed(1)}px` }}
                  onClick={() => select({ kind: 'music' })}
                  aria-label={`Music: ${musicAsset.name}, volume ${Math.round(project.music.volume * 100)}%`}
                >
                  <Waveform projectId={project.id} assetId={musicAsset.id} className="music-wave" />
                  <span className="music-meta">
                    <span>{musicAsset.name}</span>
                    <span className="badge">{Math.round(project.music.volume * 100)}%</span>
                  </span>
                </button>
              ) : (
                <span className="lane-ghost" style={{ left: 14 }}>
                  {total > 0
                    ? 'Music trims itself to the length of your cut — add an audio clip from the library.'
                    : 'Music trims itself to the length of your cut.'}
                </span>
              )}
            </div>
          </div>

          <div className="tl-row text">
            <div className="tl-head">T1</div>
            <div className="tl-lane text" style={{ width: laneWidth }}>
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
              <div className="tl-lane text" style={{ width: laneWidth }}>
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

          <div className="playhead" style={{ left: RAIL_WIDTH }} />
        </div>
      </div>
    </section>
  )
}
