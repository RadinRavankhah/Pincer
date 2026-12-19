import type { ExportPresetId } from '../exports'

export interface ExtraFile {
  name: string
  content: string
}

export interface BuildResult {
  presetId: ExportPresetId
  outputName: string
  /** True when the command only stream-copies trims (concat demuxer, no filter graph). */
  fast: boolean
  /** ffmpeg arguments after the binary, ending with the output file name. */
  args: string[]
  /** The -filter_complex graph (empty string on the fast path). */
  filterGraph: string
  /** Files that must sit in the job working directory before ffmpeg runs. */
  extraFiles: ExtraFile[]
}
