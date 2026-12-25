import { describe, expect, it } from 'vitest'
import {
  addMusicClipToProject,
  addShotToProject,
  addSourceAudioClipToProject,
  closeGapBeforeShot,
  gapBeforeShot,
  moveAudioClipTo,
  moveCaptionCue,
  moveShotTo,
  moveTextTo,
  muteAudioClip,
  removeAudioClipFromProject,
  removeShotFromProject,
  setAudioClipVolume,
  setShotFit,
  setShotPitch,
  setShotSpeed,
  setShotTransition,
  shotAtTime,
  sourceAudioForShot,
  splitShotAt,
  trimAudioClip,
  trimCaptionCue,
  trimShot,
  trimShotAt,
  trimText,
  unlinkAudio,
} from '../src/editing'
import { layout } from '../src/layout'
import { createEmptyProject, type Project, parseProject } from '../src/project'
import { audioAsset, audioClip, imageAsset, shot, sourceClip, videoAsset } from './fixtures'

function catalogue(): Pick<Project, 'assets'> {
  return {
    assets: [
      videoAsset({ id: 'a', name: 'a.mp4', file: 'media/a.mp4', duration: 10 }),
      videoAsset({ id: 'b', name: 'b.mp4', file: 'media/b.mp4', duration: 10 }),
      videoAsset({ id: 'c', name: 'c.mp4', file: 'media/c.mp4', duration: 10 }),
      imageAsset({ id: 'img', name: 'img.png', file: 'media/img.png' }),
      audioAsset({ id: 'm', name: 'm.mp3', file: 'media/m.mp3', duration: 20 }),
    ],
  }
}

function projectWithGap(): Project {
  const project = createEmptyProject({
    id: 'p_edit',
    name: 'Edit test',
    now: '2026-01-01T00:00:00.000Z',
  })
  project.assets = catalogue().assets
  project.shots = [
    shot({ id: 's_a', assetId: 'a', start: 0, srcIn: 0, srcOut: 4 }),
    shot({ id: 's_b', assetId: 'b', start: 6, srcIn: 1, srcOut: 4 }),
  ]
  project.audioClips = [
    sourceClip({ id: 'au_a', assetId: 'a', start: 0, srcIn: 0, srcOut: 4, linkedShotId: 's_a' }),
    sourceClip({ id: 'au_b', assetId: 'b', start: 6, srcIn: 1, srcOut: 4, linkedShotId: 's_b' }),
  ]
  return project
}

function touchingProject(): Project {
  const project = createEmptyProject({ id: 'p_touch', now: '2026-01-01T00:00:00.000Z' })
  project.assets = catalogue().assets
  project.shots = [
    shot({ id: 's_a', assetId: 'a', start: 0, srcIn: 0, srcOut: 4 }),
    shot({ id: 's_b', assetId: 'b', start: 4, srcIn: 0, srcOut: 4 }),
    shot({ id: 's_c', assetId: 'c', start: 8, srcIn: 0, srcOut: 4 }),
  ]
  project.audioClips = [
    sourceClip({ id: 'au_a', assetId: 'a', start: 0, srcIn: 0, srcOut: 4, linkedShotId: 's_a' }),
    sourceClip({ id: 'au_b', assetId: 'b', start: 4, srcIn: 0, srcOut: 4, linkedShotId: 's_b' }),
    sourceClip({ id: 'au_c', assetId: 'c', start: 8, srcIn: 0, srcOut: 4, linkedShotId: 's_c' }),
  ]
  return project
}

describe('adding media', () => {
  it('appends videos with linked source audio', () => {
    const project = createEmptyProject({ id: 'p_add' })
    project.assets = catalogue().assets
    const first = addShotToProject(project, project.assets[0]!)
    expect(first).toMatchObject({ assetId: 'a', start: 0, srcIn: 0, srcOut: 10 })
    const linked = sourceAudioForShot(project, first!.id)
    expect(linked).toMatchObject({ start: 0, srcIn: 0, srcOut: 10, linkedShotId: first!.id })
    const second = addShotToProject(project, project.assets[0]!)
    expect(second?.start).toBe(10)
    expect(project.audioClips).toHaveLength(2)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('adds a 4 s still at the end with no audio and no speed', () => {
    const project = createEmptyProject({ id: 'p_still' })
    project.assets = catalogue().assets
    const stillAsset = project.assets.find((asset) => asset.id === 'img')!
    const still = addShotToProject(project, stillAsset)
    expect(still).toMatchObject({ start: 0, srcIn: 0, srcOut: 4, speed: 1, pitch: false })
    expect(project.audioClips).toEqual([])
    expect(() => parseProject(project)).not.toThrow()
  })

  it('adds music clips positioned on the audio track', () => {
    const project = createEmptyProject({ id: 'p_music' })
    project.assets = catalogue().assets
    const musicAsset = project.assets.find((asset) => asset.id === 'm')!
    const clip = addMusicClipToProject(project, musicAsset, { start: 2, duration: 5, volume: 0.4 })
    expect(clip).toMatchObject({ role: 'music', start: 2, srcIn: 0, srcOut: 5, volume: 0.4 })
    expect(layout(project).total).toBe(7)
    expect(() => parseProject(project)).not.toThrow()
  })
})

it('toggles still fit between cover crop and contain letterbox', () => {
  const project = createEmptyProject({ id: 'p_fit', now: '2026-01-01T00:00:00.000Z' })
  project.assets = catalogue().assets
  const stillAsset = project.assets.find((asset) => asset.id === 'img')!
  const videoAssetItem = project.assets.find((asset) => asset.id === 'a')!
  const still = addShotToProject(project, stillAsset)!
  const video = addShotToProject(project, videoAssetItem)!
  expect(still.fit).toBe('cover')
  expect(setShotFit(project, still.id, 'contain')).toBe(true)
  expect(still.fit).toBe('contain')
  expect(setShotFit(project, still.id, 'contain')).toBe(false)
  expect(setShotFit(project, video.id, 'contain')).toBe(false)
  expect(video.fit).toBeUndefined()
  expect(() => parseProject(project)).not.toThrow()
  expect(setShotFit(project, still.id, 'cover')).toBe(true)
  expect(still.fit).toBe('cover')
})

describe('non-rippling trims', () => {
  it('trims the out edge and leaves a gap before the next shot', () => {
    const project = touchingProject()
    expect(trimShot(project, 's_a', 'out', -1)).toBe(true)
    expect(project.shots[0]).toMatchObject({ start: 0, srcIn: 0, srcOut: 3 })
    expect(project.shots[1]?.start).toBe(4)
    expect(project.audioClips[0]).toMatchObject({ srcOut: 3, start: 0 })
    expect(project.audioClips[1]?.start).toBe(4)
    expect(layout(project).total).toBe(12)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('trims the in edge, moving the start and keeping the right end fixed', () => {
    const project = projectWithGap()
    expect(trimShot(project, 's_b', 'in', 1)).toBe(true)
    expect(project.shots[0]?.start).toBe(0)
    expect(project.shots[1]).toMatchObject({ start: 7, srcIn: 2, srcOut: 4 })
    expect(project.audioClips[1]).toMatchObject({ start: 7, srcIn: 2, srcOut: 4 })
    expect(() => parseProject(project)).not.toThrow()
  })

  it('clamps the in edge at zero and prevents overlapping the previous shot', () => {
    const project = touchingProject()
    expect(trimShot(project, 's_a', 'in', -100)).toBe(false)
    expect(project.shots[0]?.start).toBe(0)
    expect(project.shots[0]?.srcIn).toBe(0)
    expect(trimShot(project, 's_b', 'in', -100)).toBe(false)
    expect(project.shots[1]?.start).toBe(4)
  })

  it('extends and shrinks still images from both edges', () => {
    const project = createEmptyProject({ id: 'p_img' })
    project.assets = catalogue().assets
    project.shots = [
      shot({ id: 's_img', assetId: 'img', start: 2, srcIn: 0, srcOut: 4, speed: 1, pitch: false }),
    ]
    expect(trimShot(project, 's_img', 'out', 1)).toBe(true)
    expect(project.shots[0]).toMatchObject({ start: 2, srcIn: 0, srcOut: 5 })
    expect(trimShot(project, 's_img', 'in', 1)).toBe(true)
    expect(project.shots[0]).toMatchObject({ start: 3, srcIn: 0, srcOut: 4 })
    expect(trimShot(project, 's_img', 'in', -2)).toBe(true)
    expect(project.shots[0]).toMatchObject({ start: 1, srcIn: 0, srcOut: 6 })
    project.shots[0]!.start = 0
    project.shots[0]!.srcOut = 4
    expect(trimShot(project, 's_img', 'out', 1000)).toBe(true)
    expect(project.shots[0]?.srcOut).toBe(300)
    expect(setShotSpeed(project, 's_img', 2)).toBe(false)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('trims at absolute playhead times', () => {
    const project = touchingProject()
    expect(trimShotAt(project, 's_b', 'in', 5)).toBe(true)
    expect(project.shots[1]).toMatchObject({ start: 5, srcIn: 1, srcOut: 4 })
    expect(trimShotAt(project, 's_b', 'out', 7)).toBe(true)
    expect(project.shots[1]?.srcOut).toBe(3)
    expect(trimShotAt(project, 's_b', 'in', 9)).toBe(false)
    expect(() => parseProject(project)).not.toThrow()
  })
})

describe('split, remove and move', () => {
  it('splits a linked video into two linked pairs', () => {
    const project = touchingProject()
    const rightId = splitShotAt(project, 's_a', 2)
    expect(rightId).toBeTruthy()
    expect(project.shots).toHaveLength(4)
    expect(project.shots[0]).toMatchObject({ id: 's_a', start: 0, srcIn: 0, srcOut: 2 })
    expect(project.shots[1]).toMatchObject({
      id: rightId,
      start: 2,
      srcIn: 2,
      srcOut: 4,
      transition: null,
    })
    const leftClip = sourceAudioForShot(project, 's_a')
    const rightClip = sourceAudioForShot(project, rightId!)
    expect(leftClip).toMatchObject({ srcIn: 0, srcOut: 2, linkedShotId: 's_a' })
    expect(rightClip).toMatchObject({ start: 2, srcIn: 2, srcOut: 4, linkedShotId: rightId })
    expect(() => parseProject(project)).not.toThrow()
  })

  it('splits a still at a timeline time into two stills', () => {
    const project = createEmptyProject({ id: 'p_img' })
    project.assets = catalogue().assets
    project.shots = [
      shot({ id: 's_img', assetId: 'img', start: 2, srcIn: 0, srcOut: 4, speed: 1, pitch: false }),
    ]
    const right = splitShotAt(project, 's_img', 4)
    expect(right).toBeTruthy()
    expect(project.shots[0]).toMatchObject({ start: 2, srcIn: 0, srcOut: 2, speed: 1 })
    expect(project.shots[1]).toMatchObject({
      start: 4,
      srcIn: 0,
      srcOut: 2,
      speed: 1,
      pitch: false,
    })
    expect(() => parseProject(project)).not.toThrow()
  })

  it('refuses splits that are too close to either edge', () => {
    const project = touchingProject()
    expect(splitShotAt(project, 's_a', 0.1)).toBeNull()
    expect(splitShotAt(project, 's_a', 3.9)).toBeNull()
    expect(project.shots).toHaveLength(3)
  })

  it('removes a shot and its linked audio without moving neighbours', () => {
    const project = projectWithGap()
    expect(removeShotFromProject(project, 's_a')).toBe(true)
    expect(project.shots.map((s) => s.id)).toEqual(['s_b'])
    expect(project.shots[0]?.start).toBe(6)
    expect(project.audioClips.map((c) => c.id)).toEqual(['au_b'])
    expect(layout(project).total).toBe(9)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('blocks deleting linked audio until unlinked; deleting music only removes the clip', () => {
    const project = projectWithGap()
    expect(removeAudioClipFromProject(project, 'au_b')).toBe(false)
    expect(project.shots.map((s) => s.id)).toEqual(['s_a', 's_b'])
    expect(project.audioClips.map((c) => c.id)).toEqual(['au_a', 'au_b'])
    expect(unlinkAudio(project, 'au_b')).toBe(true)
    expect(removeAudioClipFromProject(project, 'au_b')).toBe(true)
    expect(project.shots).toHaveLength(2)
    expect(project.audioClips.map((clip) => clip.id)).toEqual(['au_a'])
    project.audioClips.push(audioClip({ id: 'ac_m', assetId: 'm', srcOut: 10 }))
    expect(removeAudioClipFromProject(project, 'ac_m')).toBe(true)
    expect(project.audioClips.map((clip) => clip.id)).toEqual(['au_a'])
    expect(project.shots).toHaveLength(2)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('moves shots into gaps, rejects overlaps, and moves linked audio', () => {
    const project = projectWithGap()
    expect(moveShotTo(project, 's_a', 1)).toBe(true)
    expect(project.shots[0]).toMatchObject({ id: 's_a', start: 1 })
    expect(project.audioClips[0]).toMatchObject({ start: 1, linkedShotId: 's_a' })
    expect(moveShotTo(project, 's_a', 3)).toBe(false)
    expect(project.shots[0]?.start).toBe(1)
    expect(moveShotTo(project, 's_b', 7)).toBe(true)
    expect(project.audioClips[1]?.start).toBe(7)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('moving linked audio moves the video unless unlinked', () => {
    const project = projectWithGap()
    expect(moveAudioClipTo(project, 'au_a', 2)).toBe(true)
    expect(project.shots[0]?.start).toBe(2)
    expect(unlinkAudio(project, 'au_a')).toBe(true)
    expect(moveAudioClipTo(project, 'au_a', 1)).toBe(true)
    expect(project.audioClips[0]?.linkedShotId).toBeNull()
    expect(project.shots[0]?.start).toBe(2)
    expect(project.audioClips[0]?.start).toBe(1)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('mutes and sets volume on clips', () => {
    const project = projectWithGap()
    expect(muteAudioClip(project, 'au_a', true)).toBe(true)
    expect(project.audioClips[0]?.muted).toBe(true)
    expect(setAudioClipVolume(project, 'au_a', 0.35)).toBe(true)
    expect(project.audioClips[0]?.volume).toBe(0.35)
    expect(setAudioClipVolume(project, 'au_a', 5)).toBe(true)
    expect(project.audioClips[0]?.volume).toBe(1)
    expect(() => parseProject(project)).not.toThrow()
  })
})

describe('speed, pitch and transitions', () => {
  it('speed changes linked audio and rejects collisions with non-transition neighbours', () => {
    const project = projectWithGap()
    expect(setShotSpeed(project, 's_a', 2)).toBe(true)
    expect(project.shots[0]?.speed).toBe(2)
    expect(project.audioClips[0]).toMatchObject({ speed: 2, linkedShotId: 's_a' })
    expect(layout(project).total).toBe(9)
    expect(setShotSpeed(project, 's_a', 0.5)).toBe(false)
    expect(project.shots[0]?.speed).toBe(2)
    expect(setShotPitch(project, 's_a', false)).toBe(true)
    expect(project.audioClips[0]?.pitch).toBe(false)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('applies and clears a transition on a touching seam', () => {
    const project = touchingProject()
    expect(setShotTransition(project, 's_b', 'crossfade')).toBe(true)
    expect(project.shots[1]?.start).toBeCloseTo(3.4, 6)
    expect(project.audioClips[1]?.start).toBeCloseTo(3.4, 6)
    expect(layout(project).total).toBe(12)
    expect(() => parseProject(project)).not.toThrow()

    expect(setShotTransition(project, 's_b', null)).toBe(true)
    expect(project.shots[1]?.start).toBe(4)
    expect(project.audioClips[1]?.start).toBe(4)
    expect(layout(project).total).toBe(12)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('refuses transitions across a gap and on the first shot', () => {
    const project = projectWithGap()
    expect(setShotTransition(project, 's_b', 'zoom')).toBe(false)
    expect(setShotTransition(project, 's_a', 'zoom')).toBe(false)
    expect(project.shots[1]?.transition).toBeNull()
  })

  it('settles successors when clearing a transition pushes into them', () => {
    const project = touchingProject()
    expect(setShotTransition(project, 's_b', 'crossfade')).toBe(true)
    // s_c was touching s_b's end at 7.4.
    project.shots[2]!.start = 7.4
    project.audioClips[2]!.start = 7.4
    expect(() => parseProject(project)).not.toThrow()
    expect(setShotTransition(project, 's_b', null)).toBe(true)
    expect(project.shots[1]?.start).toBe(4)
    expect(project.shots[2]?.start).toBe(8)
    expect(project.audioClips[2]?.start).toBe(8)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('recomputes downstream transitions when trimming a transitioned clip edge', () => {
    const project = touchingProject()
    expect(setShotTransition(project, 's_b', 'crossfade')).toBe(true)
    project.shots[2]!.start = 7.4
    project.audioClips[2]!.start = 7.4
    project.shots[2]!.transition = 'zoom'
    expect(trimShot(project, 's_a', 'out', -1)).toBe(true)
    expect(project.shots[0]?.srcOut).toBe(3)
    expect(project.shots[1]?.start).toBeCloseTo(2.4, 6)
    expect(project.shots[2]?.start).toBeCloseTo(5.8, 6)
    expect(() => parseProject(project)).not.toThrow()
  })
})

describe('still fit validation', () => {
  it('rejects contain fit on video shots', () => {
    const project = touchingProject()
    project.shots[0]!.fit = 'contain'
    expect(() => parseProject(project)).toThrow(/Only still images/)
  })
})

describe('closing visual gaps', () => {
  it('pulls later shots, linked audio and anchored audio/text/captions left by the gap', () => {
    const project = projectWithGap()
    project.audioClips.push(audioClip({ id: 'ac_m', assetId: 'm', start: 6, srcIn: 0, srcOut: 3 }))
    project.text = {
      text: 'After',
      style: 'Clean',
      size: 46,
      color: '#F2ECDF',
      x: 0.5,
      y: 0.2,
      start: 7,
      end: 8,
    }
    project.captions = {
      style: 'Clean',
      cues: [
        { start: 6, end: 7, text: 'After gap' },
        { start: 7.5, end: 8.5, text: 'Later' },
      ],
    }
    expect(gapBeforeShot(project, 's_b')).toBe(2)
    expect(closeGapBeforeShot(project, 's_b')).toEqual({
      gap: 2,
      closed: true,
      blockedBy: null,
    })
    expect(project.shots.map((item) => item.start)).toEqual([0, 4])
    expect(project.audioClips.find((clip) => clip.id === 'au_b')?.start).toBe(4)
    expect(project.audioClips.find((clip) => clip.id === 'ac_m')?.start).toBe(4)
    expect(project.text).toMatchObject({ start: 5, end: 6 })
    expect(project.captions?.cues).toEqual([
      { start: 4, end: 5, text: 'After gap' },
      { start: 5.5, end: 6.5, text: 'Later' },
    ])
    expect(layout(project).total).toBe(7)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('closes a leading gap and shifts overlays anchored at the first shot', () => {
    const project = createEmptyProject({ id: 'p_lead', now: '2026-01-01T00:00:00.000Z' })
    project.assets = catalogue().assets
    project.shots = [shot({ id: 's_a', assetId: 'a', start: 2, srcIn: 0, srcOut: 4 })]
    project.audioClips = [
      sourceClip({ id: 'au_a', assetId: 'a', start: 2, srcIn: 0, srcOut: 4, linkedShotId: 's_a' }),
    ]
    project.text = {
      text: 'Lead',
      style: 'Clean',
      size: 46,
      color: '#F2ECDF',
      x: 0.5,
      y: 0.2,
      start: 3,
      end: 4,
    }
    project.captions = { style: 'Clean', cues: [{ start: 2.5, end: 3.5, text: 'Lead cue' }] }
    expect(gapBeforeShot(project, 's_a')).toBe(2)
    expect(closeGapBeforeShot(project, 's_a')).toEqual({ gap: 2, closed: true, blockedBy: null })
    expect(project.shots[0]?.start).toBe(0)
    expect(project.audioClips[0]?.start).toBe(0)
    expect(project.text).toMatchObject({ start: 1, end: 2 })
    expect(project.captions?.cues[0]).toEqual({ start: 0.5, end: 1.5, text: 'Lead cue' })
    expect(layout(project).total).toBe(4)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('refuses to close a gap crossed by a caption and leaves the timeline untouched', () => {
    const project = projectWithGap()
    project.captions = { style: 'Clean', cues: [{ start: 4.5, end: 5.5, text: 'In gap' }] }
    expect(closeGapBeforeShot(project, 's_b')).toEqual({
      gap: 2,
      closed: false,
      blockedBy: 'caption',
    })
    expect(project.shots[1]?.start).toBe(6)
    expect(project.audioClips[1]?.start).toBe(6)
    expect(closeGapBeforeShot(project, 's_a')).toEqual({
      gap: 0,
      closed: false,
      blockedBy: null,
    })
  })
})

describe('timeline lookup', () => {
  it('finds the shot at an absolute time and returns null in gaps', () => {
    const project = projectWithGap()
    expect(shotAtTime(project, 2)?.shot.id).toBe('s_a')
    expect(shotAtTime(project, 5)).toBeNull()
    expect(shotAtTime(project, 7)?.shot.id).toBe('s_b')
  })
})

describe('Wave C freeform timeline edits', () => {
  function deck(): Project {
    const project = createEmptyProject({ id: 'p_deck', now: '2026-01-01T00:00:00.000Z' })
    project.assets = catalogue().assets
    project.shots = [shot({ id: 's_a', assetId: 'a', start: 0, srcIn: 0, srcOut: 4 })]
    project.audioClips = [
      sourceClip({ id: 'au_a', assetId: 'a', start: 0, srcIn: 0, srcOut: 4, linkedShotId: 's_a' }),
      audioClip({ id: 'au_m', assetId: 'm', start: 2, srcIn: 0, srcOut: 6 }),
    ]
    project.text = {
      text: 'Title',
      style: 'Clean',
      size: 46,
      color: '#F2ECDF',
      x: 0.5,
      y: 0.2,
      start: 1,
      end: 5,
    }
    project.captions = {
      style: 'Clean',
      cues: [
        { start: 0, end: 2, text: 'One' },
        { start: 3, end: 5, text: 'Two' },
      ],
    }
    return project
  }

  it('trims unlinked audio and music edges while linked audio refuses independent trims', () => {
    const project = deck()
    expect(trimAudioClip(project, 'au_a', 'out', 1)).toBe(false)
    expect(trimAudioClip(project, 'au_m', 'out', -2)).toBe(true)
    expect(project.audioClips[1]).toMatchObject({ start: 2, srcIn: 0, srcOut: 4 })
    expect(trimAudioClip(project, 'au_m', 'in', 1.5)).toBe(true)
    expect(project.audioClips[1]).toMatchObject({ start: 3.5, srcIn: 1.5, srcOut: 4 })
    expect(trimAudioClip(project, 'au_m', 'in', 100)).toBe(true)
    expect(project.audioClips[1]).toMatchObject({ start: 5.7, srcIn: 3.7, srcOut: 4 })
    expect(trimAudioClip(project, 'au_m', 'out', -100)).toBe(false)
    expect(trimAudioClip(project, 'au_m', 'out', 100)).toBe(true)
    expect(project.audioClips[1]?.srcOut).toBe(20)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('adds unlinked source-audio clips for video assets and rejects silent or music assets', () => {
    const project = deck()
    const video = project.assets.find((asset) => asset.id === 'a')
    const music = project.assets.find((asset) => asset.id === 'm')
    if (!video || !music) throw new Error('fixture assets missing')
    const clip = addSourceAudioClipToProject(project, video, { start: 8, duration: 3 })
    expect(clip).toMatchObject({
      assetId: 'a',
      role: 'source',
      start: 8,
      srcOut: 3,
      linkedShotId: null,
      volume: 1,
    })
    expect(addSourceAudioClipToProject(project, music, { start: 0 })).toBeNull()
    expect(
      addSourceAudioClipToProject(project, { ...video, hasAudio: false }, { start: 0 }),
    ).toBeNull()
    expect(() => parseProject(project)).not.toThrow()
  })

  it('moves and trims the text overlay without touching other elements', () => {
    const project = deck()
    expect(moveTextTo(project, 4)).toBe(true)
    expect(project.text).toMatchObject({ start: 4, end: 8 })
    expect(trimText(project, 'in', 5)).toBe(true)
    expect(project.text).toMatchObject({ start: 5, end: 8 })
    expect(trimText(project, 'out', 10)).toBe(true)
    expect(project.text).toMatchObject({ start: 5, end: 10 })
    expect(trimText(project, 'in', 100)).toBe(true)
    expect(project.text?.start).toBe(9.9)
    expect(trimText(project, 'in', -1)).toBe(true)
    expect(project.text?.start).toBe(0)
    expect(moveTextTo(project, -5)).toBe(false)
    expect(project.text?.start).toBe(0)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('moves and trims caption cues between their neighbours', () => {
    const project = deck()
    expect(moveCaptionCue(project, 1, 5)).toBe(true)
    expect(project.captions?.cues[1]).toMatchObject({ start: 5, end: 7 })
    expect(moveCaptionCue(project, 1, 1)).toBe(true)
    expect(project.captions?.cues[1]).toMatchObject({ start: 2, end: 4 })
    expect(trimCaptionCue(project, 1, 'in', 3)).toBe(true)
    expect(project.captions?.cues[1]).toMatchObject({ start: 3, end: 4 })
    expect(trimCaptionCue(project, 1, 'out', 9)).toBe(true)
    expect(project.captions?.cues[1]).toMatchObject({ start: 3, end: 9 })
    expect(trimCaptionCue(project, 0, 'out', 5)).toBe(true)
    expect(project.captions?.cues[0]).toMatchObject({ start: 0, end: 3 })
    expect(trimCaptionCue(project, 0, 'out', 5)).toBe(false)
    expect(() => parseProject(project)).not.toThrow()
  })
})
