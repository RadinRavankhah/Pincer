import {
  EXPORT_PRESETS,
  type ExportPresetDef,
  type ExportPresetId,
  encodeReasons,
  exportPreset,
  fastEligible,
  fmtEst,
  frameSize,
  type Project,
  type RatioId,
} from '@roughcut/shared'

const TIME_FACTORS: Record<ExportPresetId, number> = {
  'mp4-1080': 1,
  'mp4-720': 0.55,
  mp3: 0.15,
  gif: 1.35,
}

export function exportResolution(ratio: RatioId, preset: ExportPresetDef | ExportPresetId): string {
  const def = typeof preset === 'string' ? exportPreset(preset) : preset
  if (def.id === 'mp3') return '192 kbps · stereo'
  const dims = frameSize(ratio, def.shortSide ?? 480)
  if (def.id === 'gif') return `${dims.width}×${dims.height} · 12 fps`
  return `${dims.width}×${dims.height}`
}

/** Static estimate in whole MB, matching the prototype's compact sheet copy. */
export function exportSizeMb(totalSeconds: number, presetId: ExportPresetId): number {
  const preset = exportPreset(presetId)
  const total = Number.isFinite(totalSeconds) ? Math.max(0, totalSeconds) : 0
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
): ExportEstimate {
  const total = Number.isFinite(totalSeconds) ? Math.max(0, totalSeconds) : 0
  const preset = exportPreset(presetId)
  const scoped: Project = { ...project, export: { presetId } }
  const fast = fastEligible(scoped)
  const reasons = encodeReasons(project)
  let seconds = 0
  if (total > 0 && project.shots.length > 0) {
    if (fast) {
      seconds = total * 0.12 + 1.2
    } else {
      const lookBonus = reasons.some((reason) => reason.startsWith('Look')) ? 0.05 : 0
      const effort = 1 + 0.055 * reasons.length + lookBonus
      seconds = total * 1.15 * effort * TIME_FACTORS[preset.id]
    }
  }
  return {
    presetId,
    fast,
    reasons,
    seconds,
    sizeMb: exportSizeMb(total, preset.id),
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
