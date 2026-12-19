import { describe, expect, it } from 'vitest'
import { layout } from '../src/layout'
import {
  createEmptyProject,
  type Project,
  ProjectSchema,
  parseProject,
  safeParseProject,
} from '../src/project'
import {
  cleanProject,
  lookFor,
  SAMPLE_CUES,
  SAMPLE_TEXT,
  sampleProject,
  videoAsset,
} from './fixtures'

function problemPaths(input: unknown): string[] {
  const result = ProjectSchema.safeParse(input)
  if (result.success) return []
  return result.error.issues.map((issue) => issue.path.join('.'))
}

function valid(): Project {
  return sampleProject()
}

describe('project schema v1', () => {
  it('accepts the sample project and its timing is the layout total', () => {
    const project = parseProject(sampleProject())
    expect(project.shots).toHaveLength(3)
    expect(layout(project).total).toBeCloseTo(31.9, 6)
    expect(project.captions?.cues).toHaveLength(5)
  })

  it('accepts an empty project from createEmptyProject', () => {
    const project = createEmptyProject({ id: 'p_test000001', now: '2026-12-20T10:00:00.000Z' })
    expect(ProjectSchema.safeParse(project).success).toBe(true)
    expect(project.rev).toBe(0)
    expect(project.shots).toEqual([])
    expect(project.canvas).toEqual({ ratio: '16:9', fps: 30, ratioChanged: false })
    expect(project.sound.originalVolume).toBe(1)
    expect(project.export.presetId).toBe('mp4-1080')
  })

  it('generates a distinct id when none is supplied', () => {
    const a = createEmptyProject()
    const b = createEmptyProject()
    expect(a.id).toMatch(/^p_[a-z0-9]+$/)
    expect(a.id).not.toBe(b.id)
  })

  it('rejects a different document version', () => {
    expect(problemPaths({ ...valid(), version: 2 })).toContain('version')
  })

  it('rejects a shot that references an unknown asset', () => {
    const project = valid()
    project.shots[0]!.assetId = 'a_missing'
    expect(problemPaths(project)).toContain('shots.0.assetId')
  })

  it('rejects a shot referencing an audio asset', () => {
    const project = valid()
    project.shots[0]!.assetId = 'a_music'
    expect(problemPaths(project)).toContain('shots.0.assetId')
  })

  it('rejects a shot trimmed past the end of its source', () => {
    const project = valid()
    project.shots[0]!.srcOut = 14.5
    expect(problemPaths(project)).toContain('shots.0.srcOut')
  })

  it('rejects a shot shorter than 0.3 s of source', () => {
    const project = valid()
    project.shots[0]!.srcIn = 2
    project.shots[0]!.srcOut = 2.2
    expect(problemPaths(project)).toContain('shots.0.srcOut')
  })

  it('rejects srcOut at or below srcIn', () => {
    const project = valid()
    project.shots[0]!.srcIn = 5
    project.shots[0]!.srcOut = 4
    expect(problemPaths(project).length).toBeGreaterThan(0)
  })

  it('rejects speed outside 0.25–4', () => {
    const slow = valid()
    slow.shots[0]!.speed = 0.1
    expect(problemPaths(slow)).toContain('shots.0.speed')
    const fast = valid()
    fast.shots[0]!.speed = 5
    expect(problemPaths(fast)).toContain('shots.0.speed')
  })

  it('rejects look values outside their ranges', () => {
    const project = valid()
    project.shots[0]!.look = { ...lookFor('Original'), exposure: 0.9 }
    expect(problemPaths(project)).toContain('shots.0.look.exposure')
    const vig = valid()
    vig.shots[0]!.look = { ...lookFor('Original'), vignette: 0.9 }
    expect(problemPaths(vig)).toContain('shots.0.look.vignette')
  })

  it('rejects unknown transitions', () => {
    const project = valid() as unknown as { shots: Array<Record<string, unknown>> }
    project.shots[1]!.transition = 'starwipe'
    expect(problemPaths(project)).toContain('shots.1.transition')
  })

  it('rejects music that points at a missing or non-audio asset', () => {
    const missing = valid()
    missing.music = { assetId: 'a_missing', volume: 0.3 }
    expect(problemPaths(missing)).toContain('music.assetId')
    const video = valid()
    video.music = { assetId: 'a_coast', volume: 0.3 }
    expect(problemPaths(video)).toContain('music.assetId')
  })

  it('rejects a music volume outside 0–1', () => {
    const project = valid()
    project.music = { assetId: 'a_music', volume: 1.4 }
    expect(problemPaths(project)).toContain('music.volume')
  })

  it('rejects a text overlay ending after the cut', () => {
    const project = valid()
    project.text = { ...SAMPLE_TEXT, end: 40 }
    expect(problemPaths(project)).toContain('text.end')
  })

  it('rejects a text overlay that ends before it starts', () => {
    const project = valid()
    project.text = { ...SAMPLE_TEXT, start: 8, end: 8 }
    expect(problemPaths(project)).toContain('text.end')
  })

  it('rejects a text colour that is not #RRGGBB', () => {
    const project = valid()
    project.text = { ...SAMPLE_TEXT, color: 'blue' }
    expect(problemPaths(project)).toContain('text.color')
  })

  it('rejects text positioned outside the safe band', () => {
    const project = valid()
    project.text = { ...SAMPLE_TEXT, x: 0.99 }
    expect(problemPaths(project)).toContain('text.x')
  })

  it('rejects unsorted or overlapping caption cues', () => {
    const unsorted = valid()
    unsorted.captions = {
      style: 'Clean',
      cues: [SAMPLE_CUES[1]!, SAMPLE_CUES[0]!],
    }
    expect(problemPaths(unsorted)).toContain('captions.cues.1.start')

    const overlap = valid()
    overlap.captions = {
      style: 'Clean',
      cues: [
        { start: 1, end: 4, text: 'One' },
        { start: 3.5, end: 6, text: 'Two' },
      ],
    }
    expect(problemPaths(overlap)).toContain('captions.cues.1.start')
  })

  it('rejects caption cues ending after the cut', () => {
    const project = valid()
    project.captions = {
      style: 'Clean',
      cues: [{ start: 1, end: 40, text: 'Too long' }],
    }
    expect(problemPaths(project)).toContain('captions.cues.0.end')
  })

  it('keeps the canvas ratio and ratioChanged flag in agreement', () => {
    const verticalNoFlag = valid()
    verticalNoFlag.canvas = { ratio: '9:16', fps: 30, ratioChanged: false }
    expect(problemPaths(verticalNoFlag)).toContain('canvas.ratioChanged')

    const wideFlagged = valid()
    wideFlagged.canvas = { ratio: '16:9', fps: 30, ratioChanged: true }
    expect(problemPaths(wideFlagged)).toContain('canvas.ratioChanged')
  })

  it('rejects duplicate asset and shot ids', () => {
    const assets = valid()
    assets.assets.push(videoAsset())
    expect(problemPaths(assets)).toContain('assets.4.id')

    const shots = valid()
    shots.shots[2]!.id = shots.shots[0]!.id
    expect(problemPaths(shots)).toContain('shots.2.id')
  })

  it('rejects a text overlay on an empty project', () => {
    const project = createEmptyProject({ id: 'p_empty00001', now: '2026-12-20T10:00:00.000Z' })
    project.text = SAMPLE_TEXT
    expect(problemPaths(project)).toContain('text.end')
  })

  it('safeParseProject reports failure without throwing', () => {
    const result = safeParseProject({ version: 99 })
    expect(result.success).toBe(false)
    const ok = safeParseProject(cleanProject())
    expect(ok.success).toBe(true)
  })

  it('accepts an audio-less video asset in a shot', () => {
    const project = valid()
    project.assets[0] = videoAsset({ hasAudio: false })
    expect(project.shots[0]!.id).toBe('s_1')
    expect(problemPaths(project)).toEqual([])
  })
})
