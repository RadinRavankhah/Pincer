import {
  createEmptyProject,
  LOOK_PRESETS,
  layout,
  makeLook,
  type Project,
  parseProject,
} from '@pincer/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../src/stores/project'

function fixture(): Project {
  const now = '2026-01-01T00:00:00.000Z'
  const doc = createEmptyProject({ id: 'p_inspect', name: 'Inspect test', now })
  doc.assets = [
    {
      id: 'a_1',
      kind: 'video',
      name: 'one.mp4',
      file: 'media/one.mp4',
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
    {
      id: 'a_2',
      kind: 'video',
      name: 'two.mp4',
      file: 'media/two.mp4',
      sizeBytes: 100,
      duration: 4,
      width: 1280,
      height: 720,
      fps: 30,
      hasAudio: false,
      proxy: { state: 'ready', file: '.cache/proxies/a_2.mp4' },
      sprite: { state: 'ready', cols: 10, rows: 1, file: '.cache/sprites/a_2.jpg' },
      waveform: { state: 'none' },
    },
    {
      id: 'a_music',
      kind: 'audio',
      name: 'music.m4a',
      file: 'media/music.m4a',
      sizeBytes: 100,
      duration: 20,
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
      proxy: { state: 'none' },
      sprite: { state: 'none', cols: 0, rows: 0 },
      waveform: { state: 'ready', file: '.cache/waveforms/a_music.json' },
    },
  ]
  doc.shots = doc.assets.slice(0, 2).map((asset, index) => ({
    id: `s_${index + 1}`,
    assetId: asset.id,
    start: index * 4,
    srcIn: 0,
    srcOut: 4,
    speed: 1,
    pitch: true,
    look: { preset: 'Original', ...makeLook('Original') },
    transition: null,
  }))
  doc.audioClips = [
    {
      id: 'ac_s1',
      assetId: 'a_1',
      role: 'source',
      start: 0,
      srcIn: 0,
      srcOut: 4,
      speed: 1,
      pitch: true,
      volume: 1,
      muted: false,
      linkedShotId: 's_1',
    },
    {
      id: 'ac_music',
      assetId: 'a_music',
      role: 'music',
      start: 0,
      srcIn: 0,
      srcOut: 2,
      speed: 1,
      pitch: true,
      volume: 0.5,
      muted: false,
      linkedShotId: null,
    },
  ]
  return doc
}

beforeEach(() => useProjectStore.getState().load(fixture(), null))

describe('M7 document actions', () => {
  it('switches canvas ratio and keeps ratioChanged in sync', () => {
    expect(useProjectStore.getState().setRatio('9:16')).toBe(true)
    expect(useProjectStore.getState().project?.canvas).toMatchObject({
      ratio: '9:16',
      ratioChanged: true,
    })
    expect(useProjectStore.getState().currentLabel).toBe('Canvas: 9:16')
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()

    expect(useProjectStore.getState().setRatio('16:9')).toBe(true)
    expect(useProjectStore.getState().project?.canvas).toMatchObject({
      ratio: '16:9',
      ratioChanged: false,
    })
    expect(useProjectStore.getState().setRatio('16:9')).toBe(false)
  })

  it('applies look presets to one shot or all shots', () => {
    expect(useProjectStore.getState().setLookPreset('s_1', 'Golden hour', 'shot')).toBe(true)
    const first = useProjectStore.getState().project?.shots[0]
    const second = useProjectStore.getState().project?.shots[1]
    expect(first?.look.preset).toBe('Golden hour')
    expect(first?.look.warmth).toBeCloseTo(0.3, 6)
    expect(second?.look.preset).toBe('Original')

    expect(useProjectStore.getState().setLookPreset('s_1', 'Cool', 'all')).toBe(true)
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.look.preset)).toEqual([
      'Cool',
      'Cool',
    ])
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()
  })

  it('fine-tunes look values, clamps ranges and marks Custom when needed', () => {
    expect(useProjectStore.getState().setLookValue('s_1', 'exposure', 0.123, 'shot')).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.look.preset).toBe('Custom')
    expect(useProjectStore.getState().project?.shots[0]?.look.exposure).toBeCloseTo(0.123, 6)
    expect(useProjectStore.getState().project?.shots[1]?.look.preset).toBe('Original')

    expect(useProjectStore.getState().setLookValue('s_1', 'vignette', 9, 'all')).toBe(true)
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.look.vignette)).toEqual([
      0.5, 0.5,
    ])
    useProjectStore.getState().resetLook('s_1', 'all')
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.look.preset)).toEqual([
      'Original',
      'Original',
    ])
    expect(LOOK_PRESETS.length).toBeGreaterThan(4)
  })

  it('updates sound volumes, ducking and normalize through history', () => {
    const store = useProjectStore.getState()
    expect(store.setOriginalVolume(0.8)).toBe(true)
    expect(store.setAudioClipVolume('ac_music', 0.3)).toBe(true)
    expect(store.setDucking(true)).toBe(true)
    expect(store.setNormalize(true)).toBe(true)
    const doc = useProjectStore.getState().project
    expect(doc?.sound).toMatchObject({ originalVolume: 0.8, ducking: true, normalize: true })
    expect(doc?.audioClips.find((clip) => clip.id === 'ac_music')?.volume).toBeCloseTo(0.3, 6)
    expect(useProjectStore.getState().setDucking(true)).toBe(false)
    expect(useProjectStore.getState().setOriginalVolume(-3)).toBe(true)
    expect(useProjectStore.getState().project?.sound.originalVolume).toBe(0)
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()
  })

  it('adds, edits and removes a text overlay inside the cut', () => {
    const store = useProjectStore.getState()
    expect(store.addText(3)).toBe(true)
    const added = useProjectStore.getState().project?.text
    expect(added).toMatchObject({ text: 'Your words here', style: 'Clean', start: 3 })
    expect((added?.end ?? 0) - (added?.start ?? 0)).toBeGreaterThan(0)
    expect(added?.end).toBeLessThanOrEqual(layout(useProjectStore.getState().project!).total)

    expect(useProjectStore.getState().setTextContent('A new line')).toBe(true)
    expect(useProjectStore.getState().setTextStyle('Tape')).toBe(true)
    expect(useProjectStore.getState().setTextSize(64)).toBe(true)
    expect(useProjectStore.getState().setTextColor('#f2c14e')).toBe(true)
    expect(useProjectStore.getState().setTextPosition(-1, 2)).toBe(true)
    expect(useProjectStore.getState().project?.text).toMatchObject({
      text: 'A new line',
      style: 'Tape',
      size: 64,
      color: '#F2C14E',
      x: 0.08,
      y: 0.92,
    })
    expect(useProjectStore.getState().removeText()).toBe(true)
    expect(useProjectStore.getState().project?.text).toBeNull()
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()
  })

  it('keeps added text inside a fractional trim-derived cut total', () => {
    const doc = fixture()
    const shot = doc.shots[0]
    if (!shot) throw new Error('fixture needs a shot')
    shot.srcOut = 2.8095
    const second = doc.shots[1]
    if (!second) throw new Error('fixture needs a second shot')
    second.start = 2.8095
    const linked = doc.audioClips.find((clip) => clip.linkedShotId === 's_1')
    if (!linked) throw new Error('fixture needs linked audio')
    linked.srcOut = 2.8095
    useProjectStore.getState().load(doc, null)
    const total = layout(useProjectStore.getState().project!).total
    expect(total).toBeCloseTo(6.8095, 6)
    expect(() => useProjectStore.getState().addText(3)).not.toThrow()
    const text = useProjectStore.getState().project?.text
    expect(text?.end).toBeLessThanOrEqual(total)
    expect(text?.end).toBe(6.809)
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()
  })

  it('imports, edits, restyles and clears caption cues with clamping', () => {
    const store = useProjectStore.getState()
    expect(
      store.importCaptions([
        { start: 0, end: 2, text: 'One' },
        { start: 1, end: 8, text: 'Two' },
        { start: 9, end: 10, text: 'Past end' },
      ]),
    ).toBe(true)
    expect(useProjectStore.getState().project?.captions).toEqual({
      style: 'Clean',
      cues: [
        { start: 0, end: 2, text: 'One' },
        { start: 2, end: 8, text: 'Two' },
      ],
    })
    expect(useProjectStore.getState().setCaptionStyle('Box')).toBe(true)
    expect(useProjectStore.getState().setCaptionText(1, '  Edited  ')).toBe(true)
    expect(useProjectStore.getState().project?.captions?.cues[1]?.text).toBe('Edited')
    expect(useProjectStore.getState().setCaptionText(1, '   ')).toBe(false)
    expect(useProjectStore.getState().removeCaptionCue(0)).toBe(true)
    expect(useProjectStore.getState().project?.captions?.cues).toEqual([
      { start: 2, end: 8, text: 'Edited' },
    ])
    expect(useProjectStore.getState().clearCaptions()).toBe(true)
    expect(useProjectStore.getState().project?.captions).toBeNull()
    expect(useProjectStore.getState().importCaptions([])).toBe(false)
    expect(() => parseProject(useProjectStore.getState().project)).not.toThrow()
  })
})
