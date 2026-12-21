import { createEmptyProject, makeLook, type Project } from '@roughcut/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../src/stores/project'

function project(name = 'History test'): Project {
  const doc = createEmptyProject({ id: 'p_history', name, now: '2026-01-01T00:00:00.000Z' })
  doc.assets = [
    {
      id: 'a_1',
      kind: 'video',
      name: 'coast.mp4',
      file: 'media/coast.mp4',
      sizeBytes: 100,
      duration: 4,
      width: 1280,
      height: 720,
      fps: 30,
      hasAudio: true,
      proxy: { state: 'ready', file: '.cache/proxies/a_1.mp4' },
      sprite: { state: 'ready', cols: 10, rows: 1, file: '.cache/sprites/a_1.jpg' },
      waveform: { state: 'none' },
    },
  ]
  doc.shots = [
    {
      id: 's_1',
      assetId: 'a_1',
      srcIn: 0,
      srcOut: 4,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    },
  ]
  return doc
}

beforeEach(() => {
  useProjectStore.getState().load(project(), '/projects/history-test')
})

describe('project history', () => {
  it('undoes and redoes labelled edits without changing the server revision', () => {
    const store = useProjectStore.getState()
    expect(store.past).toEqual([])
    expect(store.future).toEqual([])
    expect(store.currentLabel).toBe('Opened project')

    store.edit((draft) => {
      draft.name = 'Renamed'
    }, 'Renamed project')
    expect(useProjectStore.getState().project?.name).toBe('Renamed')
    expect(useProjectStore.getState().past).toHaveLength(1)
    expect(useProjectStore.getState().currentLabel).toBe('Renamed project')

    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.name).toBe('History test')
    expect(useProjectStore.getState().rev).toBe(0)
    expect(useProjectStore.getState().dirty).toBe(true)
    expect(useProjectStore.getState().future).toHaveLength(1)
    expect(useProjectStore.getState().currentLabel).toBe('Opened project')

    useProjectStore.getState().redo()
    expect(useProjectStore.getState().project?.name).toBe('Renamed')
    expect(useProjectStore.getState().past).toHaveLength(1)
    expect(useProjectStore.getState().future).toEqual([])
  })

  it('does not record a no-op edit', () => {
    useProjectStore.getState().edit(() => undefined, 'No change')
    expect(useProjectStore.getState().dirty).toBe(false)
    expect(useProjectStore.getState().past).toEqual([])
  })

  it('clears redo after a new edit and caps the past at forty entries', () => {
    const store = useProjectStore.getState()
    store.rename('One')
    store.rename('Two')
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().future).toHaveLength(1)
    useProjectStore.getState().rename('Branch')
    expect(useProjectStore.getState().future).toEqual([])

    for (let index = 0; index < 45; index += 1) {
      useProjectStore.getState().rename(`Name ${index}`)
    }
    expect(useProjectStore.getState().past).toHaveLength(40)
    expect(useProjectStore.getState().currentLabel).toBe('Renamed project')
    expect(useProjectStore.getState().historyItems()).toHaveLength(41)
  })

  it('jumps to an arbitrary history item and can return to the latest', () => {
    const store = useProjectStore.getState()
    store.rename('One')
    useProjectStore.getState().rename('Two')
    useProjectStore.getState().rename('Three')
    useProjectStore.getState().jumpToHistory(0)
    expect(useProjectStore.getState().project?.name).toBe('History test')
    expect(useProjectStore.getState().future).toHaveLength(3)

    const latest = useProjectStore.getState().historyItems().length - 1
    useProjectStore.getState().jumpToHistory(latest)
    expect(useProjectStore.getState().project?.name).toBe('Three')
    expect(useProjectStore.getState().future).toEqual([])
  })

  it('resets history when a different server document is adopted', () => {
    useProjectStore.getState().rename('Local')
    const server = project('Server')
    server.rev = 7
    useProjectStore.getState().adoptServer(server)
    expect(useProjectStore.getState().past).toEqual([])
    expect(useProjectStore.getState().future).toEqual([])
    expect(useProjectStore.getState().currentLabel).toBe('Opened project')
    expect(useProjectStore.getState().canUndo()).toBe(false)
  })
})
