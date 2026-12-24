import { describe, expect, it } from 'vitest'
import { layout } from '../src/layout'
import { migrateToV2, stableId } from '../src/migrate'
import {
  createEmptyProject,
  type Project,
  ProjectSchema,
  parseProject,
  safeParseProject,
} from '../src/project'
import {
  audioAsset,
  audioClip,
  cleanProject,
  imageAsset,
  lookFor,
  SAMPLE_CUES,
  SAMPLE_TEXT,
  sampleProject,
  shot,
  sourceClip,
} from './fixtures'

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function toV1(project: Project): Record<string, unknown> {
  const { audioClips, ...rest } = project
  const music = audioClips.find((clip) => clip.role === 'music')
  const v1Shots = project.shots.map(({ start: _start, ...shotRest }) => shotRest)
  return {
    ...rest,
    version: 1,
    shots: v1Shots,
    music: music ? { assetId: music.assetId, volume: music.volume } : null,
  }
}

describe('v1 → v2 migration', () => {
  it('assigns old packed starts and creates linked source clips', () => {
    const migrated = parseProject(toV1(sampleProject()))

    expect(migrated.version).toBe(2)
    expect(migrated.shots.map((s) => s.start)).toEqual([0, 11.2, 19.5])
    expect(layout(migrated).total).toBeCloseTo(31.9, 6)

    const linked = migrated.audioClips.filter((clip) => clip.role === 'source')
    expect(linked).toHaveLength(3)
    expect(linked.map((clip) => clip.start)).toEqual([0, 11.2, 19.5])
    expect(linked[1]).toMatchObject({
      id: stableId('src', 's_2'),
      assetId: 'a_board',
      srcIn: 1.2,
      srcOut: 9.5,
      linkedShotId: 's_2',
      volume: 1,
      muted: false,
      speed: 1,
      pitch: true,
    })
  })

  it('converts old music into a positioned music clip trimmed to the old cut', () => {
    const migrated = parseProject(toV1(sampleProject()))
    const music = migrated.audioClips.find((clip) => clip.role === 'music')
    expect(music).toMatchObject({
      id: stableId('mus', 'a_music'),
      assetId: 'a_music',
      start: 0,
      srcIn: 0,
      srcOut: 31.9,
      volume: 0.32,
      linkedShotId: null,
    })
    expect((migrated as unknown as Record<string, unknown>).music).toBeUndefined()
  })

  it('trims shorter music to the music duration and keeps the cut total', () => {
    const source = toV1(cleanProject()) as unknown as Project
    const assets = (source.assets as unknown[]).map((asset) =>
      (asset as { id: string }).id === 'a_music' ? { ...(asset as object), duration: 2 } : asset,
    )
    const v1 = {
      ...(toV1(cleanProject()) as object),
      assets: [...assets, audioAsset({ id: 'a_music', duration: 2 })].slice(0, 2),
      music: { assetId: 'a_music', volume: 0.5 },
    }
    const migrated = parseProject(v1)
    const music = migrated.audioClips.find((clip) => clip.role === 'music')
    expect(music?.srcOut).toBe(2)
    expect(layout(migrated).total).toBe(5)
  })

  it('leaves an old music clip full-length when there were no shots', () => {
    const v1 = {
      ...(toV1(createEmptyProject({ id: 'p_old', name: 'Old' })) as object),
      assets: [audioAsset()],
      music: { assetId: 'a_music', volume: 0.4 },
    }
    const migrated = parseProject(v1)
    const music = migrated.audioClips.find((clip) => clip.role === 'music')
    expect(music?.srcOut).toBe(34)
    expect(layout(migrated).total).toBe(34)
  })

  it('keeps text, captions and sound settings untouched and is idempotent', () => {
    const migrated = parseProject(toV1(sampleProject()))
    expect(migrated.text).toEqual(SAMPLE_TEXT)
    expect(migrated.captions?.cues).toEqual(SAMPLE_CUES)
    expect(migrated.sound).toEqual({ originalVolume: 0.8, ducking: true, normalize: false })
    const again = parseProject(migrated)
    expect(again).toEqual(migrated)
    expect(migrateToV2(migrated)).toBe(migrated)
  })

  it('applies deterministic ids, so migrating twice yields the same document', () => {
    const first = parseProject(toV1(sampleProject()))
    const second = parseProject(toV1(sampleProject()))
    expect(first).toEqual(second)
    expect(ProjectSchema.safeParse(first).success).toBe(true)
  })

  it('rejects an unsupported version', () => {
    const bad = { ...(toV1(sampleProject()) as object), version: 3 }
    expect(safeParseProject(bad).success).toBe(false)
  })
})

describe('v2 schema — shots and images', () => {
  it('accepts the sample project and its absolute timing', () => {
    const project = parseProject(sampleProject())
    expect(ProjectSchema.safeParse(project).success).toBe(true)
    expect(layout(project).total).toBeCloseTo(31.9, 6)
  })

  it('accepts an empty v2 project from createEmptyProject', () => {
    const project = createEmptyProject({ id: 'p_test000001', now: '2026-12-20T10:00:00.000Z' })
    expect(ProjectSchema.safeParse(project).success).toBe(true)
    expect(project).toMatchObject({ version: 2, shots: [], audioClips: [] })
    expect((project as unknown as Record<string, unknown>).music).toBeUndefined()
  })

  it('rejects direct v1 documents when schema-only parsing is used', () => {
    expect(ProjectSchema.safeParse(toV1(sampleProject())).success).toBe(false)
  })

  it('validates still shots: default 4 s, no source bound, speed 1, source 0', () => {
    const project = cleanProject()
    project.assets.push(imageAsset({ id: 'a_still' }))
    project.shots.push(
      shot({
        id: 's_still',
        assetId: 'a_still',
        start: 5,
        srcIn: 0,
        srcOut: 4,
        speed: 1,
        pitch: false,
      }),
    )
    expect(ProjectSchema.safeParse(project).success).toBe(true)

    const badSrc = clone(project)
    badSrc.shots.at(-1)!.srcIn = 1
    expect(ProjectSchema.safeParse(badSrc).success).toBe(false)

    const badSpeed = clone(project)
    badSpeed.shots.at(-1)!.speed = 2
    expect(ProjectSchema.safeParse(badSpeed).success).toBe(false)

    const tooLong = clone(project)
    tooLong.shots.at(-1)!.srcOut = 301
    expect(ProjectSchema.safeParse(tooLong).success).toBe(false)
  })

  it('rejects unsorted, overlapping, and non-standard transition overlaps', () => {
    const project = cleanProject()
    project.assets.push({ ...project.assets[0]!, id: 'a_second', file: 'media/second.mp4' })
    project.shots.push(shot({ id: 's_2', assetId: 'a_second', start: 4, srcIn: 0, srcOut: 3 }))
    // clean shot spans 0–5, so s_2 at 4 overlaps without a transition.
    expect(ProjectSchema.safeParse(project).success).toBe(false)

    const transitioned = clone(project)
    transitioned.shots[1]!.start = 4.4
    transitioned.shots[1]!.transition = 'crossfade'
    expect(ProjectSchema.safeParse(transitioned).success).toBe(true)

    const wrongOverlap = clone(transitioned)
    wrongOverlap.shots[1]!.start = 4.5
    expect(ProjectSchema.safeParse(wrongOverlap).success).toBe(false)

    const gapWithTransition = clone(cleanProject())
    gapWithTransition.assets.push({ ...gapWithTransition.assets[0]!, id: 'a_second' })
    gapWithTransition.shots.push(
      shot({ id: 's_2', assetId: 'a_second', start: 7, srcIn: 0, srcOut: 3, transition: 'zoom' }),
    )
    expect(ProjectSchema.safeParse(gapWithTransition).success).toBe(false)

    const firstTransition = clone(cleanProject())
    firstTransition.shots[0]!.transition = 'zoom'
    expect(ProjectSchema.safeParse(firstTransition).success).toBe(false)
  })

  it('rejects a shot referencing an unknown or audio asset and source overrun', () => {
    const unknown = clone(sampleProject())
    unknown.shots[0]!.assetId = 'a_missing'
    expect(ProjectSchema.safeParse(unknown).success).toBe(false)

    const audio = clone(sampleProject())
    audio.shots[0]!.assetId = 'a_music'
    expect(ProjectSchema.safeParse(audio).success).toBe(false)

    const overrun = clone(sampleProject())
    overrun.shots[0]!.srcOut = 14.5
    expect(ProjectSchema.safeParse(overrun).success).toBe(false)

    const tooShort = clone(sampleProject())
    tooShort.shots[0]!.srcIn = 2
    tooShort.shots[0]!.srcOut = 2.2
    expect(ProjectSchema.safeParse(tooShort).success).toBe(false)
  })

  it('still validates looks, speeds, transitions and canvas ratio', () => {
    const look = clone(sampleProject())
    look.shots[0]!.look = { ...lookFor('Original'), exposure: 0.9 }
    expect(ProjectSchema.safeParse(look).success).toBe(false)

    const speed = clone(sampleProject())
    speed.shots[0]!.speed = 0.1
    expect(ProjectSchema.safeParse(speed).success).toBe(false)

    const ratio = clone(sampleProject())
    ratio.canvas = { ratio: '9:16', fps: 30, ratioChanged: false }
    expect(ProjectSchema.safeParse(ratio).success).toBe(false)
  })
})

describe('v2 schema — audio clips', () => {
  it('accepts source clips unlinked, muted, or linked in sync', () => {
    const base = cleanProject()
    expect(ProjectSchema.safeParse(base).success).toBe(true)
    const linked = clone(base)
    linked.audioClips[0]!.muted = true
    linked.audioClips[0]!.linkedShotId = null
    expect(ProjectSchema.safeParse(linked).success).toBe(true)
  })

  it('rejects linked clips that are out of sync, duplicate, or point at missing shots', () => {
    const start = clone(cleanProject())
    start.audioClips[0]!.start = 1
    expect(ProjectSchema.safeParse(start).success).toBe(false)

    const source = clone(cleanProject())
    source.audioClips[0]!.srcOut = 4
    expect(ProjectSchema.safeParse(source).success).toBe(false)

    const duplicate = clone(cleanProject())
    duplicate.audioClips.push({ ...duplicate.audioClips[0]!, id: 'src_2' })
    expect(ProjectSchema.safeParse(duplicate).success).toBe(false)

    const missing = clone(cleanProject())
    missing.audioClips[0]!.linkedShotId = 's_missing'
    expect(ProjectSchema.safeParse(missing).success).toBe(false)
  })

  it('enforces source video-with-audio vs music-only assets', () => {
    const project = cleanProject()
    project.assets.push(audioAsset())
    project.audioClips.push(audioClip())
    expect(ProjectSchema.safeParse(project).success).toBe(true)

    const sourceOnMusic = clone(project)
    sourceOnMusic.audioClips[1]!.role = 'source'
    expect(ProjectSchema.safeParse(sourceOnMusic).success).toBe(false)

    const musicOnVideo = clone(project)
    musicOnVideo.assets.push({ ...musicOnVideo.assets[0]!, id: 'a_silent' })
    const music = audioClip({ id: 'ac_bad', assetId: 'a_coast' })
    musicOnVideo.audioClips.push(music)
    expect(ProjectSchema.safeParse(musicOnVideo).success).toBe(false)

    const musicLinked = clone(project)
    musicLinked.audioClips[1]!.linkedShotId = 's_1'
    expect(ProjectSchema.safeParse(musicLinked).success).toBe(false)
  })

  it('validates audio bounds, volume, duration and source clips on silent video', () => {
    const base = cleanProject()
    const overrun = clone(base)
    overrun.audioClips.push(audioClip({ srcOut: 35 }))
    expect(ProjectSchema.safeParse(overrun).success).toBe(false)

    const short = clone(base)
    short.audioClips.push(audioClip({ srcIn: 2, srcOut: 2.1 }))
    expect(ProjectSchema.safeParse(short).success).toBe(false)

    const loud = clone(base)
    loud.audioClips.push(audioClip({ volume: 1.4 }))
    expect(ProjectSchema.safeParse(loud).success).toBe(false)

    const silent = clone(base)
    silent.assets[0]!.hasAudio = false
    silent.audioClips = []
    expect(ProjectSchema.safeParse(silent).success).toBe(true)
    silent.audioClips.push(sourceClip())
    expect(ProjectSchema.safeParse(silent).success).toBe(false)
  })
})

describe('v2 schema — text/captions/non-video timelines', () => {
  it('allows text and captions to extend the total on their own', () => {
    const project = createEmptyProject({ id: 'p_text', name: 'Text only' })
    project.text = { ...SAMPLE_TEXT, start: 0, end: 6 }
    expect(ProjectSchema.safeParse(project).success).toBe(true)
    expect(layout(project).total).toBe(6)

    const captions = createEmptyProject({ id: 'p_caps', name: 'Captions only' })
    captions.captions = { style: 'Clean', cues: SAMPLE_CUES }
    expect(ProjectSchema.safeParse(captions).success).toBe(true)
    expect(layout(captions).total).toBe(Math.max(...SAMPLE_CUES.map((cue) => cue.end)))
  })

  it('allows text over a black tail beyond every shot', () => {
    const project = sampleProject()
    project.text = { ...SAMPLE_TEXT, start: 30, end: 40 }
    expect(ProjectSchema.safeParse(project).success).toBe(true)
    expect(layout(project).total).toBe(40)
  })

  it('still rejects bad text/caption structure', () => {
    const text = sampleProject()
    text.text = { ...SAMPLE_TEXT, start: 8, end: 8 }
    expect(ProjectSchema.safeParse(text).success).toBe(false)

    const color = sampleProject()
    color.text = { ...SAMPLE_TEXT, color: 'blue' }
    expect(ProjectSchema.safeParse(color).success).toBe(false)

    const captions = sampleProject()
    captions.captions = { style: 'Clean', cues: [SAMPLE_CUES[1]!, SAMPLE_CUES[0]!] }
    expect(ProjectSchema.safeParse(captions).success).toBe(false)
  })
})
