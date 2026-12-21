import { createEmptyProject, layout, makeLook, type Project } from '@roughcut/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../src/stores/project'

function project(): Project {
  const doc = createEmptyProject({
    id: 'p_actions',
    name: 'Actions',
    now: '2026-01-01T00:00:00.000Z',
  })
  doc.assets = ['a_1', 'a_2'].map((id) => ({
    id,
    kind: 'video' as const,
    name: `${id}.mp4`,
    file: `media/${id}.mp4`,
    sizeBytes: 100,
    duration: 4,
    width: 1280,
    height: 720,
    fps: 30,
    hasAudio: true,
    proxy: { state: 'ready' as const, file: `.cache/proxies/${id}.mp4` },
    sprite: { state: 'ready' as const, cols: 10, rows: 1, file: `.cache/sprites/${id}.jpg` },
    waveform: { state: 'none' as const },
  }))
  doc.shots = doc.assets.map((asset, index) => ({
    id: `s_${index + 1}`,
    assetId: asset.id,
    srcIn: 0,
    srcOut: 4,
    speed: 1,
    pitch: true,
    look: { preset: 'Original', ...makeLook('Original') },
    transition: null,
  }))
  return doc
}

beforeEach(() => useProjectStore.getState().load(project(), null))

describe('timeline document actions', () => {
  it('records a drag trim as one history action', () => {
    expect(useProjectStore.getState().trimShot('s_1', 'in', 0.5)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.srcIn).toBe(0.5)
    expect(useProjectStore.getState().currentLabel).toBe('Trimmed a shot')
    expect(useProjectStore.getState().past).toHaveLength(1)
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.shots[0]?.srcIn).toBe(0)
  })

  it('splits whichever shot is under the playhead and returns the right half', () => {
    const rightId = useProjectStore.getState().splitAt(4.5)
    expect(rightId).toBeTruthy()
    expect(useProjectStore.getState().project?.shots).toHaveLength(3)
    expect(useProjectStore.getState().project?.shots[1]).toMatchObject({ id: 's_2', srcOut: 0.5 })
    expect(useProjectStore.getState().project?.shots[2]).toMatchObject({
      id: rightId,
      srcIn: 0.5,
      srcOut: 4,
    })
    expect(useProjectStore.getState().currentLabel).toBe('Split shot')
  })

  it('reorders and sets transitions through history', () => {
    expect(useProjectStore.getState().reorderShot('s_2', 0)).toBe(true)
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.id)).toEqual(['s_2', 's_1'])
    expect(useProjectStore.getState().setTransition('s_1', 'crossfade')).toBe(true)
    expect(layout(useProjectStore.getState().project!).total).toBe(7.4)
    expect(useProjectStore.getState().currentLabel).toBe('Transition: Crossfade')
  })

  it('sets speed and pitch and trims at the playhead', () => {
    expect(useProjectStore.getState().setSpeed('s_1', 2)).toBe(true)
    expect(layout(useProjectStore.getState().project!).total).toBe(6)
    expect(useProjectStore.getState().setPitch('s_1', false)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.pitch).toBe(false)
    expect(useProjectStore.getState().trimAt('s_1', 'out', 1.5)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.srcOut).toBe(3)
  })
})
