import { createEmptyProject, makeLook, type Project } from '@roughcut/shared'
import { describe, expect, it } from 'vitest'
import {
  musicPreviewVolume,
  pickMediaKind,
  playbackFrameAt,
  transitionVisual,
} from '../src/lib/playerMath'

function fixture(): Project {
  const doc = createEmptyProject({
    id: 'p_player',
    name: 'Player test',
    now: '2026-01-01T00:00:00.000Z',
  })
  doc.assets = [
    {
      id: 'a_1',
      kind: 'video',
      name: 'one.mp4',
      file: 'media/one.mp4',
      sizeBytes: 100,
      duration: 10,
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
      duration: 10,
      width: 1280,
      height: 720,
      fps: 30,
      hasAudio: false,
      proxy: { state: 'building' },
      sprite: { state: 'pending', cols: 10, rows: 1 },
      waveform: { state: 'none' },
    },
    {
      id: 'a_music',
      kind: 'audio',
      name: 'music.m4a',
      file: 'media/music.m4a',
      sizeBytes: 100,
      duration: 30,
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
      proxy: { state: 'none' },
      sprite: { state: 'none', cols: 0, rows: 0 },
      waveform: { state: 'ready', file: '.cache/waveforms/a_music.json' },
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
    {
      id: 's_2',
      assetId: 'a_2',
      srcIn: 1,
      srcOut: 5,
      speed: 2,
      pitch: false,
      look: { preset: 'Night', ...makeLook('Night') },
      transition: 'crossfade',
    },
  ]
  doc.music = { assetId: 'a_music', volume: 0.5 }
  doc.sound = { originalVolume: 0.8, ducking: true, normalize: false }
  return doc
}

describe('playbackFrameAt', () => {
  it('maps a playhead inside one shot to source time with speed applied', () => {
    const doc = fixture()
    const frame = playbackFrameAt(doc, 2)
    expect(frame.total).toBe(5.4)
    expect(frame.active).toHaveLength(1)
    expect(frame.active[0]).toMatchObject({ index: 0, sourceTime: 2, role: 'single' })
    expect(frame.transition).toBeNull()
    expect(frame.hasShotAudio).toBe(true)
  })

  it('returns outgoing and incoming shots during a transition overlap', () => {
    const doc = fixture()
    const frame = playbackFrameAt(doc, 3.7)
    expect(frame.active).toHaveLength(2)
    expect(frame.active[0]).toMatchObject({ index: 0, role: 'outgoing' })
    expect(frame.active[0]?.sourceTime).toBeCloseTo(3.7, 6)
    expect(frame.active[1]).toMatchObject({ index: 1, role: 'incoming' })
    expect(frame.active[1]?.sourceTime).toBeCloseTo(1.6, 6)
    expect(frame.active[1]?.progress).toBeCloseTo(0.5, 6)
    expect(frame.transition).toBe('crossfade')
    expect(frame.hasShotAudio).toBe(true)
  })

  it('clamps at the end and uses the last shot source end', () => {
    const doc = fixture()
    const frame = playbackFrameAt(doc, 99)
    expect(frame.time).toBe(5.4)
    expect(frame.active).toHaveLength(1)
    expect(frame.active[0]).toMatchObject({ index: 1, sourceTime: 5, role: 'single' })
  })
})

describe('musicPreviewVolume', () => {
  it('ducks music while a shot with audio is audible and otherwise uses bed volume', () => {
    const doc = fixture()
    expect(musicPreviewVolume(doc, playbackFrameAt(doc, 1))).toBeCloseTo(0.2, 6)
    // During the overlap the outgoing shot still carries audio, so ducking stays on.
    expect(musicPreviewVolume(doc, playbackFrameAt(doc, 3.7))).toBeCloseTo(0.2, 6)
    // After the transition only the silent shot plays.
    expect(musicPreviewVolume(doc, playbackFrameAt(doc, 4.5))).toBeCloseTo(0.5, 6)
    doc.sound.ducking = false
    expect(musicPreviewVolume(doc, playbackFrameAt(doc, 1))).toBeCloseTo(0.5, 6)
    doc.music = null
    expect(musicPreviewVolume(doc, playbackFrameAt(doc, 1))).toBe(0)
  })
})

describe('transitionVisual', () => {
  it('blends incoming opacity for crossfade', () => {
    expect(transitionVisual('crossfade', 0.25)).toMatchObject({
      outgoingOpacity: 1,
      incomingOpacity: 0.25,
      veil: 0,
    })
  })

  it('goes through black for fadeblack and slides for slideleft', () => {
    expect(transitionVisual('fadeblack', 0.5).veil).toBeCloseTo(1, 6)
    expect(transitionVisual('fadeblack', 0.25).incomingOpacity).toBe(0)
    expect(transitionVisual('fadeblack', 0.75).incomingOpacity).toBeCloseTo(0.5, 6)
    expect(transitionVisual('slideleft', 0.25).incomingTransform).toContain('75')
    expect(transitionVisual('slideleft', 0.25).outgoingTransform).toContain('-25')
  })
})

describe('pickMediaKind', () => {
  it('uses ready proxy for draft, original for full when decodable, and falls back safely', () => {
    const doc = fixture()
    const readyVideo = doc.assets[0]
    const buildingVideo = doc.assets[1]
    if (!readyVideo || !buildingVideo) throw new Error('fixture')
    expect(pickMediaKind(readyVideo, 'draft', true)).toBe('proxy')
    expect(pickMediaKind(readyVideo, 'full', true)).toBe('file')
    expect(pickMediaKind(readyVideo, 'full', false)).toBe('proxy')
    expect(pickMediaKind(buildingVideo, 'draft', true)).toBe('file')
    expect(pickMediaKind(buildingVideo, 'full', true)).toBe('file')
    expect(pickMediaKind(buildingVideo, 'draft', false)).toBeNull()
    expect(pickMediaKind(doc.assets[2], 'draft', false)).toBe('file')
  })
})
