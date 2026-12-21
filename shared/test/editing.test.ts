import { describe, expect, it } from 'vitest'
import {
  clampOverlaysToCut,
  removeShotFromProject,
  reorderShot,
  setShotSpeed,
  setShotTransition,
  shotAtTime,
  splitShotAt,
  trimShot,
  trimShotAt,
} from '../src/editing'
import { layout } from '../src/layout'
import { makeLook } from '../src/looks'
import { createEmptyProject, type Project, parseProject } from '../src/project'

function projectWithShots(): Project {
  const project = createEmptyProject({
    id: 'p_edit',
    name: 'Edit test',
    now: '2026-01-01T00:00:00.000Z',
  })
  project.assets = ['a', 'b', 'c'].map((id) => ({
    id,
    kind: 'video' as const,
    name: `${id}.mp4`,
    file: `media/${id}.mp4`,
    sizeBytes: 1000,
    duration: 10,
    width: 1280,
    height: 720,
    fps: 30,
    hasAudio: true,
    proxy: { state: 'ready' as const, file: `.cache/proxies/${id}.mp4` },
    sprite: { state: 'ready' as const, cols: 10, rows: 1, file: `.cache/sprites/${id}.jpg` },
    waveform: { state: 'none' as const },
  }))
  project.shots = ['a', 'b', 'c'].map((assetId, index) => ({
    id: `s_${index}`,
    assetId,
    srcIn: 0,
    srcOut: 4,
    speed: 1,
    pitch: true,
    look: { preset: 'Original', ...makeLook('Original') },
    transition: index === 1 ? ('crossfade' as const) : null,
  }))
  return project
}

describe('trimShot', () => {
  it('trims in source seconds and respects speed only in timeline math', () => {
    const project = projectWithShots()
    const shot = project.shots[0]!
    shot.srcIn = 1
    shot.srcOut = 9
    shot.speed = 2

    expect(trimShot(project, shot.id, 'in', 2)).toBe(true)
    expect(shot.srcIn).toBe(3)
    expect(trimShot(project, shot.id, 'out', -2)).toBe(true)
    expect(shot.srcOut).toBe(7)
    expect(layout(project).shots[0]?.duration).toBe(2)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('clamps to source bounds and the minimum shot span', () => {
    const project = projectWithShots()
    const shot = project.shots[0]!
    shot.srcIn = 1
    shot.srcOut = 2

    trimShot(project, shot.id, 'in', -100)
    expect(shot.srcIn).toBe(0)
    trimShot(project, shot.id, 'out', 100)
    expect(shot.srcOut).toBe(10)
    trimShot(project, shot.id, 'out', -100)
    expect(shot.srcOut).toBeCloseTo(0.3, 6)
    expect(() => parseProject(project)).not.toThrow()
  })
})

describe('splitShotAt', () => {
  it('splits at the matching source time and preserves shot settings', () => {
    const project = projectWithShots()
    const shot = project.shots[0]!
    shot.srcIn = 1
    shot.srcOut = 9
    shot.speed = 2
    shot.pitch = false

    const rightId = splitShotAt(project, shot.id, 2)

    expect(rightId).toBeTruthy()
    expect(project.shots).toHaveLength(4)
    expect(project.shots[0]).toMatchObject({ id: shot.id, srcIn: 1, srcOut: 5, speed: 2 })
    expect(project.shots[1]).toMatchObject({
      id: rightId,
      srcIn: 5,
      srcOut: 9,
      speed: 2,
      pitch: false,
      transition: null,
    })
    expect(layout(project).total).toBe(11.4)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('refuses cuts that would leave less than 0.3 source seconds on either side', () => {
    const project = projectWithShots()
    const before = project.shots.map((shot) => ({ ...shot }))
    expect(splitShotAt(project, 's_0', 0.1)).toBeNull()
    expect(splitShotAt(project, 's_0', 3.9)).toBeNull()
    expect(splitShotAt(project, 's_0', 8)).toBeNull()
    expect(project.shots).toEqual(before)
  })
})

describe('reorderShot', () => {
  it('moves a shot and clears whichever shot becomes first', () => {
    const project = projectWithShots()
    expect(reorderShot(project, 's_0', 1)).toBe(true)
    expect(project.shots.map((shot) => shot.id)).toEqual(['s_1', 's_0', 's_2'])
    expect(project.shots[0]?.transition).toBeNull()

    expect(reorderShot(project, 's_2', 0)).toBe(true)
    expect(project.shots.map((shot) => shot.id)).toEqual(['s_2', 's_1', 's_0'])
    expect(project.shots[0]?.transition).toBeNull()
    expect(() => parseProject(project)).not.toThrow()
  })
})

describe('speed and transitions', () => {
  it('updates total through layout and clamps overlays when the cut shortens', () => {
    const project = projectWithShots()
    project.shots = project.shots.slice(0, 2)
    project.text = {
      text: 'Title',
      style: 'Clean',
      size: 46,
      color: '#FFFFFF',
      x: 0.5,
      y: 0.2,
      start: 4,
      end: 7,
    }
    project.captions = {
      style: 'Clean',
      cues: [
        { start: 5, end: 6, text: 'Keep if possible' },
        { start: 6, end: 7, text: 'Beyond the cut' },
      ],
    }

    expect(setShotSpeed(project, 's_0', 2)).toBe(true)
    expect(layout(project).total).toBe(5.4)
    expect(project.text?.end).toBe(5.4)
    expect(project.captions?.cues).toEqual([{ start: 5, end: 5.4, text: 'Keep if possible' }])

    expect(setShotTransition(project, 's_1', null)).toBe(true)
    expect(layout(project).total).toBe(6)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('never applies a transition to the first shot', () => {
    const project = projectWithShots()
    expect(setShotTransition(project, 's_0', 'zoom')).toBe(false)
    expect(project.shots[0]?.transition).toBeNull()
  })
})

describe('playhead edits and removal', () => {
  it('finds the shot at a playhead and trims its start or end there', () => {
    const project = projectWithShots()
    expect(shotAtTime(project, 4.2)?.shot.id).toBe('s_1')
    expect(trimShotAt(project, 's_1', 'in', 4.5)).toBe(true)
    expect(project.shots[1]?.srcIn).toBe(1.1)
    expect(trimShotAt(project, 's_1', 'out', 6)).toBe(true)
    expect(project.shots[1]?.srcOut).toBe(3.7)
    expect(trimShotAt(project, 's_1', 'in', 5.9)).toBe(false)
    expect(() => parseProject(project)).not.toThrow()
  })

  it('removes a shot, clears the new first transition and drops overlays past zero', () => {
    const project = projectWithShots()
    project.shots = project.shots.slice(0, 1)
    project.text = {
      text: 'Title',
      style: 'Clean',
      size: 46,
      color: '#FFFFFF',
      x: 0.5,
      y: 0.2,
      start: 1,
      end: 2,
    }
    expect(removeShotFromProject(project, 's_0')).toBe(true)
    expect(project.shots).toEqual([])
    expect(project.text).toBeNull()
    clampOverlaysToCut(project)
    expect(() => parseProject(project)).not.toThrow()
  })
})
