import { createEmptyProject, type Project } from '@pincer/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteSelected } from '../src/lib/editingCommands'
import { useEditorStore } from '../src/stores/editor'
import { useProjectStore } from '../src/stores/project'

function captionProject(): Project {
  const doc = createEmptyProject({
    id: 'p_delete',
    name: 'Delete test',
    now: '2026-01-01T00:00:00.000Z',
  })
  doc.captions = {
    style: 'Clean',
    cues: [
      { start: 0, end: 2, text: 'One' },
      { start: 3, end: 5, text: 'Two' },
    ],
  }
  return doc
}

beforeEach(() => {
  useProjectStore.getState().load(captionProject(), null)
  useEditorStore.getState().reset()
})

describe('deleteSelected caption cues', () => {
  it('deletes only the cue selected by index with one Undo entry', () => {
    useEditorStore.getState().select({ kind: 'caption', cueIndex: 1 })
    expect(deleteSelected()).toBe(true)
    expect(useProjectStore.getState().project?.captions?.cues).toEqual([
      { start: 0, end: 2, text: 'One' },
    ])
    expect(useProjectStore.getState().currentLabel).toBe('Removed caption line')
    expect(useProjectStore.getState().past).toHaveLength(1)
    expect(useEditorStore.getState().selection).toBeNull()
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.captions?.cues).toHaveLength(2)
  })

  it('clears captions when the last cue is deleted and ignores stale indexes', () => {
    useProjectStore.getState().removeCaptionCue(1)
    useEditorStore.getState().select({ kind: 'caption', cueIndex: 1 })
    expect(deleteSelected()).toBe(false)
    expect(useProjectStore.getState().project?.captions?.cues).toHaveLength(1)
    useEditorStore.getState().select({ kind: 'caption', cueIndex: 0 })
    expect(deleteSelected()).toBe(true)
    expect(useProjectStore.getState().project?.captions).toBeNull()
  })
})
