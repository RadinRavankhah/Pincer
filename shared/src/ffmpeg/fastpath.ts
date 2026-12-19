import { exportPreset } from '../exports'
import { outputName } from '../naming'
import type { Project } from '../project'
import type { BuildResult } from './types'

function concatQuote(file: string): string {
  return file.replace(/'/g, "'\\''")
}

/**
 * Trim-only fast path: concat demuxer + stream copy. In/out points are keyframe-accurate
 * at best — the export sheet explains that. Caller guarantees `fastEligible(project)`.
 */
export function buildFastCommand(project: Project): BuildResult {
  const preset = exportPreset(project.export.presetId)
  const output = outputName(project.name, preset.ext)
  const lines: string[] = []

  for (const shot of project.shots) {
    const asset = project.assets.find((candidate) => candidate.id === shot.assetId)
    if (!asset) throw new Error(`Missing asset: ${shot.assetId}`)
    lines.push(
      `file '${concatQuote(asset.file)}'`,
      `inpoint ${shot.srcIn.toFixed(2)}`,
      `outpoint ${shot.srcOut.toFixed(2)}`,
    )
  }

  return {
    presetId: preset.id,
    outputName: output,
    fast: true,
    args: [
      '-y',
      '-hide_banner',
      '-nostats',
      '-progress',
      'pipe:1',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'concat.txt',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      output,
    ],
    filterGraph: '',
    extraFiles: [{ name: 'concat.txt', content: `${lines.join('\n')}\n` }],
  }
}
