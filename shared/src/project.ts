import { z } from 'zod'
import { EXPORT_PRESET_IDS } from './exports'
import { RATIO_IDS } from './frames'
import { newId } from './ids'
import type { LookValues } from './looks'
import { migrateToV2 } from './migrate'
import { TEXT_STYLE_IDS, type TextStyleId } from './styles'
import { TRANSITION_DURATION, TRANSITION_IDS, type TransitionId } from './transitions'

export const MIN_SHOT_SOURCE = 0.3
export const MIN_AUDIO_SOURCE = 0.3
export const DEFAULT_STILL_DURATION = 4
export const MAX_STILL_DURATION = 300
export const MAX_TIMELINE_TIME = 86_400
const EPSILON = 1e-6
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6

export const LOOK_RANGES = {
  exposure: [-0.3, 0.3],
  contrast: [-0.3, 0.3],
  saturation: [-1, 1],
  warmth: [-0.4, 0.4],
  vignette: [0, 0.5],
} as const

const IdSchema = z.string().min(1).max(64)
const TimeSchema = z.number().min(0).max(MAX_TIMELINE_TIME)
const JobStateSchema = z.enum(['none', 'pending', 'building', 'ready', 'failed'])

export const LookSchema = z.object({
  preset: z.string().max(40),
  exposure: z.number().min(LOOK_RANGES.exposure[0]).max(LOOK_RANGES.exposure[1]),
  contrast: z.number().min(LOOK_RANGES.contrast[0]).max(LOOK_RANGES.contrast[1]),
  saturation: z.number().min(LOOK_RANGES.saturation[0]).max(LOOK_RANGES.saturation[1]),
  warmth: z.number().min(LOOK_RANGES.warmth[0]).max(LOOK_RANGES.warmth[1]),
  vignette: z.number().min(LOOK_RANGES.vignette[0]).max(LOOK_RANGES.vignette[1]),
})

export const AssetSchema = z.object({
  id: IdSchema,
  kind: z.enum(['video', 'audio', 'image']),
  name: z.string().min(1).max(255),
  /** Path relative to the project folder, e.g. "media/coastline.mp4". */
  file: z.string().min(1).max(1024),
  sizeBytes: z.number().int().nonnegative(),
  duration: z.number().nonnegative(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  fps: z.number().nonnegative(),
  hasAudio: z.boolean(),
  proxy: z.object({ state: JobStateSchema, file: z.string().optional() }),
  sprite: z.object({
    state: JobStateSchema,
    cols: z.number().int().nonnegative(),
    rows: z.number().int().nonnegative(),
    file: z.string().optional(),
  }),
  waveform: z.object({ state: JobStateSchema, file: z.string().optional() }),
})

export const SHOT_FIT_IDS = ['cover', 'contain'] as const
export type ShotFit = (typeof SHOT_FIT_IDS)[number]

export const ShotSchema = z.object({
  id: IdSchema,
  assetId: IdSchema,
  /** Absolute timeline start in seconds. */
  start: TimeSchema,
  srcIn: z.number().nonnegative(),
  srcOut: z.number().positive(),
  speed: z.number().min(0.25).max(4),
  pitch: z.boolean(),
  look: LookSchema,
  transition: z.enum(TRANSITION_IDS).nullable(),
  /** Still-image framing: fill/crop (default) or fit with black bars. */
  fit: z.enum(SHOT_FIT_IDS).optional(),
})

export const AUDIO_CLIP_ROLES = ['source', 'music'] as const
export type AudioClipRole = (typeof AUDIO_CLIP_ROLES)[number]

export const AudioClipSchema = z.object({
  id: IdSchema,
  assetId: IdSchema,
  role: z.enum(AUDIO_CLIP_ROLES),
  /** Absolute timeline start in seconds. */
  start: TimeSchema,
  srcIn: z.number().nonnegative(),
  srcOut: z.number().positive(),
  speed: z.number().min(0.25).max(4),
  pitch: z.boolean(),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  /** Set only while this source clip is linked to a video shot. */
  linkedShotId: IdSchema.nullable(),
})

export const SoundSchema = z.object({
  originalVolume: z.number().min(0).max(1),
  ducking: z.boolean(),
  normalize: z.boolean(),
})

export const TextSchema = z.object({
  text: z.string().max(200),
  style: z.enum(TEXT_STYLE_IDS),
  size: z.number().int().min(10).max(200),
  color: z.string().regex(HEX_COLOR, 'Use a #RRGGBB colour.'),
  x: z.number().min(0.08).max(0.92),
  y: z.number().min(0.08).max(0.92),
  start: TimeSchema,
  end: TimeSchema,
})

export const CaptionCueSchema = z.object({
  start: TimeSchema,
  end: TimeSchema,
  text: z.string().min(1).max(300),
})

export const CaptionsSchema = z.object({
  style: z.enum(TEXT_STYLE_IDS),
  cues: z.array(CaptionCueSchema),
})

export const CanvasSchema = z.object({
  ratio: z.enum(RATIO_IDS),
  fps: z.literal(30),
  ratioChanged: z.boolean(),
})

export const ProjectSchema = z
  .object({
    version: z.literal(2),
    id: IdSchema,
    rev: z.number().int().nonnegative(),
    name: z.string().min(1).max(80),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    canvas: CanvasSchema,
    assets: z.array(AssetSchema),
    shots: z.array(ShotSchema),
    audioClips: z.array(AudioClipSchema),
    sound: SoundSchema,
    text: TextSchema.nullable(),
    captions: CaptionsSchema.nullable(),
    export: z.object({ presetId: z.enum(EXPORT_PRESET_IDS) }),
  })
  .superRefine((project, ctx) => {
    const issue = (path: Array<string | number>, message: string) => {
      ctx.addIssue({ code: 'custom', message, path })
    }
    const durationOf = (clip: { srcIn: number; srcOut: number; speed: number }): number =>
      round6((clip.srcOut - clip.srcIn) / clip.speed)

    const assetsById = new Map<string, Asset>()
    project.assets.forEach((asset, index) => {
      if (assetsById.has(asset.id)) {
        issue(['assets', index, 'id'], `Duplicate asset id: ${asset.id}`)
        return
      }
      assetsById.set(asset.id, asset)
    })

    const shotsById = new Map<string, Shot>()
    project.shots.forEach((shot, index) => {
      if (shotsById.has(shot.id)) issue(['shots', index, 'id'], `Duplicate shot id: ${shot.id}`)
      shotsById.set(shot.id, shot)

      const asset = assetsById.get(shot.assetId)
      const duration = durationOf(shot)
      if (shot.start + duration > MAX_TIMELINE_TIME + EPSILON) {
        issue(['shots', index, 'start'], 'The shot extends past the maximum timeline length.')
      }
      if (shot.srcOut - shot.srcIn < MIN_SHOT_SOURCE - EPSILON) {
        issue(['shots', index, 'srcOut'], 'A shot needs at least 0.3 s of source.')
      }

      if (!asset) {
        issue(['shots', index, 'assetId'], `Unknown asset: ${shot.assetId}`)
      } else if (asset.kind === 'image') {
        if (shot.srcIn > EPSILON)
          issue(['shots', index, 'srcIn'], 'A still image starts at source 0.')
        if (shot.speed !== 1) issue(['shots', index, 'speed'], 'A still image cannot change speed.')
        if (shot.srcOut > MAX_STILL_DURATION + EPSILON) {
          issue(
            ['shots', index, 'srcOut'],
            `A still image can last at most ${MAX_STILL_DURATION} s.`,
          )
        }
      } else if (asset.kind === 'video') {
        if (shot.fit === 'contain') {
          issue(['shots', index, 'fit'], 'Only still images can fit with letterbox bars.')
        }
        if (asset.duration > 0 && shot.srcOut > asset.duration + EPSILON) {
          issue(
            ['shots', index, 'srcOut'],
            `Source ends at ${shot.srcOut.toFixed(2)} s but ${asset.name} is only ${asset.duration.toFixed(2)} s long.`,
          )
        }
      } else {
        issue(['shots', index, 'assetId'], 'Shots can only use video or image assets.')
      }

      if (index === 0) {
        if (shot.transition !== null) {
          issue(['shots', index, 'transition'], 'A transition needs a previous shot.')
        }
        return
      }

      const previous = project.shots[index - 1]
      if (!previous) return
      if (shot.start < previous.start - EPSILON) {
        issue(['shots', index, 'start'], 'Shots must be sorted by start time.')
        return
      }
      const previousDuration = durationOf(previous)
      const previousEnd = round6(previous.start + previousDuration)
      const overlap = round6(previousEnd - shot.start)
      if (shot.transition !== null) {
        const expected = round6(Math.min(TRANSITION_DURATION, previousDuration, duration))
        if (Math.abs(overlap - expected) > EPSILON) {
          issue(
            ['shots', index, 'transition'],
            'A transition must overlap the previous shot by the standard transition length.',
          )
        }
      } else if (overlap > EPSILON) {
        issue(
          ['shots', index, 'start'],
          'Shots overlap. Add a transition or leave a gap between them.',
        )
      }
    })

    const linkedByShot = new Map<string, number>()
    const audioIds = new Set<string>()
    project.audioClips.forEach((clip, index) => {
      if (audioIds.has(clip.id))
        issue(['audioClips', index, 'id'], `Duplicate audio clip id: ${clip.id}`)
      audioIds.add(clip.id)
      const duration = durationOf(clip)
      if (clip.start + duration > MAX_TIMELINE_TIME + EPSILON) {
        issue(
          ['audioClips', index, 'start'],
          'The audio clip extends past the maximum timeline length.',
        )
      }
      if (clip.srcOut - clip.srcIn < MIN_AUDIO_SOURCE - EPSILON) {
        issue(['audioClips', index, 'srcOut'], 'An audio clip needs at least 0.3 s of source.')
      }
      const asset = assetsById.get(clip.assetId)
      if (!asset) {
        issue(['audioClips', index, 'assetId'], `Unknown asset: ${clip.assetId}`)
        return
      }
      if (asset.duration > 0 && clip.srcOut > asset.duration + EPSILON) {
        issue(
          ['audioClips', index, 'srcOut'],
          `Audio ends at ${clip.srcOut.toFixed(2)} s but ${asset.name} is only ${asset.duration.toFixed(2)} s long.`,
        )
      }
      if (clip.role === 'source') {
        if (asset.kind !== 'video' || !asset.hasAudio) {
          issue(['audioClips', index, 'assetId'], 'Source audio must come from a video with sound.')
        }
        if (clip.linkedShotId !== null) {
          const shot = shotsById.get(clip.linkedShotId)
          if (!shot) {
            issue(['audioClips', index, 'linkedShotId'], 'Linked shot does not exist.')
          } else {
            if (shot.assetId !== clip.assetId) {
              issue(
                ['audioClips', index, 'assetId'],
                'Linked audio must use the same asset as its shot.',
              )
            }
            if (Math.abs(clip.start - shot.start) > EPSILON) {
              issue(['audioClips', index, 'start'], 'Linked audio must start with its shot.')
            }
            if (
              Math.abs(clip.srcIn - shot.srcIn) > EPSILON ||
              Math.abs(clip.srcOut - shot.srcOut) > EPSILON
            ) {
              issue(
                ['audioClips', index, 'srcIn'],
                'Linked audio must match its shot source range.',
              )
            }
            if (clip.speed !== shot.speed || clip.pitch !== shot.pitch) {
              issue(
                ['audioClips', index, 'speed'],
                'Linked audio must match its shot speed and pitch.',
              )
            }
            const count = linkedByShot.get(shot.id) ?? 0
            if (count > 0) {
              issue(
                ['audioClips', index, 'linkedShotId'],
                'A shot can have only one linked audio clip.',
              )
            }
            linkedByShot.set(shot.id, count + 1)
          }
        }
      } else {
        if (asset.kind !== 'audio') {
          issue(['audioClips', index, 'assetId'], 'Music/audio clips must use an audio asset.')
        }
        if (clip.linkedShotId !== null) {
          issue(['audioClips', index, 'linkedShotId'], 'Only source audio can link to a shot.')
        }
      }
    })

    if (project.text) {
      if (project.text.start >= project.text.end) {
        issue(['text', 'end'], 'Text must end after it starts.')
      }
    }

    if (project.captions) {
      let previousEnd = 0
      project.captions.cues.forEach((cue, index) => {
        if (cue.start >= cue.end) {
          issue(['captions', 'cues', index, 'end'], 'A caption must end after it starts.')
        }
        if (cue.start < previousEnd - EPSILON) {
          issue(
            ['captions', 'cues', index, 'start'],
            'Captions must be sorted and must not overlap.',
          )
        }
        previousEnd = Math.max(previousEnd, cue.end)
      })
    }

    const isWide = project.canvas.ratio === '16:9'
    if (isWide && project.canvas.ratioChanged) {
      issue(['canvas', 'ratioChanged'], '16:9 is the source shape — ratioChanged must be false.')
    }
    if (!isWide && !project.canvas.ratioChanged) {
      issue(['canvas', 'ratioChanged'], 'A non-16:9 canvas needs ratioChanged: true.')
    }
  })

export type Look = z.infer<typeof LookSchema>
export type Asset = z.infer<typeof AssetSchema>
export type Shot = z.infer<typeof ShotSchema>
export type ShotLook = Look
export type AudioClip = z.infer<typeof AudioClipSchema>
export type SoundSettings = z.infer<typeof SoundSchema>
export type TextOverlay = z.infer<typeof TextSchema>
export type CaptionCue = z.infer<typeof CaptionCueSchema>
export type Captions = z.infer<typeof CaptionsSchema>
export type CanvasConfig = z.infer<typeof CanvasSchema>
export type Project = z.infer<typeof ProjectSchema>
export type ShotTransition = TransitionId
export type TextOrCaptionStyle = TextStyleId
export type { LookValues }

/** Parse a v1 or v2 document, migrating v1 in memory before validating v2. */
export function parseProject(input: unknown): Project {
  return ProjectSchema.parse(migrateToV2(input))
}

export function safeParseProject(input: unknown) {
  return ProjectSchema.safeParse(migrateToV2(input))
}

/** Validate and return the migrated v2 document. */
export function migrateProject(input: unknown): Project {
  return parseProject(input)
}

export interface CreateEmptyProjectOptions {
  id?: string
  name?: string
  now?: string
}

export function createEmptyProject(opts: CreateEmptyProjectOptions = {}): Project {
  const now = opts.now ?? new Date().toISOString()
  return {
    version: 2,
    id: opts.id ?? newId('p'),
    rev: 0,
    name: opts.name ?? 'Untitled cut',
    createdAt: now,
    updatedAt: now,
    canvas: { ratio: '16:9', fps: 30, ratioChanged: false },
    assets: [],
    shots: [],
    audioClips: [],
    sound: { originalVolume: 1, ducking: false, normalize: false },
    text: null,
    captions: null,
    export: { presetId: 'mp4-1080' },
  }
}
