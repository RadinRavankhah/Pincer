import { lookChanged } from '../looks'
import type { Project } from '../project'

/** True when the audio needs mixing/rendering rather than a stream copy. */
export function audioMixTouched(project: Project): boolean {
  return project.music !== null || project.sound.originalVolume !== 1 || project.sound.normalize
}

/**
 * Stream-copy fast path: trims only, 16:9 untouched, MP4 1080p, original audio at 100%,
 * no music, no looks, speed 1, no transitions, no text, no captions.
 */
export function fastEligible(project: Project): boolean {
  if (project.shots.length === 0) return false
  if (project.export.presetId !== 'mp4-1080') return false
  if (project.canvas.ratio !== '16:9' || project.canvas.ratioChanged) return false
  if (project.text !== null) return false
  if (project.captions !== null && project.captions.cues.length > 0) return false
  if (audioMixTouched(project)) return false
  return project.shots.every(
    (shot, index) =>
      shot.speed === 1 && !lookChanged(shot.look) && (index === 0 || shot.transition === null),
  )
}

/** Plain-language list of the edits that force a re-encode, in a stable order. */
export function encodeReasons(project: Project): string[] {
  const reasons: string[] = []

  const looked = project.shots.filter((shot) => lookChanged(shot.look)).length
  if (looked === 1) reasons.push('Look applied to 1 shot')
  else if (looked > 1) reasons.push(`Look applied to ${looked} shots`)

  if (project.shots.some((shot) => shot.speed !== 1)) reasons.push('Speed change')

  const transitions = project.shots.filter(
    (shot, index) => index > 0 && shot.transition !== null,
  ).length
  if (transitions === 1) reasons.push('1 transition')
  else if (transitions > 1) reasons.push(`${transitions} transitions`)

  if (project.text !== null) reasons.push('Text overlay')
  if (project.captions !== null && project.captions.cues.length > 0) reasons.push('Captions')
  if (project.canvas.ratioChanged) reasons.push('New canvas shape')
  if (project.music !== null) reasons.push('Music track')
  if (project.sound.originalVolume !== 1) reasons.push('Shot volume')
  if (project.sound.normalize) reasons.push('Loudness match')

  return reasons
}
