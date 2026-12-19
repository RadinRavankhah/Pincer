import { TRANSITION_DURATION } from './transitions'

export interface LayoutShotInput {
  srcIn: number
  srcOut: number
  speed: number
  transition: string | null
}

export interface ProjectLayoutShot {
  index: number
  /** Output timeline start (s), after transition overlaps. */
  start: number
  /** Output timeline end (s). */
  end: number
  /** Shot length after speed: (srcOut − srcIn) / speed. */
  duration: number
  /** How much of this shot overlaps the previous one (0 when no transition). */
  overlapBefore: number
}

export interface ProjectLayout {
  shots: ProjectLayoutShot[]
  total: number
}

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6

export function shotDuration(shot: Pick<LayoutShotInput, 'srcIn' | 'srcOut' | 'speed'>): number {
  return round6((shot.srcOut - shot.srcIn) / shot.speed)
}

/**
 * Single source of timing truth: total = Σdurations − Σoverlaps.
 * A transition on shot i shortens the cut by overlapping it with shot i−1 (clamped so a
 * very short neighbour can never produce a negative start). A transition on shot 0 is ignored.
 */
export function layout(project: { shots: readonly LayoutShotInput[] }): ProjectLayout {
  const shots: ProjectLayoutShot[] = []
  let cursor = 0
  let previousDuration = 0

  project.shots.forEach((shot, index) => {
    const duration = shotDuration(shot)
    const hasTransition =
      index > 0 && typeof shot.transition === 'string' && shot.transition.length > 0
    const overlapBefore = hasTransition
      ? round6(Math.min(TRANSITION_DURATION, previousDuration, duration))
      : 0
    const start = index === 0 ? 0 : round6(cursor - overlapBefore)
    const end = round6(start + duration)
    shots.push({ index, start, end, duration, overlapBefore })
    cursor = end
    previousDuration = duration
  })

  return { shots, total: round6(cursor) }
}
