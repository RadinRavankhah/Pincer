import { TRANSITION_DURATION } from './transitions'

export interface LayoutShotInput {
  start: number
  srcIn: number
  srcOut: number
  speed: number
  transition: string | null
}

export interface LayoutAudioClipInput {
  start: number
  srcIn: number
  srcOut: number
  speed: number
}

export interface LayoutProjectInput {
  shots: readonly LayoutShotInput[]
  audioClips?: readonly LayoutAudioClipInput[]
  text?: { start?: number; end: number } | null
  captions?: { cues: readonly { start?: number; end: number }[] } | null
}

export interface ProjectLayoutShot {
  index: number
  /** Output timeline start (s), absolute. */
  start: number
  /** Output timeline end (s). */
  end: number
  /** Shot length after speed: (srcOut − srcIn) / speed. */
  duration: number
  /** Overlap with the previous shot when a transition is present, else 0. */
  overlapBefore: number
}

export interface ProjectLayoutAudioClip {
  index: number
  start: number
  end: number
  duration: number
}

export interface ProjectLayout {
  shots: ProjectLayoutShot[]
  audio: ProjectLayoutAudioClip[]
  total: number
}

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6
const EPSILON = 1e-6

export function shotDuration(shot: Pick<LayoutShotInput, 'srcIn' | 'srcOut' | 'speed'>): number {
  return round6((shot.srcOut - shot.srcIn) / shot.speed)
}

/** Standard transition overlap for a seam, clamped to both neighbours. */
export function transitionOverlap(previousDuration: number, duration: number): number {
  return round6(Math.max(0, Math.min(TRANSITION_DURATION, previousDuration, duration)))
}

/**
 * Single source of timing truth for timeline v2: positions are absolute, gaps stay
 * gaps, and the total is the latest end among visual clips, audio clips, text and captions.
 */
export function layout(project: LayoutProjectInput): ProjectLayout {
  const shots: ProjectLayoutShot[] = []
  let total = 0
  let previousEnd = 0

  project.shots.forEach((shot, index) => {
    const duration = shotDuration(shot)
    const start = round6(shot.start)
    const end = round6(start + duration)
    const overlap = index > 0 && shot.transition ? Math.max(0, round6(previousEnd - start)) : 0
    shots.push({ index, start, end, duration, overlapBefore: overlap })
    total = Math.max(total, end)
    previousEnd = end
  })

  const audio: ProjectLayoutAudioClip[] = []
  ;(project.audioClips ?? []).forEach((clip, index) => {
    const duration = shotDuration(clip)
    const start = round6(clip.start)
    const end = round6(start + duration)
    audio.push({ index, start, end, duration })
    total = Math.max(total, end)
  })

  if (project.text) total = Math.max(total, project.text.end)
  if (project.captions) {
    for (const cue of project.captions.cues) total = Math.max(total, cue.end)
  }

  return { shots, audio, total: round6(total) }
}

/** True when the project has video/image content on the visual timeline. */
export function hasVisualShots(project: { shots: readonly unknown[] }): boolean {
  return project.shots.length > 0
}

/** True when there is anything that can be exported. */
export function hasTimelineContent(project: LayoutProjectInput): boolean {
  return layout(project).total > EPSILON
}

export function hasVisualContent(
  project: Pick<LayoutProjectInput, 'shots' | 'text' | 'captions'>,
): boolean {
  if (project.shots.length > 0) return true
  if (project.text) return true
  if (project.captions && project.captions.cues.length > 0) return true
  return false
}

export function hasUnmutedAudio(project: { audioClips: readonly { muted?: boolean }[] }): boolean {
  return project.audioClips.some((clip) => clip.muted !== true)
}
