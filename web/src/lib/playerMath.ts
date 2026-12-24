import {
  type Asset,
  type AudioClip,
  clamp,
  type Look,
  layout,
  type Project,
  type ProjectLayoutAudioClip,
  type Shot,
  type TransitionId,
} from '@pincer/shared'

const EPSILON = 1e-6

export type ActiveRole = 'single' | 'outgoing' | 'incoming'

export interface ActiveShot {
  index: number
  shot: Shot
  placed: ProjectLayoutShotLike
  sourceTime: number
  role: ActiveRole
  /** Transition progress 0…1 when the shot is part of an overlap. */
  progress: number | null
}

export interface ActiveAudioClip {
  index: number
  clip: AudioClip
  placed: ProjectLayoutAudioClip
  sourceTime: number
}

interface ProjectLayoutShotLike {
  index: number
  start: number
  end: number
  duration: number
  overlapBefore: number
}

export interface PlaybackFrame {
  time: number
  total: number
  active: ActiveShot[]
  audio: ActiveAudioClip[]
  transition: TransitionId | null
  transitionProgress: number
  look: Look
  vignette: number
  hasShotAudio: boolean
}

function activeFrom(
  project: Project,
  placedShots: readonly ProjectLayoutShotLike[],
  index: number,
  time: number,
  role: ActiveRole,
  progress: number | null,
): ActiveShot | null {
  const shot = project.shots[index]
  const placed = placedShots[index]
  if (!shot || !placed) return null
  const local = clamp(time - placed.start, 0, placed.duration)
  const asset = project.assets.find((candidate) => candidate.id === shot.assetId)
  return {
    index,
    shot,
    placed,
    sourceTime:
      asset?.kind === 'image' ? 0 : clamp(shot.srcIn + local * shot.speed, shot.srcIn, shot.srcOut),
    role,
    progress,
  }
}

export function activeAudioClipsAt(project: Project, at: number): ActiveAudioClip[] {
  const timeline = layout(project)
  const time = clamp(at, 0, timeline.total)
  const active: ActiveAudioClip[] = []
  project.audioClips.forEach((clip, index) => {
    const placed = timeline.audio[index]
    if (!placed) return
    if (time >= placed.start - EPSILON && time < placed.end - EPSILON) {
      active.push({
        index,
        clip,
        placed,
        sourceTime: clamp(clip.srcIn + (time - placed.start) * clip.speed, clip.srcIn, clip.srcOut),
      })
    }
  })
  return active
}

/** Frame model for a playhead time — the bridge between `layout()` and the player. */
export function playbackFrameAt(project: Project, at: number): PlaybackFrame {
  const layoutResult = layout(project)
  const placedShots = layoutResult.shots
  const total = layoutResult.total
  const time = clamp(at, 0, total)
  const audio = activeAudioClipsAt(project, time)
  const hasShotAudio = audio.some((item) => item.clip.role === 'source' && !item.clip.muted)

  const defaultLook: Look = {
    preset: 'Original',
    exposure: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
    vignette: 0,
  }

  for (let index = 1; index < placedShots.length; index += 1) {
    const shot = project.shots[index]
    const placed = placedShots[index]
    if (!shot || !placed || !shot.transition || placed.overlapBefore <= EPSILON) continue
    const overlapEnd = placed.start + placed.overlapBefore
    if (time >= placed.start - EPSILON && time <= overlapEnd + EPSILON) {
      const progress = clamp((time - placed.start) / placed.overlapBefore, 0, 1)
      const outgoing = activeFrom(project, placedShots, index - 1, time, 'outgoing', progress)
      const incoming = activeFrom(project, placedShots, index, time, 'incoming', progress)
      const active = [outgoing, incoming].filter((item): item is ActiveShot => item !== null)
      const primary = incoming ?? active[0]
      if (!primary) break
      return {
        time,
        total,
        active,
        audio,
        transition: shot.transition,
        transitionProgress: progress,
        look: primary.shot.look,
        vignette: Math.max(...active.map((item) => item.shot.look.vignette)),
        hasShotAudio,
      }
    }
  }

  let active: ActiveShot[] = []
  for (let index = 0; index < placedShots.length; index += 1) {
    const placed = placedShots[index]
    if (placed && time >= placed.start - EPSILON && time < placed.end - EPSILON) {
      const primary = activeFrom(project, placedShots, index, time, 'single', null)
      if (primary) active = [primary]
      break
    }
  }

  const primaryLook = active[0]?.shot.look ?? defaultLook
  return {
    time,
    total,
    active,
    audio,
    transition: null,
    transitionProgress: 0,
    look: primaryLook,
    vignette: primaryLook.vignette,
    hasShotAudio,
  }
}

export type MediaKind = 'file' | 'proxy'

/**
 * Draft prefers the proxy and falls back to a decodable original while it builds.
 * Full prefers the original when the browser can decode it, otherwise the proxy.
 */
export function pickMediaKind(
  asset: Asset,
  quality: 'draft' | 'full',
  canPlayOriginal: boolean,
): MediaKind | null {
  if (asset.kind === 'audio' || asset.kind === 'image') return 'file'
  const proxyReady = asset.proxy.state === 'ready'
  if (quality === 'draft') {
    if (proxyReady) return 'proxy'
    return canPlayOriginal ? 'file' : null
  }
  if (canPlayOriginal) return 'file'
  return proxyReady ? 'proxy' : null
}

/** Preview gain for one audio clip, including source gain and music ducking. */
export function audioClipPreviewVolume(
  project: Project,
  frame: PlaybackFrame,
  clip: AudioClip,
): number {
  if (clip.muted) return 0
  let gain = clip.volume
  if (clip.role === 'source') {
    gain *= project.sound.originalVolume
  } else if (
    project.sound.ducking &&
    frame.audio.some(
      (item) =>
        item.clip.role === 'source' &&
        !item.clip.muted &&
        item.clip.volume * project.sound.originalVolume > EPSILON,
    )
  ) {
    gain *= 0.4
  }
  return clamp(gain, 0, 1)
}

export interface TransitionVisual {
  outgoingOpacity: number
  incomingOpacity: number
  outgoingTransform: string
  incomingTransform: string
  /** Black veil opacity for fade-to-black. */
  veil: number
}

export function transitionVisual(transition: TransitionId, progress: number): TransitionVisual {
  const p = clamp(progress, 0, 1)
  switch (transition) {
    case 'crossfade':
      return {
        outgoingOpacity: 1,
        incomingOpacity: p,
        outgoingTransform: 'none',
        incomingTransform: 'none',
        veil: 0,
      }
    case 'fadeblack':
      return {
        outgoingOpacity: p < 0.5 ? 1 : 0,
        incomingOpacity: p <= 0.5 ? 0 : (p - 0.5) * 2,
        outgoingTransform: 'none',
        incomingTransform: 'none',
        veil: 1 - Math.abs(p * 2 - 1),
      }
    case 'slideleft':
      return {
        outgoingOpacity: 1,
        incomingOpacity: 1,
        outgoingTransform: `translateX(${(-p * 100).toFixed(2)}%)`,
        incomingTransform: `translateX(${((1 - p) * 100).toFixed(2)}%)`,
        veil: 0,
      }
    case 'slideup':
      return {
        outgoingOpacity: 1,
        incomingOpacity: 1,
        outgoingTransform: `translateY(${(-p * 100).toFixed(2)}%)`,
        incomingTransform: `translateY(${((1 - p) * 100).toFixed(2)}%)`,
        veil: 0,
      }
    case 'whip':
      return {
        outgoingOpacity: 1,
        incomingOpacity: 1,
        outgoingTransform: `translateX(${(-p * 100).toFixed(2)}%) scale(${(1 - 0.08 * p).toFixed(3)})`,
        incomingTransform: `translateX(${((1 - p) * 100).toFixed(2)}%) scale(${(0.92 + 0.08 * p).toFixed(3)})`,
        veil: 0,
      }
    case 'zoom':
      return {
        outgoingOpacity: 1,
        incomingOpacity: p,
        outgoingTransform: `scale(${(1 + 0.08 * p).toFixed(3)})`,
        incomingTransform: `scale(${(1.18 - 0.18 * p).toFixed(3)})`,
        veil: 0,
      }
    default:
      return {
        outgoingOpacity: 1,
        incomingOpacity: p,
        outgoingTransform: 'none',
        incomingTransform: 'none',
        veil: 0,
      }
  }
}
