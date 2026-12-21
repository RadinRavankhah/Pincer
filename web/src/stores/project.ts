import {
  type Asset,
  layout,
  MIN_SHOT_SOURCE,
  makeLook,
  newId,
  type Project,
  type Shot,
} from '@roughcut/shared'
import { create } from 'zustand'
import { mergeAssetJobs, userContentFingerprint } from '../lib/sync'

export type SaveState = 'saved' | 'saving' | 'error'

export type SnapshotOutcome = 'adopted' | 'rebased' | 'conflict' | 'changed' | 'noop'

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
  load(project: Project, folder: string | null): void
  close(): void
  edit(mutate: (draft: Project) => void): void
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
    })
  },

  edit(mutate) {
    const current = get().project
    if (!current) return
    const draft = structuredClone(current)
    mutate(draft)
    set({ project: draft, dirty: true })
  },

  rename(name) {
    const trimmed = name.trim()
    if (!trimmed) return
    get().edit((draft) => {
      draft.name = trimmed.slice(0, 80)
    })
  },

  addShot(asset) {
    const shot = makeShot(asset)
    if (!shot) return false
    get().edit((draft) => {
      draft.shots.push(shot)
    })
    return true
  },

  removeShot(shotId) {
    get().edit((draft) => {
      const index = draft.shots.findIndex((shot) => shot.id === shotId)
      if (index === -1) return
      draft.shots.splice(index, 1)
      const first = draft.shots[0]
      if (first) first.transition = null
      const total = layout(draft).total
      if (total <= 0) {
        draft.text = null
        if (draft.captions) draft.captions.cues = []
        return
      }
      if (draft.text) {
        if (draft.text.start >= total - 1e-6) {
          draft.text = null
        } else {
          draft.text.end = Math.min(draft.text.end, total)
          if (draft.text.end - draft.text.start < 0.05) draft.text = null
        }
      }
      if (draft.captions) {
        draft.captions.cues = draft.captions.cues
          .map((cue) => ({ ...cue, end: Math.min(cue.end, total) }))
          .filter((cue) => cue.start < total - 1e-6 && cue.end > cue.start + 1e-6)
      }
    })
  },

  setMusic(asset) {
    if (asset.kind !== 'audio') return false
    get().edit((draft) => {
      draft.music = { assetId: asset.id, volume: 0.6 }
    })
    return true
  },

  clearMusic() {
    get().edit((draft) => {
      draft.music = null
    })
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
