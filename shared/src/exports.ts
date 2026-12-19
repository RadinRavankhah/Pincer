export const EXPORT_PRESET_IDS = ['mp4-1080', 'mp4-720', 'mp3', 'gif'] as const

export type ExportPresetId = (typeof EXPORT_PRESET_IDS)[number]

export interface ExportPresetDef {
  id: ExportPresetId
  title: string
  sub: string
  ext: 'mp4' | 'mp3' | 'gif'
  /** Short side of the output frame; null for audio-only. */
  shortSide: number | null
  /** Relative file-size factor, calibrated once real exports run (sizes are estimates until then). */
  sizeFactor: number
}

export const EXPORT_PRESETS: readonly ExportPresetDef[] = [
  { id: 'mp4-1080', title: 'MP4', sub: '1080p', ext: 'mp4', shortSide: 1080, sizeFactor: 1 },
  { id: 'mp4-720', title: 'MP4', sub: '720p', ext: 'mp4', shortSide: 720, sizeFactor: 0.46 },
  { id: 'mp3', title: 'Audio only', sub: 'MP3', ext: 'mp3', shortSide: null, sizeFactor: 0.1 },
  { id: 'gif', title: 'GIF', sub: '480 px wide', ext: 'gif', shortSide: 480, sizeFactor: 0.37 },
]

export function exportPreset(id: ExportPresetId): ExportPresetDef {
  const found = EXPORT_PRESETS.find((preset) => preset.id === id)
  if (!found) throw new Error(`Unknown export preset: ${id}`)
  return found
}
