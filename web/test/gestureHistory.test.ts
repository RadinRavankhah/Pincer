import { createEmptyProject } from '@roughcut/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../src/stores/project'

beforeEach(() => {
  useProjectStore
    .getState()
    .load(
      createEmptyProject({ id: 'p_gesture', name: 'Gesture', now: '2026-01-01T00:00:00.000Z' }),
      null,
    )
})

describe('history gestures', () => {
  it('collapses all preview edits in a drag into one undo step', () => {
    const store = useProjectStore.getState()
    store.beginGesture('Trimmed a shot')
    useProjectStore.getState().gestureEdit((draft) => {
      draft.name = 'A'
    })
    useProjectStore.getState().gestureEdit((draft) => {
      draft.name = 'AB'
    })
    expect(useProjectStore.getState().past).toEqual([])
    expect(useProjectStore.getState().currentLabel).toBe('Opened project')

    useProjectStore.getState().endGesture()
    expect(useProjectStore.getState().project?.name).toBe('AB')
    expect(useProjectStore.getState().past).toHaveLength(1)
    expect(useProjectStore.getState().currentLabel).toBe('Trimmed a shot')

    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.name).toBe('Gesture')
  })

  it('drops a gesture that made no document change', () => {
    useProjectStore.getState().beginGesture('No-op drag')
    useProjectStore.getState().gestureEdit(() => undefined)
    useProjectStore.getState().endGesture()
    expect(useProjectStore.getState().past).toEqual([])
    expect(useProjectStore.getState().dirty).toBe(false)
  })
})
