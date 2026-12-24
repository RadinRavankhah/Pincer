import { layout } from '../layout'
import { lookChanged } from '../looks'
import type { Project, Shot } from '../project'

const EPSILON = 1e-6
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6

function assetById(project: Project, assetId: string) {
  return project.assets.find((asset) => asset.id === assetId)
}

function isImage(project: Project, shot: Shot): boolean {
  return assetById(project, shot.assetId)?.kind === 'image'
}

/** True when audio needs mixing/rendering rather than a plain stream copy. */
export function audioMixTouched(project: Project): boolean {
  if (project.sound.originalVolume !== 1 || project.sound.normalize) return true
  return project.audioClips.some(
    (clip) =>
      clip.role !== 'source' ||
      clip.linkedShotId === null ||
      clip.muted ||
      Math.abs(clip.volume - 1) > EPSILON,
  )
}

/** True when the visual timeline has leading space or a gap between shots. */
export function hasTimelineGap(project: Project): boolean {
  if (project.shots.length > 0) {
    const first = project.shots[0]
    if (first && first.start > EPSILON) return true
    for (let index = 1; index < project.shots.length; index += 1) {
      const previous = project.shots[index - 1]
      const current = project.shots[index]
      if (!previous || !current) continue
      const previousEnd = round6(
        previous.start + (previous.srcOut - previous.srcIn) / previous.speed,
      )
      if (current.start > previousEnd + EPSILON) return true
    }
    return false
  }
  // No shots: leading blank space before any content also counts as a gap.
  const starts: number[] = []
  for (const clip of project.audioClips) starts.push(clip.start)
  if (project.text) starts.push(project.text.start)
  if (project.captions) for (const cue of project.captions.cues) starts.push(cue.start)
  const first = starts.length > 0 ? Math.min(...starts) : 0
  return first > EPSILON
}

function linkedClipsFor(project: Project, shotId: string) {
  return project.audioClips.filter((clip) => clip.linkedShotId === shotId)
}

/**
 * Stream-copy fast path: plain contiguous video trims only, 16:9 untouched, MP4 1080p,
 * original audio at 100% with untouched linked source clips, no stills/gaps/music/clips,
 * no looks, speed, transitions, text or captions.
 */
export function fastEligible(project: Project): boolean {
  if (project.shots.length === 0) return false
  if (project.export.presetId !== 'mp4-1080') return false
  if (project.canvas.ratio !== '16:9' || project.canvas.ratioChanged) return false
  if (project.text !== null) return false
  if (project.captions !== null && project.captions.cues.length > 0) return false
  if (project.sound.originalVolume !== 1 || project.sound.normalize) return false
  if (project.audioClips.length > 0 && audioMixTouched(project)) return false

  let previousEnd: number | null = null
  let expectedAudioCount = 0
  for (let index = 0; index < project.shots.length; index += 1) {
    const shot = project.shots[index]
    if (!shot) return false
    const asset = assetById(project, shot.assetId)
    if (!asset || asset.kind !== 'video') return false
    if (shot.speed !== 1 || lookChanged(shot.look)) return false
    if (index === 0) {
      if (Math.abs(shot.start) > EPSILON) return false
    } else {
      if (previousEnd === null || Math.abs(shot.start - previousEnd) > EPSILON) return false
      if (shot.transition !== null) return false
    }
    previousEnd = round6(shot.start + (shot.srcOut - shot.srcIn) / shot.speed)

    const linked = linkedClipsFor(project, shot.id)
    if (asset.hasAudio) {
      expectedAudioCount += 1
      const clip = linked[0]
      if (
        linked.length !== 1 ||
        !clip ||
        clip.role !== 'source' ||
        clip.assetId !== shot.assetId ||
        clip.volume !== 1 ||
        clip.muted ||
        Math.abs(clip.start - shot.start) > EPSILON ||
        Math.abs(clip.srcIn - shot.srcIn) > EPSILON ||
        Math.abs(clip.srcOut - shot.srcOut) > EPSILON ||
        clip.speed !== shot.speed ||
        clip.pitch !== shot.pitch
      ) {
        return false
      }
    } else if (linked.length > 0) {
      return false
    }
  }

  if (project.audioClips.length !== expectedAudioCount) return false
  return true
}

/** Plain-language list of the edits that force a re-encode, in a stable order. */
export function encodeReasons(project: Project): string[] {
  const reasons: string[] = []

  const stills = project.shots.filter((shot) => isImage(project, shot)).length
  if (stills === 1) reasons.push('Still image')
  else if (stills > 1) reasons.push(`${stills} still images`)

  const looked = project.shots.filter((shot) => lookChanged(shot.look)).length
  if (looked === 1) reasons.push('Look applied to 1 shot')
  else if (looked > 1) reasons.push(`Look applied to ${looked} shots`)

  if (project.shots.some((shot) => shot.speed !== 1)) reasons.push('Speed change')

  const transitions = project.shots.filter(
    (shot, index) => index > 0 && shot.transition !== null,
  ).length
  if (transitions === 1) reasons.push('1 transition')
  else if (transitions > 1) reasons.push(`${transitions} transitions`)

  if (hasTimelineGap(project)) reasons.push('Timeline gap')

  if (project.text !== null) reasons.push('Text overlay')
  if (project.captions !== null && project.captions.cues.length > 0) reasons.push('Captions')
  if (project.canvas.ratioChanged) reasons.push('New canvas shape')

  if (project.audioClips.some((clip) => clip.role === 'source' && clip.linkedShotId === null)) {
    reasons.push('Separate audio')
  }
  if (project.audioClips.some((clip) => clip.role === 'music')) reasons.push('Music track')
  if (project.audioClips.some((clip) => clip.muted)) reasons.push('Muted audio')
  if (project.sound.originalVolume !== 1) reasons.push('Shot volume')
  if (project.sound.normalize) reasons.push('Loudness match')

  // Ensure an empty/non-rendering graph snapshot is not used by the UI estimate.
  void layout(project)
  return reasons
}

export function linkedAudioId(project: Project, shotId: string): string | null {
  return project.audioClips.find((clip) => clip.linkedShotId === shotId)?.id ?? null
}
