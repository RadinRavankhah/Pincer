import { z } from 'zod'
import { EXPORT_PRESET_IDS } from './exports'
import { RATIO_IDS } from './frames'
import { newId } from './ids'
import { layout } from './layout'
import type { LookValues } from './looks'
import { TEXT_STYLE_IDS, type TextStyleId } from './styles'
import { TRANSITION_IDS, type TransitionId } from './transitions'

export const MIN_SHOT_SOURCE = 0.3
const EPSILON = 1e-6
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

export const LOOK_RANGES = {
  exposure: [-0.3, 0.3],
  contrast: [-0.3, 0.3],
  saturation: [-1, 1],
  warmth: [-0.4, 0.4],
  vignette: [0, 0.5],
} as const

const IdSchema = z.string().min(1).max(64)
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

export const ShotSchema = z.object({
  id: IdSchema,
  assetId: IdSchema,
  srcIn: z.number().nonnegative(),
  srcOut: z.number().positive(),
  speed: z.number().min(0.25).max(4),
  pitch: z.boolean(),
  look: LookSchema,
  transition: z.enum(TRANSITION_IDS).nullable(),
})

export const MusicSchema = z.object({
  assetId: IdSchema,
  volume: z.number().min(0).max(1),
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
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
})

export const CaptionCueSchema = z.object({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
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
    version: z.literal(1),
    id: IdSchema,
    rev: z.number().int().nonnegative(),
    name: z.string().min(1).max(80),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    canvas: CanvasSchema,
    assets: z.array(AssetSchema),
    shots: z.array(ShotSchema),
    music: MusicSchema.nullable(),
    sound: SoundSchema,
    text: TextSchema.nullable(),
    captions: CaptionsSchema.nullable(),
    export: z.object({ presetId: z.enum(EXPORT_PRESET_IDS) }),
  })
  .superRefine((project, ctx) => {
    const issue = (path: Array<string | number>, message: string) => {
      ctx.addIssue({ code: 'custom', message, path })
    }

    const assetsById = new Map<string, Asset>()
    project.assets.forEach((asset, index) => {
      if (assetsById.has(asset.id)) {
        issue(['assets', index, 'id'], `Duplicate asset id: ${asset.id}`)
        return
      }
      assetsById.set(asset.id, asset)
    })

    const shotIds = new Set<string>()
    project.shots.forEach((shot, index) => {
      if (shotIds.has(shot.id)) issue(['shots', index, 'id'], `Duplicate shot id: ${shot.id}`)
      shotIds.add(shot.id)

      if (shot.srcOut - shot.srcIn < MIN_SHOT_SOURCE - EPSILON) {
        issue(['shots', index, 'srcOut'], 'A shot needs at least 0.3 s of source.')
      }

      const asset = assetsById.get(shot.assetId)
      if (!asset) {
        issue(['shots', index, 'assetId'], `Unknown asset: ${shot.assetId}`)
        return
      }
      if (asset.kind !== 'video') {
        issue(['shots', index, 'assetId'], 'Shots can only use video assets.')
        return
      }
      if (asset.duration > 0 && shot.srcOut > asset.duration + EPSILON) {
        issue(
          ['shots', index, 'srcOut'],
          `Source ends at ${shot.srcOut.toFixed(2)} s but ${asset.name} is only ${asset.duration.toFixed(2)} s long.`,
        )
      }
    })

    if (project.music) {
      const asset = assetsById.get(project.music.assetId)
      if (!asset) {
        issue(['music', 'assetId'], `Unknown asset: ${project.music.assetId}`)
      } else if (asset.kind !== 'audio') {
        issue(['music', 'assetId'], 'Music must point at an audio asset.')
      }
    }

    const total = layout(project).total

    if (project.text) {
      if (project.text.start >= project.text.end) {
        issue(['text', 'end'], 'Text must end after it starts.')
      }
      if (project.text.end > total + EPSILON) {
        issue(['text', 'end'], 'Text ends after the cut ends.')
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
        if (cue.end > total + EPSILON) {
          issue(['captions', 'cues', index, 'end'], 'A caption extends past the end of the cut.')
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
export type MusicBed = z.infer<typeof MusicSchema>
export type SoundSettings = z.infer<typeof SoundSchema>
export type TextOverlay = z.infer<typeof TextSchema>
export type CaptionCue = z.infer<typeof CaptionCueSchema>
export type Captions = z.infer<typeof CaptionsSchema>
export type CanvasConfig = z.infer<typeof CanvasSchema>
export type Project = z.infer<typeof ProjectSchema>
export type ShotTransition = TransitionId
export type TextOrCaptionStyle = TextStyleId
export type { LookValues }

export function parseProject(input: unknown): Project {
  return ProjectSchema.parse(input)
}

export function safeParseProject(input: unknown) {
  return ProjectSchema.safeParse(input)
}

export interface CreateEmptyProjectOptions {
  id?: string
  name?: string
  now?: string
}

export function createEmptyProject(opts: CreateEmptyProjectOptions = {}): Project {
  const now = opts.now ?? new Date().toISOString()
  return {
    version: 1,
    id: opts.id ?? newId('p'),
    rev: 0,
    name: opts.name ?? 'Untitled cut',
    createdAt: now,
    updatedAt: now,
    canvas: { ratio: '16:9', fps: 30, ratioChanged: false },
    assets: [],
    shots: [],
    music: null,
    sound: { originalVolume: 1, ducking: false, normalize: false },
    text: null,
    captions: null,
    export: { presetId: 'mp4-1080' },
  }
}
