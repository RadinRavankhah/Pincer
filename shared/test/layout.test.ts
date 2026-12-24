import { describe, expect, it } from 'vitest'
import {
  hasTimelineContent,
  hasUnmutedAudio,
  hasVisualContent,
  layout,
  shotDuration,
  transitionOverlap,
} from '../src/layout'
import type { AudioClip, Captions, Shot, TextOverlay } from '../src/project'

function shot(over: Partial<Shot> = {}): Shot {
  return {
    id: 's',
    assetId: 'a',
    start: 0,
    srcIn: 0,
    srcOut: 4,
    speed: 1,
    pitch: true,
    look: { preset: 'Original', exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 },
    transition: null,
    ...over,
  }
}

function clip(over: Partial<AudioClip> = {}): AudioClip {
  return {
    id: 'ac',
    assetId: 'a',
    role: 'music',
    start: 0,
    srcIn: 0,
    srcOut: 4,
    speed: 1,
    pitch: true,
    volume: 0.6,
    muted: false,
    linkedShotId: null,
    ...over,
  }
}

const text: TextOverlay = {
  text: 'Title',
  style: 'Clean',
  size: 40,
  color: '#FFFFFF',
  x: 0.5,
  y: 0.2,
  start: 2,
  end: 18,
}

const captions: Captions = {
  style: 'Clean',
  cues: [{ start: 1, end: 10, text: 'Hi' }],
}

describe('shotDuration & transitionOverlap', () => {
  it('divides source span by speed', () => {
    expect(shotDuration(shot({ srcIn: 0.8, srcOut: 12.6 }))).toBeCloseTo(11.8, 6)
    expect(shotDuration(shot({ srcIn: 0, srcOut: 10, speed: 2 }))).toBeCloseTo(5, 6)
  })

  it('clamps the standard transition overlap to both neighbours', () => {
    expect(transitionOverlap(10, 8)).toBeCloseTo(0.6, 6)
    expect(transitionOverlap(0.4, 0.5)).toBeCloseTo(0.4, 6)
    expect(transitionOverlap(0, 5)).toBe(0)
  })
})

describe('layout — absolute timeline v2', () => {
  it('lays out an empty project as zero length', () => {
    expect(layout({ shots: [] })).toEqual({ shots: [], audio: [], total: 0 })
  })

  it('keeps absolute starts and leaves gaps untouched', () => {
    const result = layout({
      shots: [
        shot({ start: 0, srcIn: 0, srcOut: 3 }),
        shot({ start: 8, srcIn: 0, srcOut: 2 }),
        shot({ start: 12.5, srcIn: 0, srcOut: 4 }),
      ],
    })
    expect(result.shots.map((s) => [s.start, s.end, s.overlapBefore])).toEqual([
      [0, 3, 0],
      [8, 10, 0],
      [12.5, 16.5, 0],
    ])
    expect(result.total).toBe(16.5)
  })

  it('reports transition overlap without recomputing stored starts', () => {
    const result = layout({
      shots: [
        shot({ start: 0, srcIn: 0, srcOut: 10 }),
        shot({ start: 9.4, srcIn: 0, srcOut: 8, transition: 'crossfade' }),
        shot({ start: 16.8, srcIn: 0, srcOut: 6, transition: 'fadeblack' }),
      ],
    })
    expect(result.shots.map((s) => s.start)).toEqual([0, 9.4, 16.8])
    expect(result.shots.map((s) => s.overlapBefore)).toEqual([
      0,
      expect.closeTo(0.6, 6),
      expect.closeTo(0.6, 6),
    ])
    expect(result.total).toBeCloseTo(22.8, 6)
  })

  it('includes audio clips, text and captions in the total', () => {
    const result = layout({
      shots: [shot({ start: 1, srcIn: 0, srcOut: 4 })],
      audioClips: [clip({ start: 10, srcIn: 0, srcOut: 5 })],
      text: { ...text, start: 2, end: 20 },
      captions,
    })
    expect(result.audio).toHaveLength(1)
    expect(result.audio[0]).toMatchObject({ start: 10, end: 15, duration: 5 })
    expect(result.total).toBe(20)
  })

  it('allows non-visual timelines to define the total', () => {
    expect(layout({ shots: [], audioClips: [clip({ start: 2, srcIn: 0, srcOut: 3 })] }).total).toBe(
      5,
    )
    expect(layout({ shots: [], text: { ...text, start: 0, end: 6 } }).total).toBe(6)
    expect(layout({ shots: [], captions }).total).toBe(10)
  })

  it('sorts nothing implicitly — callers rely on schema-sorted shots', () => {
    const result = layout({
      shots: [shot({ start: 0, srcIn: 0, srcOut: 2 }), shot({ start: 5, srcIn: 0, srcOut: 2 })],
    })
    expect(result.shots.map((s) => s.index)).toEqual([0, 1])
  })
})

describe('content helpers', () => {
  it('detects visual, audio and exportable content', () => {
    expect(hasVisualContent({ shots: [] })).toBe(false)
    expect(hasVisualContent({ shots: [shot()] })).toBe(true)
    expect(hasVisualContent({ shots: [], text })).toBe(true)
    expect(hasVisualContent({ shots: [], captions })).toBe(true)
    expect(hasTimelineContent({ shots: [] })).toBe(false)
    expect(hasTimelineContent({ shots: [], audioClips: [clip()] })).toBe(true)
    expect(hasUnmutedAudio({ audioClips: [clip({ muted: true })] })).toBe(false)
    expect(hasUnmutedAudio({ audioClips: [clip()] })).toBe(true)
  })
})
