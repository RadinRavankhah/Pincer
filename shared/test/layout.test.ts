import { describe, expect, it } from 'vitest'
import { layout, shotDuration } from '../src/layout'
import type { TransitionId } from '../src/transitions'

interface FakeShot {
  srcIn: number
  srcOut: number
  speed: number
  transition: TransitionId | null
}

function shot(
  srcIn: number,
  srcOut: number,
  opts: { speed?: number; transition?: TransitionId | null } = {},
): FakeShot {
  return { srcIn, srcOut, speed: opts.speed ?? 1, transition: opts.transition ?? null }
}

describe('shotDuration', () => {
  it('is source span divided by speed', () => {
    expect(shotDuration(shot(0.8, 12.6))).toBeCloseTo(11.8, 6)
    expect(shotDuration(shot(0, 10, { speed: 2 }))).toBeCloseTo(5, 6)
  })
})

describe('layout', () => {
  it('lays out an empty project as zero length', () => {
    expect(layout({ shots: [] })).toEqual({ shots: [], total: 0 })
  })

  it('lays out a single shot from zero', () => {
    const result = layout({ shots: [shot(0.8, 12.6)] })
    expect(result.total).toBeCloseTo(11.8, 6)
    expect(result.shots).toHaveLength(1)
    expect(result.shots[0]).toMatchObject({ index: 0, start: 0, overlapBefore: 0 })
    expect(result.shots[0]?.end).toBeCloseTo(11.8, 6)
  })

  it('concatenates shots with no transitions end to end', () => {
    const result = layout({
      shots: [shot(0.8, 12.6), shot(1.2, 9.5), shot(0.4, 12.8)],
    })
    expect(result.shots.map((s) => s.duration)).toEqual([11.8, 8.3, 12.4])
    expect(result.shots[1]?.start).toBeCloseTo(11.8, 6)
    expect(result.shots[2]?.start).toBeCloseTo(20.1, 6)
    expect(result.total).toBeCloseTo(32.5, 6)
    expect(result.shots.every((s) => s.overlapBefore === 0)).toBe(true)
  })

  it('shortens the cut by the transition overlap where a transition sits', () => {
    const result = layout({ shots: [shot(0, 10), shot(0, 8, { transition: 'crossfade' })] })
    expect(result.shots[1]?.overlapBefore).toBeCloseTo(0.6, 6)
    expect(result.shots[1]?.start).toBeCloseTo(9.4, 6)
    expect(result.shots[1]?.end).toBeCloseTo(17.4, 6)
    expect(result.total).toBeCloseTo(17.4, 6)
  })

  it('sums a chain of transitions: total = Σdurations − Σoverlaps', () => {
    const result = layout({
      shots: [
        shot(0, 10),
        shot(0, 8, { transition: 'crossfade' }),
        shot(0, 6, { transition: 'fadeblack' }),
      ],
    })
    expect(result.shots.map((s) => s.start)).toEqual(
      [0, 9.4, 16.8].map((n) => expect.closeTo(n, 6)),
    )
    expect(result.shots.map((s) => s.overlapBefore)).toEqual(
      [0, 0.6, 0.6].map((n) => expect.closeTo(n, 6)),
    )
    expect(result.total).toBeCloseTo(24 - 1.2, 6)
  })

  it('applies speed before overlapping and keeps the overlap fixed', () => {
    const result = layout({ shots: [shot(0, 10), shot(0, 8, { speed: 2, transition: 'slideup' })] })
    expect(result.shots[1]?.duration).toBeCloseTo(4, 6)
    expect(result.shots[1]?.start).toBeCloseTo(9.4, 6)
    expect(result.shots[1]?.end).toBeCloseTo(13.4, 6)
    expect(result.total).toBeCloseTo(13.4, 6)
  })

  it('ignores a transition set on the first shot', () => {
    const result = layout({ shots: [shot(0, 5, { transition: 'zoom' }), shot(0, 5)] })
    expect(result.shots[0]?.overlapBefore).toBe(0)
    expect(result.shots[0]?.start).toBe(0)
    expect(result.total).toBeCloseTo(10, 6)
  })

  it('clamps the overlap when a neighbouring shot is shorter than the transition', () => {
    const result = layout({
      shots: [shot(0, 0.4), shot(0, 0.5, { transition: 'crossfade' })],
    })
    expect(result.shots[1]?.overlapBefore).toBeCloseTo(0.4, 6)
    expect(result.shots[1]?.start).toBeCloseTo(0, 6)
    expect(result.shots[1]?.end).toBeCloseTo(0.5, 6)
    expect(result.total).toBeCloseTo(0.5, 6)
  })
})
