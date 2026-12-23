import {
  type Asset,
  fmtDur,
  fmtTC,
  frameSize,
  LOOK_PRESETS,
  layout,
  type Project,
  type Shot,
  setShotSpeed,
} from '@roughcut/shared'
import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../lib/api'
import { removeSelectedShot, splitAtPlayhead, trimSelectedAt } from '../lib/editingCommands'
import { fmtBytes, joinDisplayPath, prettyPath, signedPct } from '../lib/format'
import { removeAssetById, revealFolder } from '../lib/projectActions'
import { type InspectorTab, useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { pushToast } from '../stores/ui'
import { Waveform } from './Waveform'

function DisabledSlider({
  label,
  value,
  display,
  min = 0,
  max = 1,
  step = 0.01,
}: {
  label: string
  value: number
  display: string
  min?: number
  max?: number
  step?: number
}) {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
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
        disabled
        onChange={() => undefined}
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
          <p className="sec-note">Switching the canvas shape arrives in M7.</p>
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
          {canReveal && folder ? (
            <div className="btn-row">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void revealFolder(folder)}
              >
                Show folder
              </button>
            </div>
          ) : null}
        </div>

        <p className="sec-note">
          Trim, split, speed and transitions are live, and playback previews the cut. Looks, sound
          and text controls arrive in M7.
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
  const placed = layout(project).shots[project.shots.findIndex((item) => item.id === shot.id)]
  const asset = project.assets.find((candidate) => candidate.id === shot.assetId)
  const index = project.shots.findIndex((item) => item.id === shot.id)
  const tabs: Array<[InspectorTab, string]> = [
    ['trim', 'Trim'],
    ['speed', 'Speed'],
    ['look', 'Look'],
    ['sound', 'Sound'],
  ]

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
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="insp-body">
        {tab === 'trim' ? (
          <>
            <div className="sec">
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
            </div>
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

        {tab === 'speed' ? (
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

        {tab === 'look' ? (
          <>
            <div className="sec">
              <div className="sec-title">Preset</div>
              <div className="look-chip-row">
                {LOOK_PRESETS.map((preset) => (
                  <span
                    key={preset.name}
                    className={`look-chip${preset.name === shot.look.preset ? ' on' : ''}`}
                  >
                    {preset.name}
                  </span>
                ))}
              </div>
              <p className="sec-note">
                Look presets and fine-tuning arrive in M7. This shot is on{' '}
                <strong>{shot.look.preset}</strong>.
              </p>
            </div>
            <div className="sec">
              <div className="sec-title">Current grade</div>
              <div className="trim-readout">
                <div className="trim-cell">
                  <div className="k">Exposure</div>
                  <div className="v">{signedPct(shot.look.exposure)}</div>
                </div>
                <div className="trim-cell">
                  <div className="k">Contrast</div>
                  <div className="v">{signedPct(shot.look.contrast)}</div>
                </div>
                <div className="trim-cell">
                  <div className="k">Saturation</div>
                  <div className="v">{signedPct(shot.look.saturation)}</div>
                </div>
                <div className="trim-cell">
                  <div className="k">Warmth</div>
                  <div className="v">{signedPct(shot.look.warmth)}</div>
                </div>
                <div className="trim-cell">
                  <div className="k">Vignette</div>
                  <div className="v">{Math.round(shot.look.vignette * 100)}%</div>
                </div>
              </div>
            </div>
          </>
        ) : null}

        {tab === 'sound' ? (
          <>
            <div className="sec">
              <div className="sec-title">This shot</div>
              <DisabledSlider
                label="Original volume"
                value={project.sound.originalVolume}
                display={`${Math.round(project.sound.originalVolume * 100)}%`}
              />
            </div>
            <div className="sec">
              <div className="sec-title">Music</div>
              <DisabledSlider
                label="Music volume"
                value={project.music?.volume ?? 0}
                display={project.music ? `${Math.round(project.music.volume * 100)}%` : 'No music'}
              />
            </div>
            <div className="sec">
              <label className="check">
                <input type="checkbox" checked={project.sound.ducking} disabled readOnly />
                <span>
                  Lower music under voices
                  <small>The music dips on its own whenever someone is speaking.</small>
                </span>
              </label>
              <label className="check" style={{ marginTop: 12 }}>
                <input type="checkbox" checked={project.sound.normalize} disabled readOnly />
                <span>
                  Match loudness
                  <small>Turns every part up or down to the same comfortable level.</small>
                </span>
              </label>
              <p className="sec-note">
                Sound controls arrive in M7. Preview dips music by a fixed 40% while a shot with
                audio plays; export uses real sidechain ducking.
              </p>
            </div>
          </>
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
      store.setMusic(asset)
      pushToast(`${asset.name} added as the music bed`)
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

        {asset.kind === 'video' || asset.kind === 'audio' ? (
          <div className="sec">
            <button
              type="button"
              className="btn-secondary btn-block"
              onClick={addToCut}
              disabled={uploading}
            >
              {asset.kind === 'video' ? 'Add to cut' : 'Use as music bed'}
            </button>
          </div>
        ) : null}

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
            Unused clips can be removed. Once a clip is in the cut, remove its shots first.
          </p>
        </div>
      </div>
    </>
  )
}

function MusicInspector({ project }: { project: Project }) {
  const select = useEditorStore((s) => s.select)
  const clearMusic = useProjectStore((s) => s.clearMusic)
  if (!project.music) return null
  const asset = project.assets.find((candidate) => candidate.id === project.music?.assetId)
  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">Music bed</div>
        <div className="insp-title">{asset?.name ?? 'Missing audio'}</div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">Volume</div>
              <div className="v">{Math.round(project.music.volume * 100)}%</div>
            </div>
            <div className="trim-cell">
              <div className="k">Source</div>
              <div className="v">{asset ? fmtTC(asset.duration) : '—'}</div>
            </div>
          </div>
          <p className="sec-note">
            Music is trimmed to the length of your cut. Volume, ducking and fades arrive in M7.
          </p>
        </div>
        <div className="sec">
          <button
            type="button"
            className="btn-danger btn-block"
            onClick={() => {
              clearMusic()
              select(null)
              pushToast('Music removed')
            }}
          >
            Remove music
          </button>
        </div>
      </div>
    </>
  )
}

function TextInspector({ project }: { project: Project }) {
  if (!project.text) return null
  const text = project.text
  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">Text overlay</div>
        <div className="insp-title">{text.text || 'Text'}</div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">From</div>
              <div className="v">{fmtTC(text.start)}</div>
            </div>
            <div className="trim-cell">
              <div className="k">To</div>
              <div className="v">{fmtTC(text.end)}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Style</div>
              <div className="v">{text.style}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Size</div>
              <div className="v">{text.size}</div>
            </div>
          </div>
          <p className="sec-note">Text editing and dragging on the frame arrive in M7.</p>
        </div>
      </div>
    </>
  )
}

function CaptionsInspector({ project }: { project: Project }) {
  if (!project.captions) return null
  const captions = project.captions
  return (
    <>
      <div className="insp-head">
        <div className="insp-eyebrow">Captions</div>
        <div className="insp-title">Captions · {captions.cues.length} lines</div>
      </div>
      <div className="insp-body">
        <div className="sec">
          <div className="trim-readout">
            <div className="trim-cell">
              <div className="k">Style</div>
              <div className="v">{captions.style}</div>
            </div>
            <div className="trim-cell">
              <div className="k">Lines</div>
              <div className="v">{captions.cues.length}</div>
            </div>
          </div>
          <p className="sec-note">Editing cues and importing SRT or VTT files arrive in M7.</p>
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
  } else if (selection.kind === 'music') {
    body = project.music ? (
      <MusicInspector project={project} />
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
