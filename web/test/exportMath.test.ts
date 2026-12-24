import { createEmptyProject, makeLook, type Project, parseProject } from '@pincer/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  exportEstimate,
  exportResolution,
  exportSizeMb,
  formatEstimateSeconds,
} from '../src/lib/exportMath'
import { useProjectStore } from '../src/stores/project'

function fixture(): Project {
  const doc = createEmptyProject({
    id: 'p_export',
    name: 'Export math',
    now: '2026-01-01T00:00:00.000Z',
  })
  doc.assets = [
    {
      id: 'a_1',
      kind: 'video',
      name: 'one.mp4',
      file: 'media/one.mp4',
      sizeBytes: 100,
      duration: 3,
      width: 640,
      height: 360,
      fps: 30,
      hasAudio: true,
      proxy: { state: 'none' },
      sprite: { state: 'none', cols: 0, rows: 0 },
      waveform: { state: 'none' },
    },
  ]
  doc.shots = [
    {
      id: 's_1',
      assetId: 'a_1',
      start: 0,
      srcIn: 0,
      srcOut: 2,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    },
  ]
  doc.audioClips = [
    {
      id: 'ac_s1',
      assetId: 'a_1',
      role: 'source',
      start: 0,
      srcIn: 0,
      srcOut: 2,
      speed: 1,
      pitch: true,
      volume: 1,
      muted: false,
      linkedShotId: 's_1',
    },
  ]
  return doc
}

describe('exportMath', () => {
  it('uses the real output frame for each preset and ratio', () => {
    expect(exportResolution('4:5', 'mp4-720')).toBe('720×900')
    expect(exportResolution('9:16', 'gif')).toBe('480×854 · 12 fps')
    expect(exportResolution('16:9', 'mp3')).toBe('192 kbps · stereo')
    expect(exportResolution('1:1', 'mp4-1080')).toBe('1080×1080')
  })

  it('detects the trim-only fast path and estimates its time separately', () => {
    const doc = fixture()
    const fast = exportEstimate(doc, 2, 'mp4-1080')
    expect(fast.fast).toBe(true)
    expect(fast.reasons).toEqual([])
    expect(fast.seconds).toBeCloseTo(1.44, 6)
    expect(formatEstimateSeconds(fast.seconds)).toBe('≈ 1 s')

    const notFast = exportEstimate(doc, 2, 'mp4-720')
    expect(notFast.fast).toBe(false)
    expect(notFast.seconds).toBeGreaterThan(1)
  })

  it('lists the reasons that require re-encoding and scales size by timeline length', () => {
    const doc = fixture()
    doc.shots[0]!.look = { preset: 'Warm film', ...makeLook('Warm film') }
    const estimate = exportEstimate(doc, 2, 'mp4-1080')
    expect(estimate.fast).toBe(false)
    expect(estimate.reasons).toEqual(['Look applied to 1 shot'])
    expect(exportSizeMb(2, 'mp4-1080')).toBe(2)
    expect(exportSizeMb(100, 'mp4-1080')).toBeGreaterThan(100)
    expect(estimate.sizeMb).toBe(exportSizeMb(2, 'mp4-1080'))
  })
})

describe('setExportPreset', () => {
  beforeEach(() => {
    useProjectStore.getState().load(fixture(), null)
  })

  it('updates project.export.presetId through history and ignores no-ops', () => {
    expect(useProjectStore.getState().setExportPreset('gif')).toBe(true)
    expect(useProjectStore.getState().project?.export.presetId).toBe('gif')
    expect(useProjectStore.getState().currentLabel).toBe('Export format: GIF · 480 px wide')
    expect(useProjectStore.getState().setExportPreset('gif')).toBe(false)
    expect(useProjectStore.getState().setExportPreset('mp4-720')).toBe(true)
    expect(useProjectStore.getState().project?.export.presetId).toBe('mp4-720')
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.export.presetId).toBe('gif')
  })
})
