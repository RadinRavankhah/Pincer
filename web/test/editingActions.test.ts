import { createEmptyProject, layout, makeLook, type Project } from '@pincer/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../src/stores/project'

function videoAsset(id: string, hasAudio = true): Project['assets'][number] {
  return {
    id,
    kind: 'video',
    name: `${id}.mp4`,
    file: `media/${id}.mp4`,
    sizeBytes: 100,
    duration: 4,
    width: 1280,
    height: 720,
    fps: 30,
    hasAudio,
    proxy: { state: 'ready', file: `.cache/proxies/${id}.mp4` },
    sprite: { state: 'ready', cols: 10, rows: 1, file: `.cache/sprites/${id}.jpg` },
    waveform: { state: 'none' },
  }
}

function project(): Project {
  const doc = createEmptyProject({
    id: 'p_actions',
    name: 'Actions',
    now: '2026-01-01T00:00:00.000Z',
  })
  doc.assets = [videoAsset('a_1'), videoAsset('a_2')]
  doc.shots = doc.assets.map((asset, index) => ({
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
  doc.audioClips = doc.assets.map((asset, index) => ({
    id: `ac_${index + 1}`,
    assetId: asset.id,
    role: 'source' as const,
    start: index * 4,
    srcIn: 0,
    srcOut: 4,
    speed: 1,
    pitch: true,
    volume: 1,
    muted: false,
    linkedShotId: `s_${index + 1}`,
  }))
  return doc
}

beforeEach(() => useProjectStore.getState().load(project(), null))

describe('timeline document actions', () => {
  it('records a drag trim as one history action and syncs linked audio', () => {
    expect(useProjectStore.getState().trimShot('s_1', 'in', 0.5)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.srcIn).toBe(0.5)
    expect(useProjectStore.getState().project?.audioClips[0]?.srcIn).toBe(0.5)
    expect(useProjectStore.getState().currentLabel).toBe('Trimmed a shot')
    expect(useProjectStore.getState().past).toHaveLength(1)
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.shots[0]?.srcIn).toBe(0)
  })

  it('splits whichever shot is under the playhead and returns the right half', () => {
    const rightId = useProjectStore.getState().splitAt(4.5)
    expect(rightId).toBeTruthy()
    expect(useProjectStore.getState().project?.shots).toHaveLength(3)
    expect(useProjectStore.getState().project?.shots[1]).toMatchObject({ id: 's_2', srcOut: 0.5 })
    expect(useProjectStore.getState().project?.shots[2]).toMatchObject({
      id: rightId,
      start: 4.5,
      srcIn: 0.5,
      srcOut: 4,
    })
    expect(useProjectStore.getState().currentLabel).toBe('Split shot')
  })

  it('moves shots and audio clips to absolute starts and sets touching transitions', () => {
    expect(useProjectStore.getState().moveShot('s_2', 6)).toBe(true)
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.start)).toEqual([0, 6])
    expect(useProjectStore.getState().project?.audioClips[1]?.start).toBe(6)
    expect(layout(useProjectStore.getState().project!).total).toBe(10)
    expect(useProjectStore.getState().setTransition('s_2', 'crossfade')).toBe(false)
    expect(useProjectStore.getState().currentLabel).toBe('Moved shot')
    useProjectStore.getState().undo()

    expect(useProjectStore.getState().moveAudioClip('ac_1', 9)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.start).toBe(4)
    expect(useProjectStore.getState().project?.shots[1]?.start).toBe(9)
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.id)).toEqual(['s_2', 's_1'])
    expect(useProjectStore.getState().currentLabel).toBe('Moved audio clip')
    useProjectStore.getState().undo()

    expect(useProjectStore.getState().setTransition('s_2', 'crossfade')).toBe(true)
    expect(layout(useProjectStore.getState().project!).total).toBe(7.4)
    expect(useProjectStore.getState().currentLabel).toBe('Transition: Crossfade')
  })

  it('closes the gap before a shot as one history action and undoes it', () => {
    expect(useProjectStore.getState().moveShot('s_2', 6)).toBe(true)
    expect(useProjectStore.getState().closeGapBeforeShot('s_2')).toEqual({
      gap: 2,
      closed: true,
      blockedBy: null,
    })
    expect(useProjectStore.getState().project?.shots.map((item) => item.start)).toEqual([0, 4])
    expect(useProjectStore.getState().project?.audioClips[1]?.start).toBe(4)
    expect(useProjectStore.getState().currentLabel).toBe('Closed gap')
    expect(useProjectStore.getState().past).toHaveLength(2)
    useProjectStore.getState().undo()
    expect(useProjectStore.getState().project?.shots.map((item) => item.start)).toEqual([0, 6])
  })

  it('sets speed and pitch only on video shots and trims at the playhead', () => {
    expect(useProjectStore.getState().setSpeed('s_1', 2)).toBe(true)
    expect(layout(useProjectStore.getState().project!).shots[0]?.duration).toBe(2)
    expect(useProjectStore.getState().project?.audioClips[0]?.speed).toBe(2)
    expect(useProjectStore.getState().setPitch('s_1', false)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.pitch).toBe(false)
    expect(useProjectStore.getState().project?.audioClips[0]?.pitch).toBe(false)
    expect(useProjectStore.getState().trimAt('s_1', 'out', 1.5)).toBe(true)
    expect(useProjectStore.getState().project?.shots[0]?.srcOut).toBe(3)
  })

  it('mutes, unlinks and removes audio clips, and cascades linked audio on shot removal', () => {
    const store = useProjectStore.getState()
    expect(store.setAudioClipMuted('ac_1', true)).toBe(true)
    expect(useProjectStore.getState().project?.audioClips[0]?.muted).toBe(true)

    expect(store.unlinkAudioClip('ac_1')).toBe(true)
    expect(useProjectStore.getState().project?.audioClips[0]?.linkedShotId).toBeNull()

    useProjectStore.getState().removeShot('s_2')
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.id)).toEqual(['s_1'])
    expect(useProjectStore.getState().project?.audioClips.map((clip) => clip.id)).toEqual(['ac_1'])

    useProjectStore.getState().removeAudioClip('ac_1')
    expect(useProjectStore.getState().project?.audioClips).toEqual([])
    expect(useProjectStore.getState().project?.shots).toHaveLength(1)
  })

  it('blocks removing linked audio until unlinked; shot removal still cascades its linked audio', () => {
    const store = useProjectStore.getState()
    expect(store.removeAudioClip('ac_1')).toBe(false)
    expect(useProjectStore.getState().project?.audioClips).toHaveLength(2)
    expect(useProjectStore.getState().project?.shots).toHaveLength(2)
    expect(store.unlinkAudioClip('ac_1')).toBe(true)
    expect(useProjectStore.getState().removeAudioClip('ac_1')).toBe(true)
    expect(useProjectStore.getState().project?.audioClips.map((clip) => clip.id)).toEqual(['ac_2'])
    expect(useProjectStore.getState().project?.shots).toHaveLength(2)
    useProjectStore.getState().removeShot('s_2')
    expect(useProjectStore.getState().project?.shots.map((shot) => shot.id)).toEqual(['s_1'])
    expect(useProjectStore.getState().project?.audioClips).toEqual([])
  })

  it('adds music as a positioned audio clip and clears every music clip', () => {
    const doc = useProjectStore.getState().project
    if (!doc) throw new Error('project missing')
    const musicAsset = {
      ...videoAsset('a_music'),
      kind: 'audio' as const,
      name: 'music.mp3',
      file: 'media/music.mp3',
      duration: 20,
      width: 0,
      height: 0,
      fps: 0,
      proxy: { state: 'none' as const },
      sprite: { state: 'none' as const, cols: 0, rows: 0 },
    }
    doc.assets.push(musicAsset)
    useProjectStore.getState().load(doc, null)
    expect(useProjectStore.getState().setMusic(musicAsset)).toBe(true)
    const music = useProjectStore
      .getState()
      .project?.audioClips.find((clip) => clip.role === 'music')
    expect(music).toMatchObject({ assetId: 'a_music', start: 0, srcOut: 8, volume: 0.6 })
    expect(layout(useProjectStore.getState().project!).total).toBe(8)
    useProjectStore.getState().clearMusic()
    expect(
      useProjectStore.getState().project?.audioClips.some((clip) => clip.role === 'music'),
    ).toBe(false)
  })

  it('adds stills with a 4 s default and rejects speed changes on them', () => {
    const doc = useProjectStore.getState().project
    if (!doc) throw new Error('project missing')
    const imageAsset = {
      ...videoAsset('a_img', false),
      kind: 'image' as const,
      name: 'still.png',
      file: 'media/still.png',
      duration: 0,
      width: 640,
      height: 360,
      fps: 0,
      proxy: { state: 'none' as const },
      sprite: { state: 'none' as const, cols: 0, rows: 0 },
    }
    doc.assets.push(imageAsset)
    useProjectStore.getState().load(doc, null)
    expect(useProjectStore.getState().addShot(imageAsset)).toBe(true)
    const still = useProjectStore.getState().project?.shots.find((shot) => shot.assetId === 'a_img')
    expect(still).toMatchObject({ start: 8, srcIn: 0, srcOut: 4, speed: 1 })
    expect(useProjectStore.getState().setSpeed(still?.id ?? '', 2)).toBe(false)
    expect(useProjectStore.getState().project?.audioClips).toHaveLength(2)
  })
})

describe('wave c freeform timeline actions', () => {
  function withMusicAsset(): Project {
    const doc = project()
    doc.assets.push({
      ...videoAsset('a_music', false),
      kind: 'audio',
      name: 'music.mp3',
      file: 'media/music.mp3',
      duration: 12,
      width: 0,
      height: 0,
      fps: 0,
      proxy: { state: 'none' },
      sprite: { state: 'none', cols: 0, rows: 0 },
    })
    return doc
  }

  it('drops shots at absolute times, rejects overlaps, and drops audio clips at times', () => {
    const doc = withMusicAsset()
    useProjectStore.getState().load(doc, null)
    expect(useProjectStore.getState().addShotAt(doc.assets[0]!, 11)).toBe(true)
    const added = useProjectStore.getState().project?.shots.at(-1)
    expect(added).toMatchObject({ assetId: 'a_1', start: 11, srcOut: 4 })
    expect(useProjectStore.getState().project?.audioClips.at(-1)).toMatchObject({
      assetId: 'a_1',
      role: 'source',
      start: 11,
      linkedShotId: added?.id,
    })
    expect(useProjectStore.getState().addShotAt(doc.assets[0]!, 12)).toBe(false)
    expect(useProjectStore.getState().addShotAt(doc.assets[0]!, 15)).toBe(true)

    expect(useProjectStore.getState().addAudioAt(doc.assets[2]!, 7)).toBe(true)
    const music = useProjectStore
      .getState()
      .project?.audioClips.find((clip) => clip.role === 'music')
    expect(music).toMatchObject({ assetId: 'a_music', start: 7, srcOut: 12, linkedShotId: null })
    expect(useProjectStore.getState().addAudioAt(doc.assets[0]!, 2)).toBe(true)
    const loose = useProjectStore
      .getState()
      .project?.audioClips.filter((clip) => clip.linkedShotId === null)
    expect(
      loose?.some((clip) => clip.assetId === 'a_1' && clip.start === 2 && clip.role === 'source'),
    ).toBe(true)
  })

  it('moves and trims audio, text and caption cues with history labels', () => {
    const doc = withMusicAsset()
    useProjectStore.getState().load(doc, null)
    expect(useProjectStore.getState().addAudioAt(doc.assets[2]!, 2)).toBe(true)
    const music = useProjectStore
      .getState()
      .project?.audioClips.find((clip) => clip.role === 'music')
    if (!music) throw new Error('music missing')
    expect(useProjectStore.getState().trimAudioClip(music.id, 'out', -4)).toBe(true)
    expect(
      useProjectStore.getState().project?.audioClips.find((clip) => clip.id === music.id)?.srcOut,
    ).toBe(8)
    expect(useProjectStore.getState().moveAudioClip(music.id, 5)).toBe(true)
    expect(useProjectStore.getState().currentLabel).toBe('Moved audio clip')
    useProjectStore.getState().undo()
    expect(
      useProjectStore.getState().project?.audioClips.find((clip) => clip.id === music.id)?.start,
    ).toBe(2)

    useProjectStore.getState().addText(0)
    expect(useProjectStore.getState().moveText(3)).toBe(true)
    expect(useProjectStore.getState().currentLabel).toBe('Moved text overlay')
    expect(useProjectStore.getState().trimText('out', 6)).toBe(true)
    expect(useProjectStore.getState().project?.text).toMatchObject({ start: 3, end: 6 })
    expect(useProjectStore.getState().currentLabel).toBe('Trimmed text overlay')

    useProjectStore.getState().importCaptions([
      { start: 0, end: 2, text: 'One' },
      { start: 3, end: 5, text: 'Two' },
    ])
    expect(useProjectStore.getState().moveCaptionCue(1, 4)).toBe(true)
    expect(useProjectStore.getState().project?.captions?.cues[1]).toMatchObject({
      start: 4,
      end: 6,
    })
    expect(useProjectStore.getState().trimCaptionCue(1, 'in', 5)).toBe(true)
    expect(useProjectStore.getState().project?.captions?.cues[1]).toMatchObject({
      start: 5,
      end: 6,
    })
    expect(useProjectStore.getState().currentLabel).toBe('Trimmed caption')
  })
})
