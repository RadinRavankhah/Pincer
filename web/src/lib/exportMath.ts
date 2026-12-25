import {
  EXPORT_PRESETS,
  type ExportCalibration,
  type ExportCalibrationSample,
  type ExportPresetDef,
  type ExportPresetId,
  encodeReasons,
  exportEffortFactor,
  exportPreset,
  fastEligible,
  fmtEst,
  frameSize,
  type Project,
  type RatioId,
} from '@pincer/shared'

/**
 * Fallback seconds per timeline second × effort, calibrated on a 6 s 1280×720
 * fixture on this machine (ffmpeg 9.0.2, x264 medium): full 1080p 8.0 s,
 * 720p 4.1 s, MP3 0.29 s, GIF 9.0 s. Real exports refine these per preset in settings.
 */
const TIME_FACTORS: Record<ExportPresetId, number> = {
  'mp4-1080': 1.05,
  'mp4-720': 0.53,
  mp3: 0.04,
  gif: 1.07,
}

export function exportResolution(ratio: RatioId, preset: ExportPresetDef | ExportPresetId): string {
  const def = typeof preset === 'string' ? exportPreset(preset) : preset
  if (def.id === 'mp3') return '192 kbps · stereo'
  const dims = frameSize(ratio, def.shortSide ?? 480)
  if (def.id === 'gif') return `${dims.width}×${dims.height} · 12 fps`
  return `${dims.width}×${dims.height}`
}

function calibratedSample(
  calibration: ExportCalibration | undefined,
  presetId: ExportPresetId,
  fast: boolean,
): ExportCalibrationSample | undefined {
  const sample = calibration?.[presetId]
  if (!sample || sample.fast !== fast) return undefined
  if (!Number.isFinite(sample.baseSecondsPerSecond) || sample.baseSecondsPerSecond <= 0) {
    return undefined
  }
  return sample
}

export interface ExportSizeOptions {
  calibration?: ExportCalibration
  fast?: boolean
}

/** Estimate in whole MB: calibrated from the last matching real export, else the fallback factor. */
export function exportSizeMb(
  totalSeconds: number,
  presetId: ExportPresetId,
  options: ExportSizeOptions = {},
): number {
  const preset = exportPreset(presetId)
  const total = Number.isFinite(totalSeconds) ? Math.max(0, totalSeconds) : 0
  const sample =
    options.fast === undefined
      ? undefined
      : calibratedSample(options.calibration, presetId, options.fast)
  if (sample && Number.isFinite(sample.mbPerSecond) && sample.mbPerSecond >= 0) {
    return Math.max(1, Math.round(total * sample.mbPerSecond))
  }
  return Math.max(1, Math.round(total * 1.15 * preset.sizeFactor))
}

export interface ExportEstimate {
  presetId: ExportPresetId
  fast: boolean
  reasons: string[]
  seconds: number
  sizeMb: number
  resolution: string
}

/** Estimate time/size for the current cut and selected format. */
export function exportEstimate(
  project: Project,
  totalSeconds: number,
  presetId: ExportPresetId,
  calibration?: ExportCalibration,
): ExportEstimate {
  const total = Number.isFinite(totalSeconds) ? Math.max(0, totalSeconds) : 0
  const preset = exportPreset(presetId)
  const scoped: Project = { ...project, export: { presetId } }
  const fast = fastEligible(scoped)
  const reasons = encodeReasons(project)
  const effort = exportEffortFactor(reasons)
  const sample = calibratedSample(calibration, preset.id, fast)
  let seconds = 0
  if (total > 0) {
    if (sample) {
      seconds = total * sample.baseSecondsPerSecond * (fast ? 1 : effort)
    } else if (fast) {
      seconds = total * 0.03 + 0.15
    } else {
      seconds = total * 1.15 * effort * TIME_FACTORS[preset.id]
    }
  }
  return {
    presetId,
    fast,
    reasons,
    seconds,
    sizeMb: exportSizeMb(total, preset.id, { calibration, fast }),
    resolution: exportResolution(project.canvas.ratio, preset),
  }
}

export function formatEstimateSeconds(seconds: number): string {
  return fmtEst(seconds)
}

export function presetTitle(presetId: ExportPresetId): string {
  const def = EXPORT_PRESETS.find((preset) => preset.id === presetId)
  return def ? `${def.title} · ${def.sub}` : presetId
}
