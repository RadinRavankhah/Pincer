import { create } from 'zustand'

export type InspectorTab = 'trim' | 'speed' | 'look' | 'sound'

export type Selection =
  | { kind: 'shot'; id: string }
  | { kind: 'asset'; id: string }
  | { kind: 'music' }
  | { kind: 'text' }
  | { kind: 'caption' }
  | null

interface EditorState {
  selection: Selection
  inspectorTab: InspectorTab
  zoom: number
  uploadingName: string | null
  uploadingIndex: number
  uploadingTotal: number
  select(selection: Selection): void
  setInspectorTab(tab: InspectorTab): void
  setZoom(zoom: number): void
  setUploading(state: { name: string | null; index?: number; total?: number }): void
  reset(): void
}

export const useEditorStore = create<EditorState>((set) => {
  const initial = {
    selection: null as Selection,
    inspectorTab: 'trim' as InspectorTab,
    zoom: 1,
    uploadingName: null as string | null,
    uploadingIndex: 0,
    uploadingTotal: 0,
  }
  return {
    ...initial,
    select(selection) {
      set({ selection })
    },
    setInspectorTab(inspectorTab) {
      set({ inspectorTab })
    },
    setZoom(zoom) {
      set({ zoom: Math.min(3, Math.max(1, zoom)) })
    },
    setUploading({ name, index = 0, total = 0 }) {
      set({ uploadingName: name, uploadingIndex: index, uploadingTotal: total })
    },
    reset() {
      set({ ...initial })
    },
  }
})
