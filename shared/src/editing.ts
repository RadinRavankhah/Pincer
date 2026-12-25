import { newId } from './ids'
import { layout, type ProjectLayoutShot, shotDuration, transitionOverlap } from './layout'
import { makeLook } from './looks'
import {
  type Asset,
  type AudioClip,
  DEFAULT_STILL_DURATION,
  MAX_STILL_DURATION,
  MAX_TIMELINE_TIME,
  MIN_AUDIO_SOURCE,
  MIN_SHOT_SOURCE,
  type Project,
  SHOT_FIT_IDS,
  type Shot,
  type ShotFit,
} from './project'
import type { TransitionId } from './transitions'
import { TRANSITION_IDS } from './transitions'

const EPSILON = 1e-6
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export interface ShotAtTime {
  shot: Shot
  placed: ProjectLayoutShot
  index: number
}

interface Snapshot {
  shots: Shot[]
  audioClips: AudioClip[]
}

function snapshot(project: Project): Snapshot {
  return {
    shots: project.shots.map((shot) => ({ ...shot, look: { ...shot.look } })),
    audioClips: project.audioClips.map((clip) => ({ ...clip })),
  }
}

function restore(project: Project, snap: Snapshot): void {
  project.shots = snap.shots
  project.audioClips = snap.audioClips
}

function sortShots(project: Project): void {
  project.shots.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
}

function assetFor(project: Project, assetId: string): Asset | undefined {
  return project.assets.find((asset) => asset.id === assetId)
}

function isImageShot(project: Project, shot: Shot): boolean {
  return assetFor(project, shot.assetId)?.kind === 'image'
}

function shotEnd(shot: Shot): number {
  return round6(shot.start + shotDuration(shot))
}

export function sourceAudioForShot(project: Project, shotId: string): AudioClip | undefined {
  return project.audioClips.find((clip) => clip.linkedShotId === shotId)
}

function removeLinkedAudio(project: Project, shotId: string): void {
  project.audioClips = project.audioClips.filter((clip) => clip.linkedShotId !== shotId)
}

function syncLinkedAudio(project: Project, shot: Shot): void {
  const asset = assetFor(project, shot.assetId)
  const canHaveAudio = Boolean(asset && asset.kind === 'video' && asset.hasAudio)
  if (!canHaveAudio) {
    removeLinkedAudio(project, shot.id)
    return
  }
  for (const clip of project.audioClips) {
    if (clip.linkedShotId !== shot.id) continue
    clip.start = shot.start
    clip.srcIn = shot.srcIn
    clip.srcOut = shot.srcOut
    clip.speed = shot.speed
    clip.pitch = shot.pitch
  }
}

function candidateCollides(
  project: Project,
  start: number,
  end: number,
  ignoreIds: readonly string[],
): boolean {
  for (const other of project.shots) {
    if (ignoreIds.includes(other.id)) continue
    const otherStart = other.start
    const otherEnd = shotEnd(other)
    if (start < otherEnd - EPSILON && otherStart < end - EPSILON) return true
  }
  return false
}

function shotsValid(project: Project): boolean {
  const shots = project.shots
  for (let index = 0; index < shots.length; index += 1) {
    const shot = shots[index]
    if (!shot) return false
    if (!Number.isFinite(shot.start) || shot.start < -EPSILON) return false
    if (shot.start > MAX_TIMELINE_TIME + EPSILON) return false
    if (shotEnd(shot) > MAX_TIMELINE_TIME + EPSILON) return false
    if (index === 0) {
      if (shot.transition !== null) return false
      continue
    }
    const previous = shots[index - 1]
    if (!previous) return false
    if (shot.start < previous.start - EPSILON) return false
    const previousDuration = shotDuration(previous)
    const previousEnd = round6(previous.start + previousDuration)
    const overlap = round6(previousEnd - shot.start)
    if (shot.transition !== null) {
      const expected = transitionOverlap(previousDuration, shotDuration(shot))
      if (Math.abs(overlap - expected) > EPSILON) return false
    } else if (overlap > EPSILON) {
      return false
    }
  }
  return true
}

/** Recompute transitioned successors so their standard overlap follows a changed neighbour. */
function normalizeForward(project: Project, fromIndex: number): void {
  for (let index = fromIndex + 1; index < project.shots.length; index += 1) {
    const previous = project.shots[index - 1]
    const current = project.shots[index]
    if (!previous || !current) break
    if (current.transition === null) continue
    const previousEnd = round6(previous.start + shotDuration(previous))
    const overlap = transitionOverlap(shotDuration(previous), shotDuration(current))
    const desired = round6(previousEnd - overlap)
    if (Math.abs(current.start - desired) > EPSILON) {
      current.start = desired
      syncLinkedAudio(project, current)
    }
  }
  sortShots(project)
}

export function shotAtTime(project: Project, time: number): ShotAtTime | null {
  const placedShots = layout(project).shots
  for (const placed of placedShots) {
    if (time >= placed.start - EPSILON && time < placed.end - EPSILON) {
      const shot = project.shots[placed.index]
      if (shot) return { shot, placed, index: placed.index }
    }
  }
  return null
}

function placedShot(project: Project, shotId: string): ShotAtTime | null {
  const index = project.shots.findIndex((shot) => shot.id === shotId)
  if (index < 0) return null
  const shot = project.shots[index]
  const placed = layout(project).shots[index]
  return shot && placed ? { shot, placed, index } : null
}

export interface CloseGapResult {
  /** Gap length in seconds before the shot (0 when there was none). */
  gap: number
  closed: boolean
  blockedBy: 'caption' | 'invalid' | null
}

/** Length of the visual gap immediately before a shot (including a leading gap). */
export function gapBeforeShot(project: Project, shotId: string): number {
  const index = project.shots.findIndex((candidate) => candidate.id === shotId)
  const shot = project.shots[index]
  if (!shot) return 0
  const previous = index > 0 ? project.shots[index - 1] : undefined
  const previousEnd = previous ? shotEnd(previous) : 0
  const gap = round6(shot.start - previousEnd)
  return gap > EPSILON ? gap : 0
}

/**
 * Close the visual gap before a shot: pull that shot and every later shot (with
 * linked/source audio and any audio/text/caption clips starting at or after it)
 * left by the gap length. Clips inside or spanning the gap stay put; a caption
 * crossing the gap blocks the command instead of creating overlapping cues.
 */
export function closeGapBeforeShot(project: Project, shotId: string): CloseGapResult {
  const index = project.shots.findIndex((candidate) => candidate.id === shotId)
  const shot = project.shots[index]
  if (!shot) return { gap: 0, closed: false, blockedBy: null }
  const gap = gapBeforeShot(project, shotId)
  if (gap <= EPSILON) return { gap: 0, closed: false, blockedBy: null }
  const threshold = shot.start
  const gapStart = round6(threshold - gap)
  if (
    project.captions?.cues.some(
      (cue) => cue.start < threshold - EPSILON && cue.end > gapStart + EPSILON,
    )
  ) {
    return { gap, closed: false, blockedBy: 'caption' }
  }
  const backup = JSON.parse(
    JSON.stringify({
      shots: project.shots,
      audioClips: project.audioClips,
      text: project.text,
      captions: project.captions,
    }),
  ) as Pick<Project, 'shots' | 'audioClips' | 'text' | 'captions'>
  for (let cursor = index; cursor < project.shots.length; cursor += 1) {
    const current = project.shots[cursor]
    if (!current) continue
    current.start = round6(current.start - gap)
    syncLinkedAudio(project, current)
  }
  for (const clip of project.audioClips) {
    if (clip.linkedShotId === null && clip.start >= threshold - EPSILON) {
      clip.start = round6(clip.start - gap)
    }
  }
  if (project.text && project.text.start >= threshold - EPSILON) {
    project.text.start = round6(project.text.start - gap)
    project.text.end = round6(project.text.end - gap)
  }
  if (project.captions) {
    for (const cue of project.captions.cues) {
      if (cue.start >= threshold - EPSILON) {
        cue.start = round6(cue.start - gap)
        cue.end = round6(cue.end - gap)
      }
    }
  }
  if (!shotsValid(project)) {
    project.shots = backup.shots
    project.audioClips = backup.audioClips
    project.text = backup.text
    project.captions = backup.captions
    return { gap, closed: false, blockedBy: 'invalid' }
  }
  return { gap, closed: true, blockedBy: null }
}

/** Trim one edge. Non-rippling: gaps are allowed to appear, neighbours never move unless a transition seam forces an overlap update. */
export function trimShot(
  project: Project,
  shotId: string,
  edge: 'in' | 'out',
  sourceDelta: number,
): boolean {
  const found = placedShot(project, shotId)
  if (!found || !Number.isFinite(sourceDelta)) return false
  const { shot, index } = found
  const asset = assetFor(project, shot.assetId)
  if (!asset) return false
  const image = asset.kind === 'image'
  const before = JSON.stringify({ shots: project.shots, audioClips: project.audioClips })
  const snap = snapshot(project)

  if (edge === 'out') {
    const currentDuration = shotDuration(shot)
    let desiredDuration = currentDuration + (image ? sourceDelta : sourceDelta / shot.speed)
    const minDuration = image ? MIN_SHOT_SOURCE : MIN_SHOT_SOURCE / shot.speed
    let maxDuration = image ? MAX_STILL_DURATION : (asset.duration - shot.srcIn) / shot.speed
    const next = project.shots[index + 1]
    if (next && next.transition === null) {
      // Stop at the next clip instead of overlapping it.
      const room = round6(next.start - shot.start)
      if (room < minDuration - EPSILON) return false
      maxDuration = Math.min(maxDuration, room)
    }
    desiredDuration = clamp(desiredDuration, minDuration, maxDuration)
    if (Math.abs(desiredDuration - currentDuration) <= EPSILON) return false
    if (image) {
      shot.srcIn = 0
      shot.srcOut = round6(desiredDuration)
    } else {
      shot.srcOut = round6(shot.srcIn + desiredDuration * shot.speed)
    }
    syncLinkedAudio(project, shot)
    normalizeForward(project, index)
    sortShots(project)
    if (!shotsValid(project)) {
      restore(project, snap)
      return false
    }
    return JSON.stringify({ shots: project.shots, audioClips: project.audioClips }) !== before
  }

  // Trim in: move the start edge and keep the right end fixed.
  const previous = project.shots[index - 1]
  const previousEnd = previous ? shotEnd(previous) : 0
  const oldEnd = shotEnd(shot)
  const currentDuration = shotDuration(shot)
  const desiredOutputStart = round6(shot.start + (image ? sourceDelta : sourceDelta / shot.speed))
  let start = Math.max(0, desiredOutputStart)
  let brokeTransition = false

  if (shot.transition !== null) {
    brokeTransition = true
    shot.transition = null
    if (start < previousEnd) start = previousEnd
  } else if (start < previousEnd) {
    start = previousEnd
  }
  // A trim-in cannot pass the right edge or leave less than the minimum duration.
  const minOutput = image ? MIN_SHOT_SOURCE : MIN_SHOT_SOURCE / shot.speed
  if (start > oldEnd - minOutput + EPSILON) {
    if (!brokeTransition) {
      restore(project, snap)
      return false
    }
    start = Math.max(shot.start, previousEnd)
    if (start > oldEnd - minOutput + EPSILON) {
      restore(project, snap)
      return false
    }
  }
  const newDuration = round6(oldEnd - start)
  if (image) {
    shot.srcIn = 0
    shot.srcOut = round6(newDuration)
    shot.start = round6(start)
  } else {
    const newSrcIn = round6(shot.srcOut - newDuration * shot.speed)
    if (newSrcIn < -EPSILON) {
      restore(project, snap)
      return false
    }
    shot.srcIn = Math.max(0, newSrcIn)
    shot.start = round6(start)
    if (shot.srcOut - shot.srcIn < MIN_SHOT_SOURCE - EPSILON) {
      restore(project, snap)
      return false
    }
  }
  syncLinkedAudio(project, shot)
  if (brokeTransition) normalizeForward(project, index)
  sortShots(project)
  if (!shotsValid(project)) {
    restore(project, snap)
    return false
  }
  void currentDuration
  return JSON.stringify({ shots: project.shots, audioClips: project.audioClips }) !== before
}

/** Set a shot edge from an absolute timeline time under the playhead. */
export function trimShotAt(
  project: Project,
  shotId: string,
  edge: 'in' | 'out',
  time: number,
): boolean {
  const found = placedShot(project, shotId)
  if (!found || !Number.isFinite(time)) return false
  const { shot, placed } = found
  if (time < placed.start - EPSILON || time > placed.end + EPSILON) return false
  if (edge === 'in') {
    const sourceDelta = (time - placed.start) * shot.speed
    return trimShot(project, shotId, 'in', sourceDelta)
  }
  const sourceDelta = (time - placed.end) * shot.speed
  return trimShot(project, shotId, 'out', sourceDelta)
}

/** Split at an absolute timeline second. Returns the new right-hand shot id. */
export function splitShotAt(project: Project, shotId: string, time: number): string | null {
  const found = placedShot(project, shotId)
  if (!found || !Number.isFinite(time)) return null
  const { shot, placed, index } = found
  const image = isImageShot(project, shot)
  const speed = shot.speed
  const minimumOutput = image ? MIN_SHOT_SOURCE : MIN_SHOT_SOURCE / speed
  if (
    time - placed.start < minimumOutput - EPSILON ||
    placed.end - time < minimumOutput - EPSILON
  ) {
    return null
  }
  const leftDuration = round6(time - placed.start)
  const rightDuration = round6(placed.end - time)
  if (image) {
    const right: Shot = {
      ...shot,
      id: newId('s'),
      start: round6(time),
      srcIn: 0,
      srcOut: rightDuration,
      speed: 1,
      pitch: false,
      look: { ...shot.look },
      transition: null,
    }
    shot.srcOut = leftDuration
    project.shots.splice(index + 1, 0, right)
    return right.id
  }

  const sourceCut = round6(shot.srcIn + leftDuration * speed)
  if (
    sourceCut - shot.srcIn < MIN_SHOT_SOURCE - EPSILON ||
    shot.srcOut - sourceCut < MIN_SHOT_SOURCE - EPSILON
  ) {
    return null
  }
  const right: Shot = {
    ...shot,
    id: newId('s'),
    start: round6(time),
    srcIn: sourceCut,
    look: { ...shot.look },
    transition: null,
  }
  const originalOut = shot.srcOut
  shot.srcOut = sourceCut
  project.shots.splice(index + 1, 0, right)

  const linked = sourceAudioForShot(project, shot.id)
  if (linked) {
    linked.srcOut = sourceCut
    const rightAudio: AudioClip = {
      ...linked,
      id: newId('ac'),
      start: right.start,
      srcIn: sourceCut,
      srcOut: originalOut,
      linkedShotId: right.id,
    }
    project.audioClips.push(rightAudio)
  }
  return right.id
}

export function removeShotFromProject(project: Project, shotId: string): boolean {
  const index = project.shots.findIndex((shot) => shot.id === shotId)
  if (index < 0) return false
  project.shots.splice(index, 1)
  removeLinkedAudio(project, shotId)
  const next = project.shots[index]
  if (next && next.transition !== null) next.transition = null
  sortShots(project)
  return true
}

/**
 * Delete an unlinked source clip or music clip. Linked source audio is refused here:
 * unlink it first to delete only the audio, or delete its shot to remove both.
 */
export function removeAudioClipFromProject(project: Project, audioClipId: string): boolean {
  const clip = project.audioClips.find((candidate) => candidate.id === audioClipId)
  if (!clip || clip.linkedShotId !== null) return false
  project.audioClips = project.audioClips.filter((candidate) => candidate.id !== audioClipId)
  return true
}

export function moveShotTo(project: Project, shotId: string, start: number): boolean {
  const shot = project.shots.find((candidate) => candidate.id === shotId)
  if (!shot || !Number.isFinite(start)) return false
  const nextStart = round6(Math.max(0, start))
  if (Math.abs(shot.start - nextStart) <= EPSILON) return false
  const snap = snapshot(project)
  const index = project.shots.findIndex((candidate) => candidate.id === shotId)
  const oldNext = project.shots[index + 1]
  if (oldNext) oldNext.transition = null
  const duration = shotDuration(shot)
  const newEnd = round6(nextStart + duration)
  if (newEnd > MAX_TIMELINE_TIME + EPSILON) return false
  if (candidateCollides(project, nextStart, newEnd, [shot.id])) return false
  shot.transition = null
  shot.start = nextStart
  syncLinkedAudio(project, shot)
  sortShots(project)
  const newIndex = project.shots.findIndex((candidate) => candidate.id === shotId)
  const newNext = project.shots[newIndex + 1]
  if (newNext && newNext.transition !== null) newNext.transition = null
  if (!shotsValid(project)) {
    restore(project, snap)
    return false
  }
  return true
}

export function setShotSpeed(project: Project, shotId: string, speed: number): boolean {
  const index = project.shots.findIndex((shot) => shot.id === shotId)
  if (index < 0 || !Number.isFinite(speed)) return false
  const shot = project.shots[index]
  if (!shot || isImageShot(project, shot)) return false
  const next = round6(clamp(speed, 0.25, 4))
  if (Math.abs(next - shot.speed) <= EPSILON) return false
  const snap = snapshot(project)
  shot.speed = next
  if (shot.transition !== null && index > 0) {
    const previous = project.shots[index - 1]
    if (previous) {
      const previousEnd = shotEnd(previous)
      shot.start = round6(
        previousEnd - transitionOverlap(shotDuration(previous), shotDuration(shot)),
      )
    }
  }
  syncLinkedAudio(project, shot)
  normalizeForward(project, index)
  sortShots(project)
  if (!shotsValid(project)) {
    restore(project, snap)
    return false
  }
  return true
}

export function setShotFit(project: Project, shotId: string, fit: ShotFit): boolean {
  const shot = project.shots.find((candidate) => candidate.id === shotId)
  if (!shot || !isImageShot(project, shot) || !SHOT_FIT_IDS.includes(fit)) return false
  if ((shot.fit ?? 'cover') === fit) return false
  shot.fit = fit
  return true
}

export function setShotPitch(project: Project, shotId: string, pitch: boolean): boolean {
  const shot = project.shots.find((candidate) => candidate.id === shotId)
  if (!shot || shot.pitch === pitch) return false
  shot.pitch = pitch
  syncLinkedAudio(project, shot)
  return true
}

export function setShotTransition(
  project: Project,
  shotId: string,
  transition: TransitionId | null,
): boolean {
  const index = project.shots.findIndex((shot) => shot.id === shotId)
  if (index < 0) return false
  if (transition !== null && !TRANSITION_IDS.includes(transition)) return false
  if (index === 0) return false
  const shot = project.shots[index]
  const previous = project.shots[index - 1]
  if (!shot || !previous) return false
  if (shot.transition === transition) return false
  const snap = snapshot(project)
  const previousDuration = shotDuration(previous)
  const previousEnd = shotEnd(previous)

  if (transition !== null) {
    // A gap disables the transition at this seam.
    if (shot.start > previousEnd + EPSILON) return false
    const overlap = transitionOverlap(previousDuration, shotDuration(shot))
    const newStart = round6(previousEnd - overlap)
    const newEnd = round6(newStart + shotDuration(shot))
    if (candidateCollides(project, newStart, newEnd, [shot.id, previous.id])) return false
    shot.transition = transition
    shot.start = newStart
    syncLinkedAudio(project, shot)
    normalizeForward(project, index)
    sortShots(project)
    if (!shotsValid(project)) {
      restore(project, snap)
      return false
    }
    return true
  }

  // Remove transition: restore the later clip to the previous end and settle touching successors.
  const overlap = round6(previousEnd - shot.start)
  shot.transition = null
  if (overlap <= EPSILON) {
    syncLinkedAudio(project, shot)
    return true
  }
  shot.start = previousEnd
  syncLinkedAudio(project, shot)
  for (let cursor = index + 1; cursor < project.shots.length; cursor += 1) {
    const prev = project.shots[cursor - 1]
    const current = project.shots[cursor]
    if (!prev || !current) break
    const prevEnd = shotEnd(prev)
    if (current.transition !== null) {
      current.start = round6(prevEnd - transitionOverlap(shotDuration(prev), shotDuration(current)))
      syncLinkedAudio(project, current)
    } else if (current.start < prevEnd - EPSILON) {
      current.start = prevEnd
      syncLinkedAudio(project, current)
    }
  }
  sortShots(project)
  if (!shotsValid(project)) {
    restore(project, snap)
    return false
  }
  return true
}

/** Layout placement for an audio clip id, matching layout(project).audio order. */
export function placedAudio(project: Project, audioClipId: string) {
  const index = project.audioClips.findIndex((clip) => clip.id === audioClipId)
  if (index < 0) return null
  return layout(project).audio[index] ?? null
}

/** Move audio. A linked source clip moves its linked video (and vice versa). */
export function moveAudioClipTo(project: Project, audioClipId: string, start: number): boolean {
  const clip = project.audioClips.find((candidate) => candidate.id === audioClipId)
  if (!clip || !Number.isFinite(start)) return false
  if (clip.linkedShotId) return moveShotTo(project, clip.linkedShotId, start)
  const next = round6(Math.max(0, start))
  if (Math.abs(clip.start - next) <= EPSILON) return false
  const duration = shotDuration(clip)
  if (next + duration > MAX_TIMELINE_TIME + EPSILON) return false
  clip.start = next
  return true
}

export function unlinkAudio(project: Project, audioClipId: string): boolean {
  const clip = project.audioClips.find((candidate) => candidate.id === audioClipId)
  if (!clip || clip.linkedShotId === null) return false
  clip.linkedShotId = null
  return true
}

export function muteAudioClip(project: Project, audioClipId: string, muted: boolean): boolean {
  const clip = project.audioClips.find((candidate) => candidate.id === audioClipId)
  if (!clip || clip.muted === muted) return false
  clip.muted = muted
  return true
}

export function setAudioClipVolume(project: Project, audioClipId: string, volume: number): boolean {
  const clip = project.audioClips.find((candidate) => candidate.id === audioClipId)
  if (!clip || !Number.isFinite(volume)) return false
  const next = round6(clamp(volume, 0, 1))
  if (Math.abs(clip.volume - next) <= EPSILON) return false
  clip.volume = next
  return true
}

export interface AddShotOptions {
  start?: number
  duration?: number
}

/** Create and append/insert a video or still shot; videos with audio get a linked source clip. */
export function addShotToProject(
  project: Project,
  asset: Asset,
  options: AddShotOptions = {},
): Shot | null {
  if (asset.kind !== 'video' && asset.kind !== 'image') return null
  const start = round6(options.start ?? layout(project).total)
  if (start < 0 || !Number.isFinite(start)) return null
  let shot: Shot
  if (asset.kind === 'image') {
    const duration = clamp(
      round6(options.duration ?? DEFAULT_STILL_DURATION),
      MIN_SHOT_SOURCE,
      MAX_STILL_DURATION,
    )
    shot = {
      id: newId('s'),
      assetId: asset.id,
      start,
      srcIn: 0,
      srcOut: duration,
      speed: 1,
      pitch: false,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
      fit: 'cover',
    }
  } else {
    const duration = round6(asset.duration)
    if (duration < MIN_SHOT_SOURCE) return null
    shot = {
      id: newId('s'),
      assetId: asset.id,
      start,
      srcIn: 0,
      srcOut: duration,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    }
  }
  const end = round6(start + shotDuration(shot))
  if (end > MAX_TIMELINE_TIME + EPSILON) return null
  if (candidateCollides(project, start, end, [])) return null
  project.shots.push(shot)
  sortShots(project)
  if (asset.kind === 'video' && asset.hasAudio) {
    project.audioClips.push({
      id: newId('ac'),
      assetId: asset.id,
      role: 'source',
      start: shot.start,
      srcIn: shot.srcIn,
      srcOut: shot.srcOut,
      speed: shot.speed,
      pitch: shot.pitch,
      volume: 1,
      muted: false,
      linkedShotId: shot.id,
    })
  }
  return shot
}

export interface AddAudioOptions {
  start?: number
  duration?: number
  volume?: number
}

/** Add a standalone music/audio clip. Defaults to a music bed at 0. */
export function addMusicClipToProject(
  project: Project,
  asset: Asset,
  options: AddAudioOptions = {},
): AudioClip | null {
  if (asset.kind !== 'audio') return null
  const start = round6(options.start ?? 0)
  if (start < 0 || !Number.isFinite(start)) return null
  const maxSource = round6(asset.duration)
  if (maxSource < MIN_AUDIO_SOURCE) return null
  const srcOut = clamp(round6(options.duration ?? maxSource), MIN_AUDIO_SOURCE, maxSource)
  const clip: AudioClip = {
    id: newId('ac'),
    assetId: asset.id,
    role: 'music',
    start,
    srcIn: 0,
    srcOut,
    speed: 1,
    pitch: true,
    volume: clamp(round6(options.volume ?? 0.6), 0, 1),
    muted: false,
    linkedShotId: null,
  }
  project.audioClips.push(clip)
  return clip
}

/** Trim an unlinked source or music clip edge. `delta` is in timeline seconds. */
export function trimAudioClip(
  project: Project,
  audioClipId: string,
  edge: 'in' | 'out',
  delta: number,
): boolean {
  const index = project.audioClips.findIndex((candidate) => candidate.id === audioClipId)
  const clip = index >= 0 ? project.audioClips[index] : undefined
  if (!clip || clip.linkedShotId !== null || !Number.isFinite(delta)) return false
  const asset = assetFor(project, clip.assetId)
  if (!asset) return false
  const speed = clip.speed
  const oldStart = clip.start
  const oldSrcIn = clip.srcIn
  const oldSrcOut = clip.srcOut
  const oldDuration = round6((oldSrcOut - oldSrcIn) / speed)
  const oldEnd = round6(oldStart + oldDuration)
  const minOutput = MIN_AUDIO_SOURCE / speed

  if (edge === 'out') {
    const maxSource = asset.duration > 0 ? asset.duration : oldSrcOut
    const maxOutput = round6((maxSource - oldSrcIn) / speed)
    if (maxOutput < minOutput - EPSILON) return false
    const desired = clamp(oldDuration + delta, minOutput, maxOutput)
    const nextOut = round6(oldSrcIn + desired * speed)
    if (Math.abs(nextOut - oldSrcOut) <= EPSILON) return false
    if (oldStart + desired > MAX_TIMELINE_TIME + EPSILON) return false
    clip.srcOut = nextOut
    return true
  }

  // 'in': move the start while keeping the right end fixed.
  const minStart = Math.max(0, round6(oldStart - oldSrcIn / speed))
  const maxStart = round6(oldEnd - minOutput)
  if (maxStart < minStart - EPSILON) return false
  const desiredStart = round6(clamp(oldStart + delta, minStart, maxStart))
  if (Math.abs(desiredStart - oldStart) <= EPSILON) return false
  const nextIn = round6(oldSrcIn + (desiredStart - oldStart) * speed)
  if (nextIn < -EPSILON || oldSrcOut - nextIn < MIN_AUDIO_SOURCE - EPSILON) return false
  clip.start = desiredStart
  clip.srcIn = Math.max(0, nextIn)
  return true
}

/** Add an unlinked source-audio clip without a video shot (video dropped on the audio lane). */
export function addSourceAudioClipToProject(
  project: Project,
  asset: Asset,
  options: AddAudioOptions = {},
): AudioClip | null {
  if (asset.kind !== 'video' || !asset.hasAudio) return null
  const start = round6(options.start ?? 0)
  if (start < 0 || !Number.isFinite(start)) return null
  const maxSource = round6(asset.duration)
  if (maxSource < MIN_AUDIO_SOURCE) return null
  const srcOut = clamp(round6(options.duration ?? maxSource), MIN_AUDIO_SOURCE, maxSource)
  if (start + srcOut > MAX_TIMELINE_TIME + EPSILON) return null
  const clip: AudioClip = {
    id: newId('ac'),
    assetId: asset.id,
    role: 'source',
    start,
    srcIn: 0,
    srcOut,
    speed: 1,
    pitch: true,
    volume: 1,
    muted: false,
    linkedShotId: null,
  }
  project.audioClips.push(clip)
  return clip
}

/** Move a text overlay on the timeline, preserving its duration. */
export function moveTextTo(project: Project, start: number): boolean {
  const text = project.text
  if (!text || !Number.isFinite(start)) return false
  const duration = round6(text.end - text.start)
  if (duration <= EPSILON) return false
  const next = round6(clamp(start, 0, MAX_TIMELINE_TIME - duration))
  if (Math.abs(next - text.start) <= EPSILON) return false
  text.start = next
  text.end = round6(next + duration)
  return true
}

/** Trim a text overlay edge to an absolute timeline time. */
export function trimText(project: Project, edge: 'in' | 'out', time: number): boolean {
  const text = project.text
  if (!text || !Number.isFinite(time)) return false
  if (edge === 'in') {
    const next = round6(clamp(time, 0, text.end - 0.1))
    if (Math.abs(next - text.start) <= EPSILON) return false
    text.start = next
    return true
  }
  const next = round6(clamp(time, text.start + 0.1, MAX_TIMELINE_TIME))
  if (Math.abs(next - text.end) <= EPSILON) return false
  text.end = next
  return true
}

/** Move one caption cue, preserving its duration and staying between its neighbours. */
export function moveCaptionCue(project: Project, index: number, start: number): boolean {
  const cues = project.captions?.cues
  const cue = cues?.[index]
  if (!cues || !cue || !Number.isFinite(start)) return false
  const duration = round6(cue.end - cue.start)
  if (duration <= EPSILON) return false
  const previousEnd = index > 0 ? (cues[index - 1]?.end ?? 0) : 0
  const nextStart =
    index < cues.length - 1 ? (cues[index + 1]?.start ?? MAX_TIMELINE_TIME) : MAX_TIMELINE_TIME
  const min = previousEnd
  const max = Math.min(MAX_TIMELINE_TIME - duration, nextStart - duration)
  if (max < min - EPSILON) return false
  const next = round6(clamp(start, min, max))
  if (Math.abs(next - cue.start) <= EPSILON) return false
  cue.start = next
  cue.end = round6(next + duration)
  return true
}

/** Trim one caption cue edge to an absolute timeline time, respecting neighbouring cues. */
export function trimCaptionCue(
  project: Project,
  index: number,
  edge: 'in' | 'out',
  time: number,
): boolean {
  const cues = project.captions?.cues
  const cue = cues?.[index]
  if (!cues || !cue || !Number.isFinite(time)) return false
  if (edge === 'in') {
    const previousEnd = index > 0 ? (cues[index - 1]?.end ?? 0) : 0
    const next = round6(clamp(time, previousEnd, cue.end - 0.1))
    if (Math.abs(next - cue.start) <= EPSILON) return false
    cue.start = next
    return true
  }
  const nextStart =
    index < cues.length - 1 ? (cues[index + 1]?.start ?? MAX_TIMELINE_TIME) : MAX_TIMELINE_TIME
  const next = round6(clamp(time, cue.start + 0.1, Math.min(MAX_TIMELINE_TIME, nextStart)))
  if (Math.abs(next - cue.end) <= EPSILON) return false
  cue.end = next
  return true
}
