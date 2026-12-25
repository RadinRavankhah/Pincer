export const EXPORT_PRESET_IDS = ['mp4-1080', 'mp4-720', 'mp3', 'gif'] as const

export type ExportPresetId = (typeof EXPORT_PRESET_IDS)[number]

export interface ExportCalibrationSample {
  /** Wall seconds per timeline second, normalized by the full-export effort factor (fast = effort 1). */
  baseSecondsPerSecond: number
  /** Output MB per timeline second from the measured export. */
  mbPerSecond: number
  fast: boolean
  durationSec: number
  elapsedSeconds: number
  sizeBytes: number
  /** Full-export effort factor at measurement time (1 for fast exports). */
  effort: number
  updatedAt: string
}

/** Last successful real export measurement per preset on this machine. */
export type ExportCalibration = Partial<Record<ExportPresetId, ExportCalibrationSample>>

/** Effort multiplier used by full exports for re-encoding reasons and looks. */
export function exportEffortFactor(reasons: readonly string[]): number {
  const lookBonus = reasons.some((reason) => reason.startsWith('Look')) ? 0.05 : 0
  return 1 + 0.055 * reasons.length + lookBonus
}

export interface ExportPresetDef {
  id: ExportPresetId
  title: string
  sub: string
  ext: 'mp4' | 'mp3' | 'gif'
  /** Short side of the output frame; null for audio-only. */
  shortSide: number | null
  /** Fallback relative size factor (MB/s = 1.15 × factor), tuned from 720p benchmarks until live calibration. */
  sizeFactor: number
}

export const EXPORT_PRESETS: readonly ExportPresetDef[] = [
  { id: 'mp4-1080', title: 'MP4', sub: '1080p', ext: 'mp4', shortSide: 1080, sizeFactor: 0.73 },
  { id: 'mp4-720', title: 'MP4', sub: '720p', ext: 'mp4', shortSide: 720, sizeFactor: 0.39 },
  { id: 'mp3', title: 'Audio only', sub: 'MP3', ext: 'mp3', shortSide: null, sizeFactor: 0.021 },
  { id: 'gif', title: 'GIF', sub: '480 px wide', ext: 'gif', shortSide: 480, sizeFactor: 0.82 },
]

export function exportPreset(id: ExportPresetId): ExportPresetDef {
  const found = EXPORT_PRESETS.find((preset) => preset.id === id)
  if (!found) throw new Error(`Unknown export preset: ${id}`)
  return found
}
