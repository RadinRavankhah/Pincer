import type { ProjectLayout } from '@roughcut/shared'

export function timeAtClientX(
  clientX: number,
  laneLeft: number,
  pxPerSec: number,
  total: number,
): number {
  if (!(pxPerSec > 0)) return 0
  return Math.min(Math.max(total, 0), Math.max(0, (clientX - laneLeft) / pxPerSec))
}

/** Insert before the first shot whose midpoint is right of the pointer, then adjust for removal. */
export function reorderTarget(
  geometry: ProjectLayout,
  shotIds: readonly string[],
  shotId: string,
  pointerTime: number,
): number {
  const from = shotIds.indexOf(shotId)
  if (from < 0 || shotIds.length === 0) return -1
  let insertion = geometry.shots.length
  for (let index = 0; index < geometry.shots.length; index += 1) {
    const placed = geometry.shots[index]
    if (placed && pointerTime < (placed.start + placed.end) / 2) {
      insertion = index
      break
    }
  }
  const target = from < insertion ? insertion - 1 : insertion
  return Math.min(shotIds.length - 1, Math.max(0, target))
}

export function jumpCut(geometry: ProjectLayout, current: number, direction: -1 | 1): number {
  const cuts = [0, ...geometry.shots.slice(1).map((shot) => shot.start), geometry.total].sort(
    (a, b) => a - b,
  )
  if (direction < 0) {
    const previous = cuts.filter((cut) => cut < current - 0.05)
    return previous[previous.length - 1] ?? 0
  }
  return cuts.find((cut) => cut > current + 0.05) ?? geometry.total
}
