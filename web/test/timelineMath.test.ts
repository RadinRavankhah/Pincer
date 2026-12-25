import type { ProjectLayout } from '@pincer/shared'
import { describe, expect, it } from 'vitest'
import {
  jumpCut,
  mediaTrackGeometry,
  reorderTarget,
  snapTimelineTime,
  timeAtClientX,
} from '../src/lib/timelineMath'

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

describe('snapTimelineTime', () => {
  it('magnets to nearby edges and otherwise falls to the 0.1 s grid', () => {
    expect(snapTimelineTime(4.06, [0, 4, 7.4], 20)).toBe(4)
    expect(snapTimelineTime(4.5, [0, 4, 7.4], 20)).toBe(4.5)
    expect(snapTimelineTime(4.24, [], 20)).toBe(4.2)
    expect(snapTimelineTime(-2, [0, 4], 20)).toBe(0)
    expect(snapTimelineTime(7.46, [7.4], 20)).toBe(7.4)
    expect(snapTimelineTime(7.46, [7.4], 400)).toBe(7.5)
  })
})

describe('mediaTrackGeometry', () => {
  it('scales full-source track and offset with zoom, and keeps them fixed on trims', () => {
    const base = { assetDuration: 10, srcIn: 2, srcOut: 6, speed: 1, pxPerSec: 24 }
    expect(mediaTrackGeometry(base)).toMatchObject({
      sourceScale: 24,
      trackWidth: 240,
      trackOffset: 48,
      visibleWidth: 96,
    })
    const zoomed = mediaTrackGeometry({ ...base, pxPerSec: 48 })
    expect(zoomed).toMatchObject({
      sourceScale: 48,
      trackWidth: 480,
      trackOffset: 96,
      visibleWidth: 192,
    })
    const rightTrimmed = mediaTrackGeometry({ ...base, srcOut: 5 })
    expect(rightTrimmed).toMatchObject({
      trackWidth: 240,
      trackOffset: 48,
      visibleWidth: 72,
    })
    const leftTrimmed = mediaTrackGeometry({ ...base, srcIn: 3, srcOut: 5 })
    expect(leftTrimmed).toMatchObject({
      trackWidth: 240,
      trackOffset: 72,
      visibleWidth: 48,
    })
  })

  it('divides source scale by speed and falls back when asset duration is missing', () => {
    expect(
      mediaTrackGeometry({ assetDuration: 10, srcIn: 2, srcOut: 6, speed: 2, pxPerSec: 24 }),
    ).toMatchObject({ sourceScale: 12, trackWidth: 120, trackOffset: 24, visibleWidth: 48 })
    expect(
      mediaTrackGeometry({ assetDuration: 0, srcIn: 0, srcOut: 3, speed: 1, pxPerSec: 24 }),
    ).toMatchObject({ trackWidth: 72, trackOffset: 0, visibleWidth: 72 })
  })
})
