import {
  type Asset,
  MIN_SHOT_SOURCE,
  makeLook,
  newId,
  type Project,
  removeShotFromProject,
  reorderShot as reorderShotOperation,
  type Shot,
  setShotSpeed,
  setShotTransition,
  shotAtTime,
  splitShotAt,
  type TransitionId,
  transitionDef,
  trimShotAt,
  trimShot as trimShotOperation,
} from '@roughcut/shared'
import { create } from 'zustand'
import { mergeAssetJobs, userContentFingerprint } from '../lib/sync'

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
  removeShot(shotId: string): void
  trimShot(shotId: string, edge: 'in' | 'out', sourceDelta: number): boolean
  trimAt(shotId: string, edge: 'in' | 'out', time: number): boolean
  splitAt(time: number): string | null
  reorderShot(shotId: string, targetIndex: number): boolean
  setSpeed(shotId: string, speed: number): boolean
  setPitch(shotId: string, pitch: boolean): boolean
  setTransition(shotId: string, transition: TransitionId | null): boolean
  setMusic(asset: Asset): boolean
  clearMusic(): void
  adoptServer(server: Project): void
  applySnapshot(server: Project, options?: { force?: boolean }): SnapshotOutcome
  markSaving(): void
  markSaved(rev: number, updatedAt: string, savedDoc: Project): void
  markError(message: string): void
  rebaseFromServer(server: Project): void
}

function makeShot(asset: Asset): Shot | null {
  if (asset.kind !== 'video') return null
  const duration = Math.round(asset.duration * 1000) / 1000
  if (!(duration >= MIN_SHOT_SOURCE)) return null
  return {
    id: newId('s'),
    assetId: asset.id,
    srcIn: 0,
    srcOut: duration,
    speed: 1,
    pitch: true,
    look: { preset: 'Original', ...makeLook('Original') },
    transition: null,
  }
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
    const shot = makeShot(asset)
    if (!shot) return false
    get().edit((draft) => {
      draft.shots.push(shot)
    }, `Added ${asset.name}`)
    return true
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

  reorderShot(shotId, targetIndex) {
    let changed = false
    get().edit((draft) => {
      changed = reorderShotOperation(draft, shotId, targetIndex)
    }, 'Reordered shots')
    return changed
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
        const shot = draft.shots.find((candidate) => candidate.id === shotId)
        if (!shot || shot.pitch === pitch) return
        shot.pitch = pitch
        changed = true
      },
      pitch ? 'Kept audio pitch' : 'Changed audio pitch',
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
    get().edit((draft) => {
      draft.music = { assetId: asset.id, volume: 0.6 }
    }, 'Added music')
    return true
  },

  clearMusic() {
    get().edit((draft) => {
      draft.music = null
    }, 'Removed music')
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
