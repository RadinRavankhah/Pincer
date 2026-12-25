import {
  type Asset,
  addMusicClipToProject,
  addShotToProject,
  addSourceAudioClipToProject,
  type CaptionCue,
  type CloseGapResult,
  clamp,
  closeGapBeforeShot as closeGapBeforeShotOperation,
  type ExportPresetId,
  exportPreset,
  LOOK_PRESETS,
  LOOK_RANGES,
  type LookValues,
  layout,
  makeLook,
  moveAudioClipTo,
  moveCaptionCue as moveCaptionCueOperation,
  moveShotTo,
  moveTextTo,
  muteAudioClip,
  newId,
  type Project,
  presetMatches,
  RATIO_IDS,
  type RatioId,
  removeAudioClipFromProject,
  removeShotFromProject,
  type Shot,
  type ShotFit,
  setAudioClipVolume as setAudioClipVolumeOperation,
  setShotFit as setShotFitOperation,
  setShotPitch,
  setShotSpeed,
  setShotTransition,
  shotAtTime,
  splitShotAt,
  TEXT_STYLE_IDS,
  type TextStyleId,
  type TransitionId,
  transitionDef,
  trimAudioClip as trimAudioClipOperation,
  trimCaptionCue as trimCaptionCueOperation,
  trimShotAt,
  trimShot as trimShotOperation,
  trimText as trimTextOperation,
  unlinkAudio as unlinkAudioOperation,
} from '@pincer/shared'
import { create } from 'zustand'
import { fitCuesToCut } from '../lib/captions'
import { mergeAssetJobs, userContentFingerprint } from '../lib/sync'

export type LookKey = keyof LookValues
export type LookScope = 'shot' | 'all'

export type SaveState = 'saved' | 'saving' | 'error'

export type SnapshotOutcome = 'adopted' | 'rebased' | 'conflict' | 'changed' | 'noop'

export interface HistoryEntry {
  project: Project
  label: string
  at: number
}

interface GestureState {
  before: Project
  beforeLabel: string
  label: string
}

interface ProjectStoreState {
  project: Project | null
  rev: number
  updatedAt: string
  folder: string | null
  dirty: boolean
  saveState: SaveState
  savedAt: number | null
  saveError: string | null
  /** Fingerprint of the last server doc we know about (for conflict detection). */
  baseFp: string
  past: HistoryEntry[]
  future: HistoryEntry[]
  currentLabel: string
  gesture: GestureState | null
  load(project: Project, folder: string | null): void
  close(): void
  edit(mutate: (draft: Project) => void, label?: string): void
  undo(): void
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
  historyItems(): HistoryEntry[]
  jumpToHistory(index: number): void
  beginGesture(label: string): void
  gestureEdit(mutate: (draft: Project) => void): void
  endGesture(): void
  rename(name: string): void
  addShot(asset: Asset): boolean
  addShotAt(asset: Asset, start: number): boolean
  addAudioAt(asset: Asset, start: number): boolean
  removeShot(shotId: string): void
  trimShot(shotId: string, edge: 'in' | 'out', sourceDelta: number): boolean
  trimAt(shotId: string, edge: 'in' | 'out', time: number): boolean
  splitAt(time: number): string | null
  moveShot(shotId: string, start: number): boolean
  closeGapBeforeShot(shotId: string): CloseGapResult
  moveAudioClip(audioClipId: string, start: number): boolean
  trimAudioClip(audioClipId: string, edge: 'in' | 'out', delta: number): boolean
  removeAudioClip(audioClipId: string): boolean
  setSpeed(shotId: string, speed: number): boolean
  setPitch(shotId: string, pitch: boolean): boolean
  setShotFit(shotId: string, fit: ShotFit): boolean
  setTransition(shotId: string, transition: TransitionId | null): boolean
  setMusic(asset: Asset): boolean
  clearMusic(): void
  setAudioClipVolume(audioClipId: string, volume: number): boolean
  setAudioClipMuted(audioClipId: string, muted: boolean): boolean
  unlinkAudioClip(audioClipId: string): boolean
  setRatio(ratio: RatioId): boolean
  setLookPreset(shotId: string, preset: string, scope: LookScope): boolean
  setLookValue(shotId: string, key: LookKey, value: number, scope: LookScope): boolean
  resetLook(shotId: string, scope: LookScope): boolean
  setOriginalVolume(volume: number): boolean
  setDucking(enabled: boolean): boolean
  setNormalize(enabled: boolean): boolean
  addText(time: number): boolean
  setTextContent(text: string): boolean
  setTextStyle(style: TextStyleId): boolean
  setTextSize(size: number): boolean
  setTextColor(color: string): boolean
  setTextPosition(x: number, y: number): boolean
  removeText(): boolean
  moveText(start: number): boolean
  trimText(edge: 'in' | 'out', time: number): boolean
  moveCaptionCue(index: number, start: number): boolean
  trimCaptionCue(index: number, edge: 'in' | 'out', time: number): boolean
  importCaptions(cues: readonly CaptionCue[], style?: TextStyleId): boolean
  setCaptionStyle(style: TextStyleId): boolean
  setCaptionText(index: number, text: string): boolean
  removeCaptionCue(index: number): boolean
  clearCaptions(): boolean
  setExportPreset(presetId: ExportPresetId): boolean
  adoptServer(server: Project): void
  applySnapshot(server: Project, options?: { force?: boolean }): SnapshotOutcome
  markSaving(): void
  markSaved(rev: number, updatedAt: string, savedDoc: Project): void
  markError(message: string): void
  rebaseFromServer(server: Project): void
}

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  project: null,
  rev: 0,
  updatedAt: '',
  folder: null,
  dirty: false,
  saveState: 'saved',
  savedAt: null,
  saveError: null,
  baseFp: '',
  past: [],
  future: [],
  currentLabel: 'Opened project',
  gesture: null,

  load(project, folder) {
    set({
      project,
      rev: project.rev,
      updatedAt: project.updatedAt,
      folder,
      dirty: false,
      saveState: 'saved',
      savedAt: Date.now(),
      saveError: null,
      baseFp: userContentFingerprint(project),
      past: [],
      future: [],
      currentLabel: 'Opened project',
      gesture: null,
    })
  },

  close() {
    set({
      project: null,
      rev: 0,
      updatedAt: '',
      folder: null,
      dirty: false,
      saveState: 'saved',
      savedAt: null,
      saveError: null,
      baseFp: '',
      past: [],
      future: [],
      currentLabel: 'Opened project',
      gesture: null,
    })
  },

  edit(mutate, label = 'Edited project') {
    const current = get().project
    if (!current) return
    const draft = structuredClone(current)
    mutate(draft)
    if (userContentFingerprint(draft) === userContentFingerprint(current)) return
    const state = get()
    const previous: HistoryEntry = { project: current, label: state.currentLabel, at: Date.now() }
    set({
      project: draft,
      dirty: true,
      past: [...state.past, previous].slice(-40),
      future: [],
      currentLabel: label,
    })
  },

  undo() {
    const state = get()
    const previous = state.past[state.past.length - 1]
    if (!state.project || !previous) return
    const current: HistoryEntry = {
      project: state.project,
      label: state.currentLabel,
      at: Date.now(),
    }
    set({
      project: previous.project,
      currentLabel: previous.label,
      past: state.past.slice(0, -1),
      future: [...state.future, current].slice(-40),
      dirty: true,
    })
  },

  redo() {
    const state = get()
    const next = state.future[state.future.length - 1]
    if (!state.project || !next) return
    const current: HistoryEntry = {
      project: state.project,
      label: state.currentLabel,
      at: Date.now(),
    }
    set({
      project: next.project,
      currentLabel: next.label,
      past: [...state.past, current].slice(-40),
      future: state.future.slice(0, -1),
      dirty: true,
    })
  },

  canUndo() {
    return get().past.length > 0
  },

  canRedo() {
    return get().future.length > 0
  },

  historyItems() {
    const state = get()
    if (!state.project) return []
    return [
      ...state.past,
      { project: state.project, label: state.currentLabel, at: Date.now() },
      ...state.future.slice().reverse(),
    ]
  },

  jumpToHistory(index) {
    const state = get()
    const items = state.historyItems()
    const target = items[index]
    if (!state.project || !target || index === state.past.length) return
    set({
      project: target.project,
      currentLabel: target.label,
      past: items.slice(0, index).slice(-40),
      future: items.slice(index + 1).reverse(),
      dirty: true,
    })
  },

  beginGesture(label) {
    const current = get().project
    if (!current) return
    set({ gesture: { before: current, beforeLabel: get().currentLabel, label } })
  },

  gestureEdit(mutate) {
    const state = get()
    if (!state.project || !state.gesture) return
    const draft = structuredClone(state.project)
    mutate(draft)
    if (userContentFingerprint(draft) === userContentFingerprint(state.project)) return
    set({ project: draft, dirty: true })
  },

  endGesture() {
    const state = get()
    const gesture = state.gesture
    if (!gesture) return
    if (
      !state.project ||
      userContentFingerprint(state.project) === userContentFingerprint(gesture.before)
    ) {
      set({ gesture: null })
      return
    }
    const previous: HistoryEntry = {
      project: gesture.before,
      label: gesture.beforeLabel,
      at: Date.now(),
    }
    set({
      gesture: null,
      past: [...state.past, previous].slice(-40),
      future: [],
      currentLabel: gesture.label,
      dirty: true,
    })
  },

  rename(name) {
    const trimmed = name.trim()
    if (!trimmed) return
    get().edit((draft) => {
      draft.name = trimmed.slice(0, 80)
    }, 'Renamed project')
  },

  addShot(asset) {
    let created = false
    get().edit((draft) => {
      created = Boolean(addShotToProject(draft, asset))
    }, `Added ${asset.name}`)
    return created
  },

  addShotAt(asset, start) {
    let created = false
    get().edit((draft) => {
      created = Boolean(addShotToProject(draft, asset, { start }))
    }, `Added ${asset.name} to the cut`)
    return created
  },

  addAudioAt(asset, start) {
    let created = false
    get().edit(
      (draft) => {
        if (asset.kind === 'audio') {
          created = Boolean(addMusicClipToProject(draft, asset, { start }))
        } else if (asset.kind === 'video' && asset.hasAudio) {
          created = Boolean(addSourceAudioClipToProject(draft, asset, { start }))
        }
      },
      `Added ${asset.name} at ${start.toFixed(1)} s`,
    )
    return created
  },

  removeShot(shotId) {
    get().edit((draft) => {
      removeShotFromProject(draft, shotId)
    }, 'Removed shot')
  },

  trimShot(shotId, edge, sourceDelta) {
    let changed = false
    get().edit((draft) => {
      changed = trimShotOperation(draft, shotId, edge, sourceDelta)
    }, 'Trimmed a shot')
    return changed
  },

  trimAt(shotId, edge, time) {
    let changed = false
    get().edit(
      (draft) => {
        changed = trimShotAt(draft, shotId, edge, time)
      },
      edge === 'in' ? 'Trimmed start' : 'Trimmed end',
    )
    return changed
  },

  splitAt(time) {
    const current = get().project
    const target = current ? shotAtTime(current, time) : null
    if (!target) return null
    let rightId: string | null = null
    get().edit((draft) => {
      rightId = splitShotAt(draft, target.shot.id, time)
    }, 'Split shot')
    return rightId
  },

  moveShot(shotId, start) {
    let changed = false
    get().edit((draft) => {
      changed = moveShotTo(draft, shotId, start)
    }, 'Moved shot')
    return changed
  },

  closeGapBeforeShot(shotId) {
    let result: CloseGapResult = { gap: 0, closed: false, blockedBy: null }
    get().edit((draft) => {
      result = closeGapBeforeShotOperation(draft, shotId)
    }, 'Closed gap')
    return result
  },

  moveAudioClip(audioClipId, start) {
    let changed = false
    get().edit((draft) => {
      changed = moveAudioClipTo(draft, audioClipId, start)
    }, 'Moved audio clip')
    return changed
  },

  trimAudioClip(audioClipId, edge, delta) {
    let changed = false
    get().edit((draft) => {
      changed = trimAudioClipOperation(draft, audioClipId, edge, delta)
    }, 'Trimmed audio clip')
    return changed
  },

  removeAudioClip(audioClipId) {
    let removed = false
    get().edit((draft) => {
      removed = removeAudioClipFromProject(draft, audioClipId)
    }, 'Removed audio clip')
    return removed
  },

  setSpeed(shotId, speed) {
    let changed = false
    get().edit((draft) => {
      changed = setShotSpeed(draft, shotId, speed)
    }, `Speed: ${speed}×`)
    return changed
  },

  setPitch(shotId, pitch) {
    let changed = false
    get().edit(
      (draft) => {
        changed = setShotPitch(draft, shotId, pitch)
      },
      pitch ? 'Kept audio pitch' : 'Changed audio pitch',
    )
    return changed
  },
  setShotFit(shotId, fit) {
    let changed = false
    get().edit(
      (draft) => {
        changed = setShotFitOperation(draft, shotId, fit)
      },
      fit === 'contain' ? 'Fit still with letterbox' : 'Fill still to cover',
    )
    return changed
  },

  setTransition(shotId, transition) {
    let changed = false
    get().edit(
      (draft) => {
        changed = setShotTransition(draft, shotId, transition)
      },
      transition ? `Transition: ${transitionDef(transition).label}` : 'Removed transition',
    )
    return changed
  },

  setMusic(asset) {
    if (asset.kind !== 'audio') return false
    const current = get().project
    if (!current) return false
    const total = layout(current).total
    let created = false
    get().edit((draft) => {
      const clip = addMusicClipToProject(draft, asset, {
        start: 0,
        duration: total > 0 ? Math.min(asset.duration, total) : undefined,
      })
      created = Boolean(clip)
    }, 'Added music')
    return created
  },

  clearMusic() {
    get().edit((draft) => {
      draft.audioClips = draft.audioClips.filter((clip) => clip.role !== 'music')
    }, 'Removed music')
  },

  setAudioClipVolume(audioClipId, volume) {
    let changed = false
    get().edit(
      (draft) => {
        changed = setAudioClipVolumeOperation(draft, audioClipId, volume)
      },
      `Clip volume: ${Math.round(clamp(volume, 0, 1) * 100)}%`,
    )
    return changed
  },

  setAudioClipMuted(audioClipId, muted) {
    let changed = false
    get().edit(
      (draft) => {
        changed = muteAudioClip(draft, audioClipId, muted)
      },
      muted ? 'Muted audio' : 'Unmuted audio',
    )
    return changed
  },

  unlinkAudioClip(audioClipId) {
    let changed = false
    get().edit((draft) => {
      changed = unlinkAudioOperation(draft, audioClipId)
    }, 'Unlinked audio')
    return changed
  },

  setExportPreset(presetId) {
    const current = get().project
    if (!current || current.export.presetId === presetId) return false
    let preset: ReturnType<typeof exportPreset>
    try {
      preset = exportPreset(presetId)
    } catch {
      return false
    }
    get().edit((draft) => {
      draft.export.presetId = preset.id
    }, `Export format: ${preset.title} · ${preset.sub}`)
    return true
  },

  setRatio(ratio) {
    const current = get().project
    if (!current || !RATIO_IDS.includes(ratio) || current.canvas.ratio === ratio) return false
    get().edit((draft) => {
      draft.canvas.ratio = ratio
      draft.canvas.ratioChanged = ratio !== '16:9'
    }, `Canvas: ${ratio}`)
    return true
  },

  setLookPreset(shotId, preset, scope) {
    const presetDef = LOOK_PRESETS.find((candidate) => candidate.name === preset)
    const current = get().project
    if (!presetDef || !current) return false
    let changed = false
    get().edit(
      (draft) => {
        const targets =
          scope === 'all' ? draft.shots : draft.shots.filter((shot) => shot.id === shotId)
        for (const shot of targets) {
          const next = { preset: presetDef.name, ...makeLook(presetDef.name) }
          if (JSON.stringify(shot.look) !== JSON.stringify(next)) {
            shot.look = next
            changed = true
          }
        }
      },
      scope === 'all' ? `Look: ${presetDef.name} (all shots)` : `Look: ${presetDef.name}`,
    )
    return changed
  },

  setLookValue(shotId, key, value, scope) {
    const current = get().project
    if (!current || !Number.isFinite(value)) return false
    const [minimum, maximum] = LOOK_RANGES[key]
    const nextValue = Math.round(clamp(value, minimum, maximum) * 1000) / 1000
    let changed = false
    const labels: Record<LookKey, string> = {
      exposure: 'Exposure',
      contrast: 'Contrast',
      saturation: 'Saturation',
      warmth: 'Warmth',
      vignette: 'Vignette',
    }
    get().edit(
      (draft) => {
        const targets =
          scope === 'all' ? draft.shots : draft.shots.filter((shot) => shot.id === shotId)
        for (const shot of targets) {
          if (shot.look[key] === nextValue) continue
          const next: LookValues = { ...shot.look, [key]: nextValue }
          const preset = presetMatches(next)
          shot.look = {
            preset,
            exposure: next.exposure,
            contrast: next.contrast,
            saturation: next.saturation,
            warmth: next.warmth,
            vignette: next.vignette,
          }
          changed = true
        }
      },
      scope === 'all' ? `Look: ${labels[key]} (all shots)` : `Look: ${labels[key]}`,
    )
    return changed
  },

  resetLook(shotId, scope) {
    return get().setLookPreset(shotId, 'Original', scope)
  },

  setOriginalVolume(volume) {
    if (!Number.isFinite(volume)) return false
    const next = Math.round(clamp(volume, 0, 1) * 1000) / 1000
    if (get().project?.sound.originalVolume === next) return false
    get().edit(
      (draft) => {
        draft.sound.originalVolume = next
      },
      `Original volume: ${Math.round(next * 100)}%`,
    )
    return true
  },

  setDucking(enabled) {
    const current = get().project
    if (!current || current.sound.ducking === enabled) return false
    get().edit(
      (draft) => {
        draft.sound.ducking = enabled
      },
      enabled ? 'Ducking on' : 'Ducking off',
    )
    return true
  },

  setNormalize(enabled) {
    const current = get().project
    if (!current || current.sound.normalize === enabled) return false
    get().edit(
      (draft) => {
        draft.sound.normalize = enabled
      },
      enabled ? 'Loudness match on' : 'Loudness match off',
    )
    return true
  },

  addText(time) {
    const current = get().project
    if (!current) return false
    const total = layout(current).total
    const start =
      total <= 0 ? 0 : Math.round(clamp(time, 0, Math.max(0, total - 0.5)) * 1000) / 1000
    const end = total <= 0 ? 5 : Math.floor(Math.min(total, start + 5) * 1000) / 1000
    get().edit((draft) => {
      draft.text = {
        text: 'Your words here',
        style: 'Clean',
        size: 46,
        color: '#F2ECDF',
        x: 0.5,
        y: 0.76,
        start,
        end: end > start ? end : Math.max(start + 0.3, total),
      }
    }, 'Added text overlay')
    return true
  },

  setTextContent(text) {
    const current = get().project
    if (!current?.text) return false
    const next = text.slice(0, 200)
    if (current.text.text === next) return false
    get().edit((draft) => {
      if (draft.text) draft.text.text = next
    }, 'Edited text')
    return true
  },

  setTextStyle(style) {
    const current = get().project
    if (!current?.text || !TEXT_STYLE_IDS.includes(style) || current.text.style === style) {
      return false
    }
    get().edit((draft) => {
      if (draft.text) draft.text.style = style
    }, `Text style: ${style}`)
    return true
  },

  setTextSize(size) {
    const current = get().project
    if (!current?.text || !Number.isFinite(size)) return false
    const next = Math.round(clamp(size, 10, 200))
    if (current.text.size === next) return false
    get().edit((draft) => {
      if (draft.text) draft.text.size = next
    }, `Text size: ${next}`)
    return true
  },

  setTextColor(color) {
    const current = get().project
    if (!current?.text || !/^#[0-9a-fA-F]{6}$/.test(color)) return false
    const next = color.toUpperCase()
    if (current.text.color === next) return false
    get().edit((draft) => {
      if (draft.text) draft.text.color = next
    }, 'Text color')
    return true
  },

  setTextPosition(x, y) {
    const current = get().project
    if (!current?.text || !Number.isFinite(x) || !Number.isFinite(y)) return false
    const nextX = Math.round(clamp(x, 0.08, 0.92) * 1000) / 1000
    const nextY = Math.round(clamp(y, 0.08, 0.92) * 1000) / 1000
    if (current.text.x === nextX && current.text.y === nextY) return false
    get().edit((draft) => {
      if (draft.text) {
        draft.text.x = nextX
        draft.text.y = nextY
      }
    }, 'Moved text overlay')
    return true
  },

  removeText() {
    if (!get().project?.text) return false
    get().edit((draft) => {
      draft.text = null
    }, 'Removed text overlay')
    return true
  },

  moveText(start) {
    let changed = false
    get().edit((draft) => {
      changed = moveTextTo(draft, start)
    }, 'Moved text overlay')
    return changed
  },

  trimText(edge, time) {
    let changed = false
    get().edit((draft) => {
      changed = trimTextOperation(draft, edge, time)
    }, 'Trimmed text overlay')
    return changed
  },

  moveCaptionCue(index, start) {
    let changed = false
    get().edit((draft) => {
      changed = moveCaptionCueOperation(draft, index, start)
    }, 'Moved caption')
    return changed
  },

  trimCaptionCue(index, edge, time) {
    let changed = false
    get().edit((draft) => {
      changed = trimCaptionCueOperation(draft, index, edge, time)
    }, 'Trimmed caption')
    return changed
  },

  importCaptions(cues, style) {
    const current = get().project
    if (!current) return false
    const total = layout(current).total
    const fitted = total > 0 ? fitCuesToCut(cues, total) : [...cues]
    if (fitted.length === 0) return false
    const nextStyle =
      style && TEXT_STYLE_IDS.includes(style) ? style : (current.captions?.style ?? 'Clean')
    const next = { style: nextStyle, cues: fitted }
    if (JSON.stringify(current.captions) === JSON.stringify(next)) return false
    get().edit((draft) => {
      draft.captions = next
    }, 'Imported captions')
    return true
  },

  setCaptionStyle(style) {
    const current = get().project
    if (!current?.captions || !TEXT_STYLE_IDS.includes(style) || current.captions.style === style) {
      return false
    }
    get().edit((draft) => {
      if (draft.captions) draft.captions.style = style
    }, `Caption style: ${style}`)
    return true
  },

  setCaptionText(index, text) {
    const current = get().project
    const cue = current?.captions?.cues[index]
    if (!cue) return false
    const next = text.replace(/\s+/g, ' ').trim().slice(0, 300)
    if (!next || cue.text === next) return false
    get().edit(
      (draft) => {
        const target = draft.captions?.cues[index]
        if (target) target.text = next
      },
      `Edited caption ${index + 1}`,
    )
    return true
  },

  removeCaptionCue(index) {
    const current = get().project
    if (!current?.captions?.cues[index]) return false
    get().edit((draft) => {
      if (!draft.captions) return
      draft.captions.cues.splice(index, 1)
      if (draft.captions.cues.length === 0) draft.captions = null
    }, 'Removed caption line')
    return true
  },

  clearCaptions() {
    if (!get().project?.captions) return false
    get().edit((draft) => {
      draft.captions = null
    }, 'Cleared captions')
    return true
  },

  adoptServer(server) {
    set({
      project: server,
      rev: server.rev,
      updatedAt: server.updatedAt,
      dirty: false,
      saveState: 'saved',
      saveError: null,
      baseFp: userContentFingerprint(server),
      savedAt: Date.now(),
      past: [],
      future: [],
      currentLabel: 'Opened project',
      gesture: null,
    })
  },

  applySnapshot(server, options = {}) {
    const state = get()
    if (!state.project || state.project.id !== server.id) return 'noop'
    const serverFp = userContentFingerprint(server)
    if (state.dirty) {
      // Only media-job fields changed on the server → rebase silently and keep local edits.
      if (serverFp === state.baseFp || serverFp === userContentFingerprint(state.project)) {
        const merged = mergeAssetJobs(server, state.project)
        set({ project: merged, rev: server.rev, updatedAt: server.updatedAt, baseFp: serverFp })
        return 'rebased'
      }
      get().adoptServer(server)
      return 'conflict'
    }
    const changed = serverFp !== state.baseFp
    if (options.force || changed || server.rev !== state.rev) {
      get().adoptServer(server)
      return changed ? 'changed' : 'adopted'
    }
    return 'noop'
  },

  markSaving() {
    set({ saveState: 'saving', saveError: null })
  },

  markSaved(rev, updatedAt, savedDoc) {
    const state = get()
    if (!state.project) return
    const sameDoc = state.project === savedDoc
    set({
      rev,
      updatedAt,
      baseFp: userContentFingerprint(savedDoc),
      saveState: 'saved',
      savedAt: Date.now(),
      saveError: null,
      dirty: sameDoc ? false : state.dirty,
    })
  },

  markError(message) {
    set({ saveState: 'error', saveError: message })
  },

  rebaseFromServer(server) {
    const state = get()
    if (!state.project) return
    set({
      project: mergeAssetJobs(server, state.project),
      rev: server.rev,
      updatedAt: server.updatedAt,
      baseFp: userContentFingerprint(server),
    })
  },
}))
