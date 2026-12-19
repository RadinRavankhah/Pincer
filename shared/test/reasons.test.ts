import { describe, expect, it } from 'vitest'
import { encodeReasons, fastEligible } from '../src/ffmpeg/reasons'
import { cleanProject, lookFor, SAMPLE_CUES, SAMPLE_TEXT, sampleProject, shot } from './fixtures'

describe('fastEligible', () => {
  it('accepts a clean, trim-only cut at MP4 1080p with default audio', () => {
    expect(fastEligible(cleanProject())).toBe(true)
  })

  it('rejects other export presets', () => {
    for (const presetId of ['mp4-720', 'mp3', 'gif'] as const) {
      const project = cleanProject()
      project.export.presetId = presetId
      expect(fastEligible(project)).toBe(false)
    }
  })

  it('rejects a changed canvas', () => {
    const project = cleanProject()
    project.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    expect(fastEligible(project)).toBe(false)
  })

  it('rejects any look, speed or transition', () => {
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
      shot({ id: 's_2', assetId: 'a_second', srcIn: 0, srcOut: 4, transition: 'crossfade' }),
    )
    expect(fastEligible(transitioned)).toBe(false)
  })

  it('rejects text and captions', () => {
    const text = cleanProject()
    text.text = { ...SAMPLE_TEXT, start: 0.5, end: 2 }
    expect(fastEligible(text)).toBe(false)

    const captions = cleanProject()
    captions.captions = { style: 'Clean', cues: [{ start: 0.2, end: 1.4, text: 'Hi' }] }
    expect(fastEligible(captions)).toBe(false)
  })

  it('rejects any audio mix work', () => {
    const music = cleanProject()
    music.assets.push({
      ...music.assets[0]!,
      id: 'a_music',
      kind: 'audio',
      name: 'music-bed.mp3',
      file: 'media/music-bed.mp3',
      duration: 20,
      hasAudio: true,
    })
    music.music = { assetId: 'a_music', volume: 0.3 }
    expect(fastEligible(music)).toBe(false)

    const volume = cleanProject()
    volume.sound.originalVolume = 0.8
    expect(fastEligible(volume)).toBe(false)

    const normalize = cleanProject()
    normalize.sound.normalize = true
    expect(fastEligible(normalize)).toBe(false)
  })

  it('rejects an empty project', () => {
    const empty = cleanProject()
    empty.shots = []
    expect(fastEligible(empty)).toBe(false)
  })
})

describe('encodeReasons', () => {
  it('lists nothing for a clean trim-only cut', () => {
    expect(encodeReasons(cleanProject())).toEqual([])
  })

  it('lists each kind of edit with plain wording and counts', () => {
    const project = cleanProject()
    project.shots[0]!.look = lookFor('Golden hour')
    expect(encodeReasons(project)).toEqual(['Look applied to 1 shot'])

    project.assets.push({ ...project.assets[0]!, id: 'a_second' })
    project.shots.push(
      shot({ id: 's_2', assetId: 'a_second', srcIn: 0, srcOut: 4, look: lookFor('B&W'), speed: 2 }),
    )
    expect(encodeReasons(project)).toEqual(['Look applied to 2 shots', 'Speed change'])
  })

  it('counts transitions', () => {
    const one = cleanProject()
    one.assets.push({ ...one.assets[0]!, id: 'a_second' })
    one.shots.push(
      shot({ id: 's_2', assetId: 'a_second', srcIn: 0, srcOut: 4, transition: 'zoom' }),
    )
    expect(encodeReasons(one)).toEqual(['1 transition'])

    const two = cleanProject()
    two.assets.push({ ...two.assets[0]!, id: 'a_second' }, { ...two.assets[0]!, id: 'a_third' })
    two.shots.push(
      shot({ id: 's_2', assetId: 'a_second', srcIn: 0, srcOut: 4, transition: 'zoom' }),
      shot({ id: 's_3', assetId: 'a_third', srcIn: 0, srcOut: 4, transition: 'whip' }),
    )
    expect(encodeReasons(two)).toEqual(['2 transitions'])
  })

  it('lists text, captions, canvas, music, volume and loudness', () => {
    const project = cleanProject()
    project.text = { ...SAMPLE_TEXT, start: 0.2, end: 1.5, text: 'Hello' }
    project.captions = { style: 'Clean', cues: [{ ...SAMPLE_CUES[0]!, start: 0.2, end: 1.4 }] }
    project.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    project.assets.push({
      ...project.assets[0]!,
      id: 'a_music',
      kind: 'audio',
      name: 'music-bed.mp3',
      file: 'media/music-bed.mp3',
      duration: 20,
      hasAudio: true,
    })
    project.music = { assetId: 'a_music', volume: 0.3 }
    project.sound.originalVolume = 0.8
    project.sound.normalize = true

    expect(encodeReasons(project)).toEqual([
      'Text overlay',
      'Captions',
      'New canvas shape',
      'Music track',
      'Shot volume',
      'Loudness match',
    ])
  })

  it('ignores captions with zero cues', () => {
    const project = cleanProject()
    project.captions = { style: 'Clean', cues: [] }
    expect(encodeReasons(project)).toEqual([])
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
