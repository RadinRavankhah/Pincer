import {
  type Asset,
  type AudioClip,
  clamp,
  fmtDur,
  fmtTC,
  frameSize,
  LOOK_PRESETS,
  LOOK_RANGES,
  layout,
  lookCssFilter,
  type Project,
  presetMatches,
  RATIO_IDS,
  type Shot,
  setShotSpeed,
  TEXT_STYLE_IDS,
  type TextStyleId,
} from '@pincer/shared'
import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../lib/api'
import { removeSelectedShot, splitAtPlayhead, trimSelectedAt } from '../lib/editingCommands'
import { fmtBytes, joinDisplayPath, prettyPath, signedPct } from '../lib/format'
import { importCaptionFile } from '../lib/inspectorCommands'
import { removeAssetById, revealProjectFolder } from '../lib/projectActions'
import { type InspectorTab, useEditorStore } from '../stores/editor'
import { type LookKey, useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { pushToast } from '../stores/ui'
import { Waveform } from './Waveform'

const TEXT_COLORS = ['#F2ECDF', '#F2C14E', '#FFFFFF', '#F0644E', '#17150F']
const round3 = (value: number): number => Math.round(value * 1000) / 1000

interface RangeControlProps {
  label: string
  value: number
  display: string
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  onChange: (value: number) => void
  onGestureStart?: () => void
  onGesture?: (value: number) => void
  onGestureEnd?: () => void
}

function RangeControl({
  label,
  value,
  display,
  min = 0,
  max = 1,
  step = 0.01,
  disabled = false,
  onChange,
  onGestureStart,
  onGesture,
  onGestureEnd,
}: RangeControlProps) {
  const sliding = useRef(false)
  const span = max - min
  const pct = span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0

  function finish() {
    if (!sliding.current) return
    sliding.current = false
    onGestureEnd?.()
  }

  return (
    <div className="field">
      <div className="field-top">
        <span className="field-label">{label}</span>
        <span className="field-val">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (sliding.current && onGesture) onGesture(next)
          else onChange(next)
        }}
        onPointerDown={() => {
          if (!onGesture) return
          sliding.current = true
          onGestureStart?.()
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onBlur={finish}
        style={{ '--p': `${pct.toFixed(1)}%` } as CSSProperties}
        aria-label={label}
      />
    </div>
  )
}

function SpeedSlider({ shot }: { shot: Shot }) {
  const setSpeed = useProjectStore((s) => s.setSpeed)
  const beginGesture = useProjectStore((s) => s.beginGesture)
  const gestureEdit = useProjectStore((s) => s.gestureEdit)
  const endGesture = useProjectStore((s) => s.endGesture)
  const sliding = useRef(false)
  const pct = ((shot.speed - 0.25) / (4 - 0.25)) * 100

  function finish() {
    if (!sliding.current) return
    sliding.current = false
    endGesture()
  }

  return (
    <div className="field">
      <div className="field-top">
        <span className="field-label">Fine tune</span>
        <span className="field-val">{shot.speed.toFixed(2)}×</span>
      </div>
      <input
        type="range"
        min={0.25}
        max={4}
        step={0.05}
        value={shot.speed}
        style={{ '--p': `${pct.toFixed(1)}%` } as CSSProperties}
        aria-label="Speed fine tune"
        onPointerDown={() => {
          sliding.current = true
          beginGesture('Speed: fine tune')
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onBlur={finish}
        onChange={(event) => {
          const value = Number(event.target.value)
          if (sliding.current) {
            gestureEdit((draft) => {
              setShotSpeed(draft, shot.id, value)
            })
          } else {
            setSpeed(shot.id, value)
          }
        }}
      />
    </div>
  )
}

function ProjectInspector({ project }: { project: Project }) {
  const rename = useProjectStore((s) => s.rename)
  const folder = useProjectStore((s) => s.folder)
  const projectsDir = useSystemStore((s) => s.projectsDir)
  const canReveal = useSystemStore((s) => s.canReveal)
  const uploading = useEditorStore((s) => s.uploadingName !== null)
  const [draft, setDraft] = useState(project.name)
  const committed = useRef(project.name)

  useEffect(() => {
    if (project.name !== committed.current) {
      committed.current = project.name
      setDraft(project.name)
    }
  }, [project.name])

  function commit(value: string) {
    const trimmed = value.trim().slice(0, 80)
    if (!trimmed || trimmed === committed.current) return
    committed.current = trimmed
    rename(trimmed)
  }

  const total = layout(project).total
  const pixels = frameSize(project.canvas.ratio, 1080)
  const pathText = joinDisplayPath(prettyPath(projectsDir), folder)

  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">Project</div>
        <div className="insp-title" title={project.name}>
          {project.name}
        </div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="sec-title">Name</div>
          <input
            className="text-input"
            value={draft}
            maxLength={80}
            aria-label="Project name"
            disabled={uploading}
            onChange={(event) => {
              const value = event.target.value
              setDraft(value)
              if (value.trim()) commit(value)
            }}
            onBlur={() => {
              const trimmed = draft.trim()
              if (!trimmed) {
                setDraft(project.name)
                return
              }
              if (trimmed !== draft) setDraft(trimmed)
              commit(trimmed)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
          <p className="sec-note">Saves by itself half a second after you stop typing.</p>
        </div>

        <div className="sec">
          <div className="sec-title">Canvas</div>
          {/* biome-ignore lint/a11y/useSemanticElements: button grid styled as a ratio chooser */}
          <div className="ratio-grid" role="group" aria-label="Canvas shape">
            {RATIO_IDS.map((ratio) => {
              const dims = frameSize(ratio, 1080)
              const on = project.canvas.ratio === ratio
              return (
                <button
                  key={ratio}
                  type="button"
                  className={on ? 'on' : ''}
                  aria-pressed={on}
                  onClick={() => useProjectStore.getState().setRatio(ratio)}
                >
                  <span>{ratio}</span>
                  <small>
                    {dims.width}×{dims.height}
                  </small>
                </button>
              )
            })}
          </div>
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">Shape</div>
              <div className="v">{project.canvas.ratio}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Resolution</div>
              <div className="v">
                {pixels.width}×{pixels.height}
              </div>
            </div>
            <div className="trim-cell">
              <div className="k">Frame rate</div>
              <div className="v">{project.canvas.fps} fps</div>
            </div>
            <div className="trim-cell">
              <div className="k">Cut length</div>
              <div className="v">{fmtTC(total)}</div>
            </div>
          </div>
          <p className="sec-note">
            Every shot is re-framed to this shape — center crop by default. Export size updates with
            the canvas.
          </p>
        </div>

        <div className="sec">
          <div className="sec-title">On disk</div>
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">Clips</div>
              <div className="v">{project.assets.length}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Shots</div>
              <div className="v">{project.shots.length}</div>
            </div>
          </div>
          <div className="path-line" title={pathText}>
            {pathText}
          </div>
          {canReveal ? (
            <div className="btn-row">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void revealProjectFolder()}
              >
                Show folder
              </button>
            </div>
          ) : null}
        </div>

        <p className="sec-note">
          Select a shot or audio clip to trim, look or sound it. Every control here changes both the
          preview and the exported file; preview transitions and ducking are approximate.
        </p>
      </div>
    </>
  )
}

function applyLookValueDraft(
  draft: Project,
  shotId: string,
  key: LookKey,
  value: number,
  scope: 'shot' | 'all',
): void {
  const [minimum, maximum] = LOOK_RANGES[key]
  const nextValue = round3(clamp(value, minimum, maximum))
  const targets =
    scope === 'all' ? draft.shots : draft.shots.filter((candidate) => candidate.id === shotId)
  for (const shot of targets) {
    if (shot.look[key] === nextValue) continue
    const next = { ...shot.look, [key]: nextValue }
    const preset = presetMatches(next)
    shot.look = {
      preset,
      exposure: next.exposure,
      contrast: next.contrast,
      saturation: next.saturation,
      warmth: next.warmth,
      vignette: next.vignette,
    }
  }
}

function LookControls({ project, shot }: { project: Project; shot: Shot }) {
  const scope = useEditorStore((s) => s.lookScope)
  const setScope = useEditorStore((s) => s.setLookScope)
  const setLookPreset = useProjectStore((s) => s.setLookPreset)
  const setLookValue = useProjectStore((s) => s.setLookValue)
  const resetLook = useProjectStore((s) => s.resetLook)
  const beginGesture = useProjectStore((s) => s.beginGesture)
  const gestureEdit = useProjectStore((s) => s.gestureEdit)
  const endGesture = useProjectStore((s) => s.endGesture)
  const asset = project.assets.find((candidate) => candidate.id === shot.assetId)
  const spriteUrl =
    asset && asset.sprite.state === 'ready' ? mediaUrl(project.id, asset.id, 'sprite') : ''
  const fields: Array<{
    key: LookKey
    label: string
    min: number
    max: number
    step: number
    format: (value: number) => string
  }> = [
    {
      key: 'exposure',
      label: 'Exposure',
      min: LOOK_RANGES.exposure[0],
      max: LOOK_RANGES.exposure[1],
      step: 0.01,
      format: signedPct,
    },
    {
      key: 'contrast',
      label: 'Contrast',
      min: LOOK_RANGES.contrast[0],
      max: LOOK_RANGES.contrast[1],
      step: 0.01,
      format: signedPct,
    },
    {
      key: 'saturation',
      label: 'Saturation',
      min: LOOK_RANGES.saturation[0],
      max: LOOK_RANGES.saturation[1],
      step: 0.01,
      format: signedPct,
    },
    {
      key: 'warmth',
      label: 'Warmth',
      min: LOOK_RANGES.warmth[0],
      max: LOOK_RANGES.warmth[1],
      step: 0.01,
      format: signedPct,
    },
    {
      key: 'vignette',
      label: 'Vignette',
      min: LOOK_RANGES.vignette[0],
      max: LOOK_RANGES.vignette[1],
      step: 0.01,
      format: (value) => `${Math.round(value * 100)}%`,
    },
  ]

  return (
    <>
      <div className="sec">
        <div className="sec-title">
          Presets{' '}
          <button
            type="button"
            className="btn-quiet btn-sm"
            onClick={() => resetLook(shot.id, scope)}
          >
            Reset
          </button>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: button strip styled as a preset rail */}
        <div className="preset-strip" role="group" aria-label="Look presets">
          {LOOK_PRESETS.map((preset) => {
            const on = shot.look.preset === preset.name
            const thumbStyle: CSSProperties = spriteUrl
              ? {
                  backgroundImage: `url("${spriteUrl}")`,
                  backgroundSize: '1000% 100%',
                  backgroundPosition: '0% 50%',
                  backgroundRepeat: 'no-repeat',
                  filter: lookCssFilter(preset.values),
                }
              : {
                  background: 'linear-gradient(135deg,#8b6b4a,#d7b78d 48%,#3f4e63)',
                  filter: lookCssFilter(preset.values),
                }
            return (
              <button
                key={preset.name}
                type="button"
                className={`preset${on ? ' on' : ''}`}
                aria-pressed={on}
                title={preset.name}
                onClick={() => setLookPreset(shot.id, preset.name, scope)}
              >
                <span className="preset-thumb" style={thumbStyle} />
                <span className="preset-name">{preset.name}</span>
              </button>
            )
          })}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: button group styled as a segmented control */}
        <div className="seg" role="group" aria-label="Apply look to">
          <button
            type="button"
            className={scope === 'shot' ? 'on' : ''}
            aria-pressed={scope === 'shot'}
            onClick={() => setScope('shot')}
          >
            This shot
          </button>
          <button
            type="button"
            className={scope === 'all' ? 'on' : ''}
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
          >
            All shots
          </button>
        </div>
      </div>
      <div className="sec">
        <div className="sec-title">Fine tune</div>
        {fields.map((field) => (
          <RangeControl
            key={field.key}
            label={field.label}
            value={shot.look[field.key]}
            min={field.min}
            max={field.max}
            step={field.step}
            display={field.format(shot.look[field.key])}
            onChange={(value) => setLookValue(shot.id, field.key, value, scope)}
            onGestureStart={() => beginGesture(`Look: ${field.label}`)}
            onGesture={(value) => {
              gestureEdit((draft) => applyLookValueDraft(draft, shot.id, field.key, value, scope))
            }}
            onGestureEnd={endGesture}
          />
        ))}
        <p className="sec-note">
          Applying to <strong>{scope === 'all' ? 'all shots' : 'this shot'}</strong>. Current look:{' '}
          <strong>{shot.look.preset}</strong>. Hold <kbd>\</kbd> or the button above the frame to
          see the original.
        </p>
      </div>
    </>
  )
}

function SoundControls({ project, showOriginal }: { project: Project; showOriginal: boolean }) {
  const setOriginalVolume = useProjectStore((s) => s.setOriginalVolume)
  const setDucking = useProjectStore((s) => s.setDucking)
  const setNormalize = useProjectStore((s) => s.setNormalize)
  const beginGesture = useProjectStore((s) => s.beginGesture)
  const gestureEdit = useProjectStore((s) => s.gestureEdit)
  const endGesture = useProjectStore((s) => s.endGesture)

  return (
    <>
      {showOriginal ? (
        <div className="sec">
          <div className="sec-title">This shot</div>
          <RangeControl
            label="Original volume"
            value={project.sound.originalVolume}
            display={`${Math.round(project.sound.originalVolume * 100)}%`}
            onChange={setOriginalVolume}
            onGestureStart={() => beginGesture('Original volume')}
            onGesture={(value) => {
              gestureEdit((draft) => {
                draft.sound.originalVolume = round3(clamp(value, 0, 1))
              })
            }}
            onGestureEnd={endGesture}
          />
        </div>
      ) : null}
      <div className="sec">
        <label className="check">
          <input
            type="checkbox"
            checked={project.sound.ducking}
            onChange={(event) => setDucking(event.target.checked)}
          />
          <span>
            Lower music under voices
            <small>Music dips by a fixed 40% in preview while an unmuted source clip plays.</small>
          </span>
        </label>
        <label className="check" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={project.sound.normalize}
            onChange={(event) => setNormalize(event.target.checked)}
          />
          <span>
            Match loudness
            <small>Turns every part up or down to the same comfortable level.</small>
          </span>
        </label>
        <p className="sec-note">
          Ducking applies to music clips; the exported file uses real sidechain compression.
        </p>
      </div>
    </>
  )
}

function ShotInspector({ project, shot }: { project: Project; shot: Shot }) {
  const tab = useEditorStore((s) => s.inspectorTab)
  const setTab = useEditorStore((s) => s.setInspectorTab)
  const setSpeed = useProjectStore((s) => s.setSpeed)
  const setPitch = useProjectStore((s) => s.setPitch)
  const setShotFit = useProjectStore((s) => s.setShotFit)
  const placed = layout(project).shots[project.shots.findIndex((item) => item.id === shot.id)]
  const asset = project.assets.find((candidate) => candidate.id === shot.assetId)
  const index = project.shots.findIndex((item) => item.id === shot.id)
  const isImage = asset?.kind === 'image'
  const currentFit = shot.fit ?? 'cover'
  const hasSound = asset?.kind === 'video' && asset.hasAudio
  const tabs: Array<[InspectorTab, string]> = [
    ['trim', 'Trim'],
    ...(isImage ? [] : ([['speed', 'Speed']] as Array<[InspectorTab, string]>)),
    ['look', 'Look'],
    ...(hasSound ? ([['sound', 'Sound']] as Array<[InspectorTab, string]>) : []),
  ]
  const activeTab: InspectorTab = tabs.some(([id]) => id === tab) ? tab : 'trim'

  function handleRemove() {
    removeSelectedShot()
  }

  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">
          Shot {index + 1} of {project.shots.length}
        </div>
        <div className="insp-title" title={asset?.name ?? 'Missing clip'}>
          {asset?.name ?? 'Missing clip'}
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Shot settings">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={activeTab === id ? 'on' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="insp-body">
        {activeTab === 'trim' ? (
          <>
            <div className="sec">
              {isImage ? (
                <div className="trim-readout">
                  <div className="trim-cell">
                    <div className="k">Starts on timeline</div>
                    <div className="v">{fmtTC(shot.start)}</div>
                  </div>
                  <div className="trim-cell">
                    <div className="k">Length</div>
                    <div className="v">{fmtDur(placed?.duration ?? 0)}</div>
                  </div>
                  <div className="trim-cell">
                    <div className="k">Ends on timeline</div>
                    <div className="v">{fmtTC((placed?.start ?? 0) + (placed?.duration ?? 0))}</div>
                  </div>
                  <div className="trim-cell">
                    <div className="k">Fit</div>
                    <div className="v">{currentFit === 'contain' ? 'Letterbox' : 'Cover crop'}</div>
                  </div>
                </div>
              ) : (
                <div className="trim-readout">
                  <div className="trim-cell">
                    <div className="k">Starts at</div>
                    <div className="v">{fmtTC(shot.srcIn)}</div>
                  </div>
                  <div className="trim-cell">
                    <div className="k">Ends at</div>
                    <div className="v">{fmtTC(shot.srcOut)}</div>
                  </div>
                  <div className="trim-cell">
                    <div className="k">On the cut</div>
                    <div className="v">{fmtDur(placed?.duration ?? 0)}</div>
                  </div>
                  <div className="trim-cell">
                    <div className="k">Source</div>
                    <div className="v">{fmtDur(asset?.duration ?? 0)}</div>
                  </div>
                </div>
              )}
            </div>
            {isImage ? (
              <>
                <div className="sec">
                  <div className="sec-title">Picture fit</div>
                  {/* biome-ignore lint/a11y/useSemanticElements: button group styled as a segmented control */}
                  <div className="seg" role="group" aria-label="Still picture fit">
                    <button
                      type="button"
                      className={currentFit === 'cover' ? 'on' : ''}
                      aria-pressed={currentFit === 'cover'}
                      onClick={() => setShotFit(shot.id, 'cover')}
                    >
                      Fill · crop
                    </button>
                    <button
                      type="button"
                      className={currentFit === 'contain' ? 'on' : ''}
                      aria-pressed={currentFit === 'contain'}
                      onClick={() => setShotFit(shot.id, 'contain')}
                    >
                      Fit · letterbox
                    </button>
                  </div>
                  <p className="sec-note">
                    Fill crops the overflow to cover the canvas. Fit shows the whole image with
                    black bars where it doesn’t match.
                  </p>
                </div>
                <p className="sec-note">
                  Drag either edge on the timeline to make the still shorter or longer. Stills have
                  no speed or sound.
                </p>
              </>
            ) : (
              <div className="sec">
                <div className="sec-title">Trim at the playhead</div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => trimSelectedAt('in')}
                    aria-keyshortcuts="I"
                  >
                    Start here
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => trimSelectedAt('out')}
                    aria-keyshortcuts="O"
                  >
                    End here
                  </button>
                </div>
                <p className="sec-note">
                  Or drag either edge of the shot on the timeline. <kbd>I</kbd> and <kbd>O</kbd> do
                  the same from the keyboard.
                </p>
              </div>
            )}
            <div className="sec">
              <div className="sec-title">Cut it in two</div>
              <button type="button" className="btn-secondary btn-block" onClick={splitAtPlayhead}>
                Split at playhead <kbd>S</kbd>
              </button>
            </div>
            <div className="sec">
              <button type="button" className="btn-danger btn-block" onClick={handleRemove}>
                Remove shot
              </button>
            </div>
          </>
        ) : null}

        {activeTab === 'speed' && !isImage ? (
          <>
            <p className="sec-sentence">
              Speed makes the shot shorter or longer — the cut, and its sound, follow.
            </p>
            <div className="sec">
              <div className="sec-title">Speed</div>
              {/* biome-ignore lint/a11y/useSemanticElements: button group styled as a segmented control */}
              <div className="seg" role="group" aria-label="Speed presets">
                {[0.5, 1, 1.5, 2].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={Math.abs(shot.speed - value) < 0.001 ? 'on' : ''}
                    onClick={() => setSpeed(shot.id, value)}
                  >
                    {value}×
                  </button>
                ))}
              </div>
            </div>
            <div className="sec">
              <SpeedSlider shot={shot} />
              <label className="check" style={{ marginTop: 10 }}>
                <input
                  type="checkbox"
                  checked={shot.pitch}
                  onChange={(event) => setPitch(shot.id, event.target.checked)}
                />
                <span>
                  Keep the sound natural
                  <small>Pitch-corrected audio — best for people talking.</small>
                </span>
              </label>
            </div>
          </>
        ) : null}

        {activeTab === 'look' ? <LookControls project={project} shot={shot} /> : null}

        {activeTab === 'sound' && hasSound ? (
          <SoundControls project={project} showOriginal />
        ) : null}
      </div>
    </>
  )
}

const STATE_LABELS: Record<string, string> = {
  ready: 'ready',
  building: 'building…',
  pending: 'queued',
  failed: 'failed',
}

function AssetInspector({ project, asset }: { project: Project; asset: Asset }) {
  const uploading = useEditorStore((s) => s.uploadingName !== null)
  const [busy, setBusy] = useState(false)

  const kindLabel =
    asset.kind === 'video' ? 'Video clip' : asset.kind === 'audio' ? 'Audio clip' : 'Image'
  const jobs: Array<{ label: string; state: string }> = []
  if (asset.proxy.state !== 'none') jobs.push({ label: 'Preview proxy', state: asset.proxy.state })
  if (asset.sprite.state !== 'none') jobs.push({ label: 'Filmstrip', state: asset.sprite.state })
  if (asset.waveform.state !== 'none') jobs.push({ label: 'Waveform', state: asset.waveform.state })

  function addToCut() {
    const store = useProjectStore.getState()
    if (asset.kind === 'video') {
      const added = store.addShot(asset)
      pushToast(
        added ? `${asset.name} added to the cut` : 'That clip is too short to add (under 0.3 s).',
      )
    } else if (asset.kind === 'audio') {
      const added = store.setMusic(asset)
      pushToast(
        added ? `${asset.name} added as the music bed` : 'That audio clip could not be added.',
      )
    } else if (asset.kind === 'image') {
      store.addShot(asset)
      pushToast(`${asset.name} added as a still`)
    }
  }

  async function handleRemove() {
    setBusy(true)
    const removed = await removeAssetById(asset.id)
    if (!removed) setBusy(false)
  }

  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">{kindLabel}</div>
        <div className="insp-title" title={asset.name}>
          {asset.name}
        </div>
      </div>
      <div className="insp-body">
        {asset.kind === 'video' && asset.sprite.state === 'ready' ? (
          <div
            className="asset-poster"
            style={{
              backgroundImage: `url("${mediaUrl(project.id, asset.id, 'sprite')}")`,
            }}
          />
        ) : null}
        {asset.kind === 'image' ? (
          <div className="asset-poster">
            <img src={mediaUrl(project.id, asset.id, 'file')} alt="" />
          </div>
        ) : null}
        {asset.kind === 'audio' ? (
          <div className="asset-wave">
            <Waveform projectId={project.id} assetId={asset.id} />
          </div>
        ) : null}

        <div className="sec">
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">Length</div>
              <div className="v">{asset.duration > 0 ? fmtTC(asset.duration) : 'Still'}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Size</div>
              <div className="v">{fmtBytes(asset.sizeBytes)}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Source</div>
              <div className="v">{asset.width > 0 ? `${asset.width}×${asset.height}` : '—'}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Frame rate</div>
              <div className="v">{asset.fps > 0 ? `${asset.fps} fps` : '—'}</div>
            </div>
          </div>
        </div>

        {jobs.length > 0 ? (
          <div className="sec">
            <div className="sec-title">Previews</div>
            {jobs.map((job) => (
              <div className="state-row" key={job.label}>
                <span>{job.label}</span>
                <span className={`state-chip ${job.state}`}>
                  {STATE_LABELS[job.state] ?? job.state}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="sec">
          <div className="sec-title">On disk</div>
          <div className="path-line">{asset.file}</div>
        </div>

        <div className="sec">
          <button
            type="button"
            className="btn-secondary btn-block"
            onClick={addToCut}
            disabled={uploading}
          >
            {asset.kind === 'video'
              ? 'Add to cut'
              : asset.kind === 'audio'
                ? 'Use as music bed'
                : 'Add still to cut'}
          </button>
        </div>

        <div className="sec">
          <button
            type="button"
            className="btn-danger btn-block"
            onClick={() => void handleRemove()}
            disabled={busy || uploading}
          >
            {busy ? 'Removing…' : 'Remove clip'}
          </button>
          <p className="sec-note">
            Unused clips can be removed. Once a clip is in the cut, remove its shots or audio clips
            first.
          </p>
        </div>
      </div>
    </>
  )
}

function AudioClipInspector({ project, clip }: { project: Project; clip: AudioClip }) {
  const select = useEditorStore((s) => s.select)
  const setAudioClipVolume = useProjectStore((s) => s.setAudioClipVolume)
  const setAudioClipMuted = useProjectStore((s) => s.setAudioClipMuted)
  const unlinkAudioClip = useProjectStore((s) => s.unlinkAudioClip)
  const removeAudioClip = useProjectStore((s) => s.removeAudioClip)
  const beginGesture = useProjectStore((s) => s.beginGesture)
  const gestureEdit = useProjectStore((s) => s.gestureEdit)
  const endGesture = useProjectStore((s) => s.endGesture)
  const undo = useProjectStore((s) => s.undo)
  const asset = project.assets.find((candidate) => candidate.id === clip.assetId)
  const timeline = layout(project)
  const placed = timeline.audio[project.audioClips.findIndex((item) => item.id === clip.id)]
  const linkedIndex = clip.linkedShotId
    ? project.shots.findIndex((shot) => shot.id === clip.linkedShotId)
    : -1
  const isMusic = clip.role === 'music'
  const source = project.assets.find((candidate) => candidate.id === clip.assetId)

  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">{isMusic ? 'Music clip' : 'Source audio'}</div>
        <div className="insp-title" title={asset?.name}>
          {asset?.name ?? 'Missing audio'}
        </div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">Starts</div>
              <div className="v">{fmtTC(clip.start)}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Length</div>
              <div className="v">{fmtTC(Math.max(0, (clip.srcOut - clip.srcIn) / clip.speed))}</div>
            </div>
          </div>
          <p className="sec-note">
            {placed
              ? `On the audio track from ${fmtTC(placed.start)} to ${fmtTC(placed.end)}.`
              : ''}
            {!isMusic && linkedIndex >= 0
              ? ` Following shot ${linkedIndex + 1}.`
              : !isMusic
                ? ' Unlinked — it stays where you put it.'
                : ' On the music track, independent of the cut.'}
          </p>
        </div>
        <div className="sec">
          <RangeControl
            label="Clip volume"
            value={clip.volume}
            display={`${Math.round(clip.volume * 100)}%`}
            disabled={clip.muted}
            onChange={(value) => setAudioClipVolume(clip.id, value)}
            onGestureStart={() => beginGesture('Clip volume')}
            onGesture={(value) => {
              gestureEdit((draft) => {
                const target = draft.audioClips.find((item) => item.id === clip.id)
                if (target) target.volume = round3(clamp(value, 0, 1))
              })
            }}
            onGestureEnd={endGesture}
          />
          <label className="check" style={{ marginTop: 10 }}>
            <input
              type="checkbox"
              checked={clip.muted}
              onChange={(event) => setAudioClipMuted(clip.id, event.target.checked)}
            />
            <span>
              Mute this clip
              <small>The clip stays in place and exports as silence.</small>
            </span>
          </label>
          {isMusic ? (
            <p className="sec-note">
              Lower music under voices and loudness matching live in the project sound controls.
            </p>
          ) : source?.kind === 'video' ? (
            <p className="sec-note">
              The shot and its source audio move together until you unlink the audio.
            </p>
          ) : null}
        </div>
        {!isMusic && clip.linkedShotId ? (
          <div className="sec">
            <button
              type="button"
              className="btn-secondary btn-block"
              onClick={() => unlinkAudioClip(clip.id)}
            >
              Unlink audio
            </button>
            <p className="sec-note">
              Unlink first to remove this audio without deleting its video — deleting the video
              removes the linked pair.
            </p>
          </div>
        ) : null}
        {!isMusic && clip.linkedShotId ? null : (
          <div className="sec">
            <button
              type="button"
              className="btn-danger btn-block"
              onClick={() => {
                if (!removeAudioClip(clip.id)) return
                select(null)
                pushToast(isMusic ? 'Music clip removed' : 'Audio clip removed', {
                  actionLabel: 'Undo',
                  onAction: () => undo(),
                })
              }}
            >
              {isMusic ? 'Remove music clip' : 'Remove audio clip'}
            </button>
          </div>
        )}
      </div>
    </>
  )
}
function TextInspector({ project }: { project: Project }) {
  const text = project.text
  const select = useEditorStore((s) => s.select)
  const removeText = useProjectStore((s) => s.removeText)
  const setTextStyle = useProjectStore((s) => s.setTextStyle)
  const setTextSize = useProjectStore((s) => s.setTextSize)
  const setTextColor = useProjectStore((s) => s.setTextColor)
  const beginGesture = useProjectStore((s) => s.beginGesture)
  const gestureEdit = useProjectStore((s) => s.gestureEdit)
  const endGesture = useProjectStore((s) => s.endGesture)
  const undo = useProjectStore((s) => s.undo)
  if (!text) return null

  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">Text overlay</div>
        <div className="insp-title">{text.text || 'Text'}</div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="sec-title">Words</div>
          <textarea
            className="text-input"
            rows={2}
            maxLength={200}
            value={text.text}
            aria-label="Text content"
            onFocus={() => beginGesture('Edited text')}
            onBlur={endGesture}
            onChange={(event) => {
              const value = event.target.value.slice(0, 200)
              gestureEdit((draft) => {
                if (draft.text) draft.text.text = value
              })
            }}
          />
        </div>
        <div className="sec">
          <div className="sec-title">Style</div>
          {/* biome-ignore lint/a11y/useSemanticElements: button group styled as a segmented control */}
          <div className="seg" role="group" aria-label="Text style">
            {TEXT_STYLE_IDS.map((style) => (
              <button
                key={style}
                type="button"
                className={text.style === style ? 'on' : ''}
                aria-pressed={text.style === style}
                onClick={() => setTextStyle(style)}
              >
                {style}
              </button>
            ))}
          </div>
        </div>
        <div className="sec">
          <RangeControl
            label="Size"
            value={text.size}
            min={10}
            max={200}
            step={1}
            display={`${text.size} px`}
            onChange={setTextSize}
            onGestureStart={() => beginGesture('Text size')}
            onGesture={(value) => {
              const next = Math.round(clamp(value, 10, 200))
              gestureEdit((draft) => {
                if (draft.text) draft.text.size = next
              })
            }}
            onGestureEnd={endGesture}
          />
          <div className="field" style={{ marginTop: 10 }}>
            <div className="field-top">
              <span className="field-label">Color</span>
              <span className="field-val">{text.color}</span>
            </div>
            <div className="swatches">
              {TEXT_COLORS.map((color) => {
                const on = text.color.toUpperCase() === color.toUpperCase()
                return (
                  <button
                    key={color}
                    type="button"
                    className={`swatch${on ? ' on' : ''}`}
                    style={{ background: color }}
                    aria-label={`Text color ${color}`}
                    aria-pressed={on}
                    onClick={() => setTextColor(color)}
                  />
                )
              })}
            </div>
          </div>
        </div>
        <div className="sec">
          <div className="sec-title">On screen</div>
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">From</div>
              <div className="v">{fmtTC(text.start)}</div>
            </div>
            <div className="trim-cell">
              <div className="k">To</div>
              <div className="v">{fmtTC(text.end)}</div>
            </div>
          </div>
          <p className="sec-note">
            Drag the words on the frame to place them — arrow keys nudge by 1% (Shift 5%). The T1
            block shows when they appear.
          </p>
        </div>
        <div className="sec">
          <button
            type="button"
            className="btn-danger btn-block"
            onClick={() => {
              removeText()
              select(null)
              pushToast('Text removed', { actionLabel: 'Undo', onAction: () => undo() })
            }}
          >
            Remove text
          </button>
        </div>
      </div>
    </>
  )
}

function CaptionRow({
  index,
  cue,
  onRemove,
}: {
  index: number
  cue: { start: number; end: number; text: string }
  onRemove: () => void
}) {
  const [draft, setDraft] = useState(cue.text)
  const focused = useRef(false)
  const select = useEditorStore((s) => s.select)
  const beginGesture = useProjectStore((s) => s.beginGesture)
  const gestureEdit = useProjectStore((s) => s.gestureEdit)
  const endGesture = useProjectStore((s) => s.endGesture)

  useEffect(() => {
    if (!focused.current) setDraft(cue.text)
  }, [cue.text])

  return (
    <div className="cue-row">
      <div className="cue-row-head">
        <span className="cue-time">
          {fmtTC(cue.start)} – {fmtTC(cue.end)}
        </span>
        <button
          type="button"
          className="cue-remove"
          aria-label={`Remove caption ${index + 1}`}
          title="Remove this caption line"
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      <input
        className="text-input"
        value={draft}
        maxLength={300}
        aria-label={`Caption ${index + 1}`}
        onFocus={() => {
          focused.current = true
          select({ kind: 'caption', cueIndex: index })
          beginGesture(`Edited caption ${index + 1}`)
        }}
        onBlur={() => {
          focused.current = false
          endGesture()
          if (!draft.trim()) setDraft(cue.text)
        }}
        onChange={(event) => {
          const value = event.target.value
          setDraft(value)
          if (!value.trim()) return
          gestureEdit((project) => {
            const target = project.captions?.cues[index]
            if (target) target.text = value.replace(/\s+/g, ' ').trim().slice(0, 300)
          })
        }}
      />
    </div>
  )
}

function CaptionsInspector({ project }: { project: Project }) {
  const captions = project.captions
  const select = useEditorStore((s) => s.select)
  const setCaptionStyle = useProjectStore((s) => s.setCaptionStyle)
  const removeCaptionCue = useProjectStore((s) => s.removeCaptionCue)
  const clearCaptions = useProjectStore((s) => s.clearCaptions)
  const undo = useProjectStore((s) => s.undo)
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  if (!captions) return null
  const style: TextStyleId = captions.style

  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">Captions</div>
        <div className="insp-title">Captions · {captions.cues.length} lines</div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="sec-title">Caption style</div>
          {/* biome-ignore lint/a11y/useSemanticElements: button grid styled as a caption style chooser */}
          <div className="cap-styles" role="group" aria-label="Caption styles">
            {TEXT_STYLE_IDS.map((id) => {
              const on = style === id
              return (
                <button
                  key={id}
                  type="button"
                  className={`preset${on ? ' on' : ''}`}
                  aria-pressed={on}
                  onClick={() => setCaptionStyle(id)}
                >
                  <span className="preset-thumb cap-prev" data-style={id}>
                    <span>Aa</span>
                  </span>
                  <span className="preset-name">{id}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="sec">
          <div className="sec-title">Lines</div>
          {captions.cues.length === 0 ? (
            <p className="sec-note">No lines yet — import an .srt or .vtt file below.</p>
          ) : (
            captions.cues.map((cue, index) => (
              <CaptionRow
                key={`${cue.start}-${cue.end}`}
                index={index}
                cue={cue}
                onRemove={() => {
                  const selection = useEditorStore.getState().selection
                  if (selection?.kind === 'caption') {
                    if (selection.cueIndex === index) select(null)
                    else if (selection.cueIndex > index) {
                      select({ kind: 'caption', cueIndex: selection.cueIndex - 1 })
                    }
                  }
                  removeCaptionCue(index)
                }}
              />
            ))
          )}
        </div>
        <div className="sec">
          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              {importing ? 'Importing…' : 'Import captions'}
            </button>
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={() => {
                clearCaptions()
                select(null)
                pushToast('Captions cleared', {
                  actionLabel: 'Undo',
                  onAction: () => undo(),
                })
              }}
            >
              Clear captions
            </button>
          </div>
          <input
            ref={fileRef}
            className="visually-hidden"
            type="file"
            accept=".srt,.vtt,text/vtt,application/x-subrip"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              setImporting(true)
              void importCaptionFile(file).finally(() => setImporting(false))
            }}
          />
          <p className="sec-note">
            SRT and VTT files are read on this computer and clamped to the cut.
          </p>
        </div>
      </div>
    </>
  )
}

export function Inspector() {
  const project = useProjectStore((s) => s.project)
  const selection = useEditorStore((s) => s.selection)
  if (!project) return null

  let body: ReactNode
  if (!selection) {
    body = <ProjectInspector project={project} />
  } else if (selection.kind === 'shot') {
    const shot = project.shots.find((item) => item.id === selection.id)
    body = shot ? (
      <ShotInspector project={project} shot={shot} />
    ) : (
      <ProjectInspector project={project} />
    )
  } else if (selection.kind === 'asset') {
    const asset = project.assets.find((item) => item.id === selection.id)
    body = asset ? (
      <AssetInspector project={project} asset={asset} />
    ) : (
      <ProjectInspector project={project} />
    )
  } else if (selection.kind === 'audio') {
    const clip = project.audioClips.find((item) => item.id === selection.id)
    body = clip ? (
      <AudioClipInspector project={project} clip={clip} />
    ) : (
      <ProjectInspector project={project} />
    )
  } else if (selection.kind === 'text') {
    body = project.text ? (
      <TextInspector project={project} />
    ) : (
      <ProjectInspector project={project} />
    )
  } else {
    body = project.captions ? (
      <CaptionsInspector project={project} />
    ) : (
      <ProjectInspector project={project} />
    )
  }

  return (
    <aside className="inspector" aria-label="Inspector">
      {body}
    </aside>
  )
}
