import { newId } from './ids'
import { layout, type ProjectLayoutShot } from './layout'
import { MIN_SHOT_SOURCE, type Project, type Shot } from './project'
import type { TransitionId } from './transitions'

const EPSILON = 1e-6
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export interface ShotAtTime {
  shot: Shot
  placed: ProjectLayoutShot
  index: number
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

/** Text and captions use timeline seconds, so shorten or remove them when the cut shrinks. */
export function clampOverlaysToCut(project: Project): void {
  const total = layout(project).total
  if (total <= EPSILON) {
    project.text = null
    if (project.captions) project.captions.cues = []
    return
  }
  if (project.text) {
    if (project.text.start >= total - EPSILON) {
      project.text = null
    } else {
      project.text.end = round6(Math.min(project.text.end, total))
      if (project.text.end <= project.text.start + EPSILON) project.text = null
    }
  }
  if (project.captions) {
    project.captions.cues = project.captions.cues
      .map((cue) => ({ ...cue, end: round6(Math.min(cue.end, total)) }))
      .filter((cue) => cue.start < total - EPSILON && cue.end > cue.start + EPSILON)
  }
}

/** Trim one edge by a source-time delta (timeline px / pxPerSec × speed at the caller). */
export function trimShot(
  project: Project,
  shotId: string,
  edge: 'in' | 'out',
  sourceDelta: number,
): boolean {
  const shot = project.shots.find((candidate) => candidate.id === shotId)
  if (!shot || !Number.isFinite(sourceDelta)) return false
  const asset = project.assets.find((candidate) => candidate.id === shot.assetId)
  if (!asset) return false
  const before = edge === 'in' ? shot.srcIn : shot.srcOut
  if (edge === 'in') {
    shot.srcIn = round6(clamp(shot.srcIn + sourceDelta, 0, shot.srcOut - MIN_SHOT_SOURCE))
  } else {
    shot.srcOut = round6(
      clamp(shot.srcOut + sourceDelta, shot.srcIn + MIN_SHOT_SOURCE, asset.duration),
    )
  }
  const changed = (edge === 'in' ? shot.srcIn : shot.srcOut) !== before
  if (changed) clampOverlaysToCut(project)
  return changed
}

/** Split one shot at a timeline second. Returns the new right-hand shot id. */
export function splitShotAt(project: Project, shotId: string, time: number): string | null {
  const found = placedShot(project, shotId)
  if (!found || !Number.isFinite(time)) return null
  const { shot, placed, index } = found
  const minimumOutput = MIN_SHOT_SOURCE / shot.speed
  if (
    time - placed.start < minimumOutput - EPSILON ||
    placed.end - time < minimumOutput - EPSILON
  ) {
    return null
  }
  const sourceCut = round6(shot.srcIn + (time - placed.start) * shot.speed)
  if (
    sourceCut - shot.srcIn < MIN_SHOT_SOURCE - EPSILON ||
    shot.srcOut - sourceCut < MIN_SHOT_SOURCE - EPSILON
  ) {
    return null
  }
  const right: Shot = {
    ...shot,
    id: newId('s'),
    look: { ...shot.look },
    srcIn: sourceCut,
    transition: null,
  }
  shot.srcOut = sourceCut
  project.shots.splice(index + 1, 0, right)
  return right.id
}

export function reorderShot(project: Project, shotId: string, targetIndex: number): boolean {
  const from = project.shots.findIndex((shot) => shot.id === shotId)
  if (from < 0 || !Number.isFinite(targetIndex)) return false
  const to = clamp(Math.round(targetIndex), 0, project.shots.length - 1)
  if (from === to) return false
  const [shot] = project.shots.splice(from, 1)
  if (!shot) return false
  project.shots.splice(to, 0, shot)
  const first = project.shots[0]
  if (first) first.transition = null
  clampOverlaysToCut(project)
  return true
}

export function setShotSpeed(project: Project, shotId: string, speed: number): boolean {
  const shot = project.shots.find((candidate) => candidate.id === shotId)
  if (!shot || !Number.isFinite(speed)) return false
  const next = round6(clamp(speed, 0.25, 4))
  if (next === shot.speed) return false
  shot.speed = next
  clampOverlaysToCut(project)
  return true
}

export function setShotTransition(
  project: Project,
  shotId: string,
  transition: TransitionId | null,
): boolean {
  const index = project.shots.findIndex((shot) => shot.id === shotId)
  if (index <= 0) return false
  const shot = project.shots[index]
  if (!shot || shot.transition === transition) return false
  shot.transition = transition
  clampOverlaysToCut(project)
  return true
}

/** Set a shot edge to the source time under the playhead; refuses sub-minimum results. */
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
  const source = round6(shot.srcIn + (time - placed.start) * shot.speed)
  if (edge === 'in') {
    if (source <= shot.srcIn + EPSILON || shot.srcOut - source < MIN_SHOT_SOURCE - EPSILON) {
      return false
    }
    shot.srcIn = source
  } else {
    if (source >= shot.srcOut - EPSILON || source - shot.srcIn < MIN_SHOT_SOURCE - EPSILON) {
      return false
    }
    shot.srcOut = source
  }
  clampOverlaysToCut(project)
  return true
}

export function removeShotFromProject(project: Project, shotId: string): boolean {
  const index = project.shots.findIndex((shot) => shot.id === shotId)
  if (index < 0) return false
  project.shots.splice(index, 1)
  const first = project.shots[0]
  if (first) first.transition = null
  clampOverlaysToCut(project)
  return true
}
