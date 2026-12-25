import { create } from 'zustand'
import type { LookScope } from './project'

export type InspectorTab = 'trim' | 'speed' | 'look' | 'sound'

export type Selection =
  | { kind: 'shot'; id: string }
  | { kind: 'asset'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'text' }
  | { kind: 'caption'; cueIndex: number }
  | null

interface EditorState {
  selection: Selection
  inspectorTab: InspectorTab
  lookScope: LookScope
  /** Explicit pixels per second; null = auto (fit short cuts, readable scroll on long ones). */
  zoom: number | null
  playheadSec: number
  playing: boolean
  comparing: boolean
  exportOpen: boolean
  uploadingName: string | null
  uploadingIndex: number
  uploadingTotal: number
  select(selection: Selection): void
  setInspectorTab(tab: InspectorTab): void
  setLookScope(scope: LookScope): void
  setZoom(zoom: number | null): void
  setPlayhead(seconds: number): void
  setPlaying(playing: boolean): void
  setComparing(comparing: boolean): void
  setExportOpen(exportOpen: boolean): void
  setUploading(state: { name: string | null; index?: number; total?: number }): void
  reset(): void
}

export const useEditorStore = create<EditorState>((set, get) => {
  const initial = {
    selection: null as Selection,
    inspectorTab: 'trim' as InspectorTab,
    lookScope: 'shot' as LookScope,
    zoom: null as number | null,
    playheadSec: 0,
    playing: false,
    comparing: false,
    exportOpen: false,
    uploadingName: null as string | null,
    uploadingIndex: 0,
    uploadingTotal: 0,
  }
  return {
    ...initial,
    select(selection) {
      const previous = get().selection
      const changed = JSON.stringify(previous) !== JSON.stringify(selection)
      set(changed ? { selection, lookScope: 'shot' } : { selection })
    },
    setInspectorTab(inspectorTab) {
      set({ inspectorTab })
    },
    setLookScope(lookScope) {
      set({ lookScope })
    },
    setZoom(zoom) {
      set({ zoom: zoom === null ? null : Math.min(240, Math.max(1, zoom)) })
    },
    setPlayhead(seconds) {
      set({ playheadSec: Number.isFinite(seconds) ? Math.max(0, seconds) : 0 })
    },
    setPlaying(playing) {
      set({ playing })
    },
    setComparing(comparing) {
      set({ comparing })
    },
    setExportOpen(exportOpen) {
      set({ exportOpen })
    },
    setUploading({ name, index = 0, total = 0 }) {
      set({ uploadingName: name, uploadingIndex: index, uploadingTotal: total })
    },
    reset() {
      set({ ...initial })
    },
  }
})
