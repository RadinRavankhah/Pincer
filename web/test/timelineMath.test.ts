import type { ProjectLayout } from '@roughcut/shared'
import { describe, expect, it } from 'vitest'
import { jumpCut, reorderTarget, timeAtClientX } from '../src/lib/timelineMath'

const geometry: ProjectLayout = {
  shots: [
    { index: 0, start: 0, end: 4, duration: 4, overlapBefore: 0 },
    { index: 1, start: 3.4, end: 7.4, duration: 4, overlapBefore: 0.6 },
    { index: 2, start: 7.4, end: 9.4, duration: 2, overlapBefore: 0 },
  ],
  total: 9.4,
}

describe('timeline pointer and navigation math', () => {
  it('maps pointer x into clamped timeline seconds', () => {
    expect(timeAtClientX(150, 100, 20, 9.4)).toBe(2.5)
    expect(timeAtClientX(-20, 100, 20, 9.4)).toBe(0)
    expect(timeAtClientX(500, 100, 20, 9.4)).toBe(9.4)
  })

  it('uses shot midpoints for reorder targets and adjusts for removal', () => {
    expect(reorderTarget(geometry, ['a', 'b', 'c'], 'a', 1)).toBe(0)
    expect(reorderTarget(geometry, ['a', 'b', 'c'], 'a', 5.6)).toBe(1)
    expect(reorderTarget(geometry, ['a', 'b', 'c'], 'a', 9)).toBe(2)
    expect(reorderTarget(geometry, ['a', 'b', 'c'], 'c', 1)).toBe(0)
    expect(reorderTarget(geometry, ['a', 'b', 'c'], 'b', 5)).toBe(1)
  })

  it('jumps to real cut boundaries including the transition start', () => {
    expect(jumpCut(geometry, 5, -1)).toBe(3.4)
    expect(jumpCut(geometry, 5, 1)).toBe(7.4)
    expect(jumpCut(geometry, 0, -1)).toBe(0)
    expect(jumpCut(geometry, 9.4, 1)).toBe(9.4)
  })
})
