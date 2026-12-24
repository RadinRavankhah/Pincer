import { describe, expect, it } from 'vitest'
import { encodeReasons, fastEligible, hasTimelineGap } from '../src/ffmpeg/reasons'
import {
  audioClip,
  cleanProject,
  lookFor,
  SAMPLE_CUES,
  SAMPLE_TEXT,
  sampleProject,
  shot,
} from './fixtures'

describe('fastEligible (v2)', () => {
  it('accepts a clean contiguous trim-only cut with untouched linked audio', () => {
    expect(fastEligible(cleanProject())).toBe(true)
  })

  it('rejects other presets, canvas changes, looks, speed and transitions', () => {
    for (const presetId of ['mp4-720', 'mp3', 'gif'] as const) {
      const project = cleanProject()
      project.export.presetId = presetId
      expect(fastEligible(project)).toBe(false)
    }
    const ratio = cleanProject()
    ratio.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    expect(fastEligible(ratio)).toBe(false)

    const looked = cleanProject()
    looked.shots[0]!.look = lookFor('Warm film')
    expect(fastEligible(looked)).toBe(false)

    const fast = cleanProject()
    fast.shots[0]!.speed = 1.5
    expect(fastEligible(fast)).toBe(false)

    const transitioned = cleanProject()
    transitioned.assets.push({ ...transitioned.assets[0]!, id: 'a_second' })
    transitioned.shots[0]!.srcOut = 4
    transitioned.shots.push(
      shot({
        id: 's_2',
        assetId: 'a_second',
        start: 3.4,
        srcIn: 0,
        srcOut: 4,
        transition: 'crossfade',
      }),
    )
    expect(fastEligible(transitioned)).toBe(false)
  })

  it('rejects text, captions and any audio mix work', () => {
    const text = cleanProject()
    text.text = { ...SAMPLE_TEXT, start: 0.5, end: 2 }
    expect(fastEligible(text)).toBe(false)

    const captions = cleanProject()
    captions.captions = { style: 'Clean', cues: [{ start: 0.2, end: 1.4, text: 'Hi' }] }
    expect(fastEligible(captions)).toBe(false)

    const music = cleanProject()
    music.assets.push({
      ...music.assets[0]!,
      id: 'a_m',
      kind: 'audio',
      file: 'media/m.mp3',
      duration: 20,
    })
    music.audioClips.push(audioClip({ id: 'ac_m', assetId: 'a_m', srcOut: 5 }))
    expect(fastEligible(music)).toBe(false)

    const volume = cleanProject()
    volume.sound.originalVolume = 0.8
    expect(fastEligible(volume)).toBe(false)

    const normalize = cleanProject()
    normalize.sound.normalize = true
    expect(fastEligible(normalize)).toBe(false)

    const muted = cleanProject()
    muted.audioClips[0]!.muted = true
    expect(fastEligible(muted)).toBe(false)

    const detached = cleanProject()
    detached.audioClips[0]!.linkedShotId = null
    expect(fastEligible(detached)).toBe(false)
  })

  it('rejects gaps, stills and non-video timelines', () => {
    const gapped = cleanProject()
    gapped.shots[0]!.start = 1
    gapped.audioClips[0]!.start = 1
    expect(fastEligible(gapped)).toBe(false)

    const still = cleanProject()
    still.assets.push({
      ...still.assets[0]!,
      id: 'a_img',
      kind: 'image',
      duration: 0,
      hasAudio: false,
    })
    still.shots = [
      shot({
        id: 's_img',
        assetId: 'a_img',
        start: 0,
        srcIn: 0,
        srcOut: 4,
        speed: 1,
        pitch: false,
      }),
    ]
    still.audioClips = []
    expect(fastEligible(still)).toBe(false)

    const empty = cleanProject()
    empty.shots = []
    empty.audioClips = []
    expect(fastEligible(empty)).toBe(false)
  })
})

describe('hasTimelineGap', () => {
  it('detects leading, middle and audio-only leading gaps', () => {
    expect(hasTimelineGap(cleanProject())).toBe(false)
    const leading = cleanProject()
    leading.shots[0]!.start = 2
    leading.audioClips[0]!.start = 2
    expect(hasTimelineGap(leading)).toBe(true)

    const middle = cleanProject()
    middle.assets.push({ ...middle.assets[0]!, id: 'a_2', file: 'media/2.mp4' })
    middle.shots.push(shot({ id: 's_2', assetId: 'a_2', start: 7, srcIn: 0, srcOut: 2 }))
    expect(hasTimelineGap(middle)).toBe(true)

    const audioOnly = cleanProject()
    audioOnly.shots = []
    audioOnly.audioClips = [audioClip({ start: 3, srcOut: 2, assetId: 'a_music' })]
    audioOnly.assets.push({ ...audioOnly.assets[0]!, id: 'a_music', kind: 'audio', duration: 10 })
    expect(hasTimelineGap(audioOnly)).toBe(true)
  })
})

describe('encodeReasons (v2)', () => {
  it('lists nothing for a clean trim-only cut', () => {
    expect(encodeReasons(cleanProject())).toEqual([])
  })

  it('lists stills, gaps, looks, speed and transitions', () => {
    const project = cleanProject()
    project.assets.push({ ...project.assets[0]!, id: 'a_second', file: 'media/second.mp4' })
    project.assets.push({
      ...project.assets[0]!,
      id: 'a_img',
      kind: 'image',
      duration: 0,
      hasAudio: false,
      proxy: { state: 'none' },
      sprite: { state: 'none', cols: 0, rows: 0 },
    })
    project.shots[0]!.look = lookFor('Golden hour')
    project.shots[0]!.srcOut = 4
    project.shots.push(
      shot({
        id: 's_still',
        assetId: 'a_img',
        start: 6,
        srcIn: 0,
        srcOut: 4,
        speed: 1,
        pitch: false,
      }),
    )
    expect(encodeReasons(project)).toEqual([
      'Still image',
      'Look applied to 1 shot',
      'Timeline gap',
    ])
  })

  it('lists audio edits: separate, music, muted, volume and loudness', () => {
    const project = cleanProject()
    project.audioClips[0]!.linkedShotId = null
    project.assets.push({
      ...project.assets[0]!,
      id: 'a_m',
      kind: 'audio',
      name: 'm.mp3',
      file: 'media/m.mp3',
      duration: 20,
    })
    project.audioClips.push(audioClip({ id: 'ac_m', assetId: 'a_m', srcOut: 5 }))
    project.audioClips.push(
      audioClip({ id: 'ac_muted', assetId: 'a_m', start: 5, srcOut: 2, muted: true }),
    )
    project.sound.originalVolume = 0.8
    project.sound.normalize = true
    expect(encodeReasons(project)).toEqual([
      'Separate audio',
      'Music track',
      'Muted audio',
      'Shot volume',
      'Loudness match',
    ])
  })

  it('matches text, captions and canvas reasons', () => {
    const project = cleanProject()
    project.text = { ...SAMPLE_TEXT, start: 0.2, end: 1.5, text: 'Hello' }
    project.captions = { style: 'Clean', cues: [{ ...SAMPLE_CUES[0]!, start: 0.2, end: 1.4 }] }
    project.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    expect(encodeReasons(project)).toEqual(['Text overlay', 'Captions', 'New canvas shape'])
  })

  it('ignores captions with zero cues and counts multiple stills', () => {
    const project = cleanProject()
    project.captions = { style: 'Clean', cues: [] }
    expect(encodeReasons(project)).toEqual([])

    const stills = cleanProject()
    stills.assets.push({
      ...stills.assets[0]!,
      id: 'a_img',
      kind: 'image',
      duration: 0,
      hasAudio: false,
    })
    stills.shots = [
      shot({ id: 'i1', assetId: 'a_img', start: 0, srcIn: 0, srcOut: 2, speed: 1, pitch: false }),
      shot({ id: 'i2', assetId: 'a_img', start: 2, srcIn: 0, srcOut: 3, speed: 1, pitch: false }),
    ]
    stills.audioClips = []
    expect(encodeReasons(stills)).toContain('2 still images')
  })

  it('matches the sample project edits', () => {
    expect(encodeReasons(sampleProject())).toEqual([
      '1 transition',
      'Text overlay',
      'Captions',
      'Music track',
      'Shot volume',
    ])
  })
})
