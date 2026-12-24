import { createEmptyProject, layout, makeLook, type Project } from '@pincer/shared'
import { describe, expect, it } from 'vitest'
import {
  activeAudioClipsAt,
  audioClipPreviewVolume,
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
      waveform: { state: 'ready', file: '.cache/waveforms/a_1.json' },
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
    {
      id: 'a_img',
      kind: 'image',
      name: 'still.png',
      file: 'media/still.png',
      sizeBytes: 100,
      duration: 0,
      width: 640,
      height: 360,
      fps: 0,
      hasAudio: false,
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
      srcOut: 4,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    },
    {
      id: 's_2',
      assetId: 'a_2',
      start: 3.4,
      srcIn: 1,
      srcOut: 5,
      speed: 2,
      pitch: false,
      look: { preset: 'Night', ...makeLook('Night') },
      transition: 'crossfade',
    },
  ]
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
      srcOut: 5.4,
      speed: 1,
      pitch: true,
      volume: 0.5,
      muted: false,
      linkedShotId: null,
    },
  ]
  doc.sound = { originalVolume: 0.8, ducking: true, normalize: false }
  return doc
}

describe('playbackFrameAt', () => {
  it('maps a playhead inside one shot to source time and clamps audio to its own span', () => {
    const doc = fixture()
    expect(layout(doc).total).toBe(5.4)
    const frame = playbackFrameAt(doc, 2)
    expect(frame.total).toBe(5.4)
    expect(frame.active).toHaveLength(1)
    expect(frame.active[0]).toMatchObject({ index: 0, sourceTime: 2, role: 'single' })
    expect(frame.transition).toBeNull()
    expect(frame.hasShotAudio).toBe(true)
    expect(frame.audio.map((item) => item.clip.id)).toEqual(['ac_s1', 'ac_music'])
    expect(frame.audio[0]?.sourceTime).toBe(2)
    expect(frame.audio[1]?.sourceTime).toBe(2)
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

  it('clamps at the end and treats the final time as outside the last shot', () => {
    const doc = fixture()
    const frame = playbackFrameAt(doc, 99)
    expect(frame.time).toBe(5.4)
    expect(frame.active).toHaveLength(0)
    expect(frame.audio).toHaveLength(0)
  })

  it('leaves active shots empty inside a gap and keeps source times at zero for stills', () => {
    const doc = fixture()
    doc.shots[1]!.start = 6
    doc.shots[1]!.transition = null
    doc.audioClips[0]!.srcOut = 4
    doc.audioClips[1]!.srcOut = 4
    const gap = playbackFrameAt(doc, 5)
    expect(gap.active).toHaveLength(0)
    expect(gap.hasShotAudio).toBe(false)
    expect(gap.look.preset).toBe('Original')

    const still = fixture()
    still.shots = [
      {
        id: 's_img',
        assetId: 'a_img',
        start: 1,
        srcIn: 0,
        srcOut: 4,
        speed: 1,
        pitch: false,
        look: { preset: 'Cool', ...makeLook('Cool') },
        transition: null,
      },
    ]
    still.audioClips = []
    const frame = playbackFrameAt(still, 3)
    expect(frame.active[0]).toMatchObject({ index: 0, sourceTime: 0 })
    expect(frame.look.preset).toBe('Cool')
  })

  it('treats an unlinked source clip as audible outside any shot and respects mute', () => {
    const doc = fixture()
    doc.shots = [doc.shots[0]!]
    doc.shots[0]!.srcOut = 2
    doc.audioClips[0] = { ...doc.audioClips[0]!, linkedShotId: null, start: 3, srcOut: 4 }
    doc.audioClips[1]!.srcOut = 4
    expect(activeAudioClipsAt(doc, 2.5).map((item) => item.clip.id)).toEqual(['ac_music'])
    const frame = playbackFrameAt(doc, 3.5)
    expect(frame.active).toHaveLength(0)
    expect(frame.hasShotAudio).toBe(true)
    doc.audioClips[0]!.muted = true
    expect(playbackFrameAt(doc, 3.5).hasShotAudio).toBe(false)
  })
})

describe('audioClipPreviewVolume', () => {
  it('applies source gain, music ducking and mute per clip', () => {
    const doc = fixture()
    const frame = playbackFrameAt(doc, 1)
    const music = doc.audioClips[1]!
    const source = doc.audioClips[0]!
    expect(audioClipPreviewVolume(doc, frame, music)).toBeCloseTo(0.2, 6)
    expect(audioClipPreviewVolume(doc, frame, source)).toBeCloseTo(0.8, 6)
    // During the overlap the outgoing shot still carries audio, so ducking stays on.
    expect(audioClipPreviewVolume(doc, playbackFrameAt(doc, 3.7), music)).toBeCloseTo(0.2, 6)
    // After the outgoing source clip ends only music plays, un-ducked.
    expect(audioClipPreviewVolume(doc, playbackFrameAt(doc, 4.5), music)).toBeCloseTo(0.5, 6)
    doc.sound.ducking = false
    expect(audioClipPreviewVolume(doc, playbackFrameAt(doc, 1), music)).toBeCloseTo(0.5, 6)
    doc.audioClips[0]!.muted = true
    expect(audioClipPreviewVolume(doc, playbackFrameAt(doc, 1), source)).toBe(0)
    expect(audioClipPreviewVolume(doc, playbackFrameAt(doc, 1), music)).toBeCloseTo(0.5, 6)
    doc.audioClips[1]!.muted = true
    expect(audioClipPreviewVolume(doc, playbackFrameAt(doc, 1), music)).toBe(0)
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
    expect(pickMediaKind(doc.assets[2]!, 'draft', false)).toBe('file')
    expect(pickMediaKind(doc.assets[3]!, 'draft', false)).toBe('file')
  })
})
