import type { ProjectLayout } from '@pincer/shared'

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

export interface SnapOptions {
  /** Grid step in seconds (default 0.1 s). */
  grid?: number
  /** Magnet radius in screen pixels (default 7 px). */
  pixelThreshold?: number
}

/**
 * Snap a timeline time to the nearest important edge/candidate when close on screen,
 * otherwise to the 0.1 s grid. Negative results clamp to zero.
 */
export function snapTimelineTime(
  value: number,
  candidates: readonly number[],
  pxPerSec: number,
  options: SnapOptions = {},
): number {
  if (!Number.isFinite(value)) return 0
  const grid = options.grid ?? 0.1
  const threshold = (options.pixelThreshold ?? 7) / Math.max(pxPerSec, 0.01)
  let nearest: number | null = null
  let nearestDistance = Infinity
  for (const candidate of candidates) {
    if (!Number.isFinite(candidate)) continue
    const distance = Math.abs(candidate - value)
    if (distance <= threshold && distance < nearestDistance) {
      nearest = candidate
      nearestDistance = distance
    }
  }
  const result = nearest ?? Math.round(value / grid) * grid
  return Math.max(0, Math.round(result * 1e6) / 1e6)
}

export interface MediaTrackInput {
  /** Full source duration in seconds. Falls back to srcOut when missing. */
  assetDuration: number
  srcIn: number
  srcOut: number
  speed: number
  pxPerSec: number
}

export interface MediaTrackGeometry {
  /** Timeline pixels per source second (accounts for clip speed). */
  sourceScale: number
  /** Full-source artwork width in pixels. */
  trackWidth: number
  /** Source in-point offset in pixels from the clip's left edge. */
  trackOffset: number
  /** Visible window width in pixels (srcOut - srcIn). */
  visibleWidth: number
}

/**
 * Maps a media asset's full-duration artwork (video sprite sheet or audio waveform)
 * onto timeline pixels. Zoom changes trackWidth/trackOffset proportionally; trimming
 * changes only which window of the fixed track is visible (crop, never squish).
 */
export function mediaTrackGeometry(input: MediaTrackInput): MediaTrackGeometry {
  const pxPerSec = Number.isFinite(input.pxPerSec) ? Math.max(0, input.pxPerSec) : 0
  const speed = Number.isFinite(input.speed) && input.speed > 0 ? input.speed : 1
  const srcIn = Number.isFinite(input.srcIn) ? Math.max(0, input.srcIn) : 0
  const srcOut = Number.isFinite(input.srcOut) ? Math.max(srcIn, input.srcOut) : srcIn
  const assetDuration =
    Number.isFinite(input.assetDuration) && input.assetDuration > 0 ? input.assetDuration : srcOut
  const sourceScale = pxPerSec / speed
  return {
    sourceScale,
    trackWidth: assetDuration * sourceScale,
    trackOffset: srcIn * sourceScale,
    visibleWidth: (srcOut - srcIn) * sourceScale,
  }
}
