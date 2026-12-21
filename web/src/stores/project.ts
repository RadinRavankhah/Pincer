import {
  type Asset,
  MIN_SHOT_SOURCE,
  makeLook,
  newId,
  type Project,
  removeShotFromProject,
  type Shot,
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
  load(project: Project, folder: string | null): void
  close(): void
  edit(mutate: (draft: Project) => void, label?: string): void
  undo(): void
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
  historyItems(): HistoryEntry[]
  jumpToHistory(index: number): void
  rename(name: string): void
  addShot(asset: Asset): boolean
  removeShot(shotId: string): void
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
