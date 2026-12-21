import { AbortedError, ffprobeBinary, runBinary } from './ffmpeg'

export class MediaProbeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MediaProbeError'
  }
}

export interface ProbeStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  duration?: string
  channels?: number
}

export interface ProbeJson {
  format?: { duration?: string; format_name?: string }
  streams?: ProbeStream[]
}

export interface MediaInfo {
  kind: 'video' | 'audio' | 'image'
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
}

/** "30000/1001" → 29.97. Anything unparseable is 0, never NaN. */
export function parseFrameRate(value: string | undefined): number {
  if (!value) return 0
  const parts = value.split('/')
  if (parts.length !== 2) return 0
  const numerator = Number(parts[0])
  const denominator = Number(parts[1])
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 0
  const rate = numerator / denominator
  return Number.isFinite(rate) && rate > 0 ? Math.round(rate * 1000) / 1000 : 0
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000
const IMAGE_CODECS = new Set(['png', 'mjpeg', 'webp', 'bmp', 'tiff', 'jpeg2000', 'jpx', 'apng'])

export function parseMediaInfo(data: ProbeJson): MediaInfo {
  const streams = Array.isArray(data.streams) ? data.streams : []
  const video = streams.find((stream) => stream.codec_type === 'video')
  const hasAudioStream = streams.some((stream) => stream.codec_type === 'audio')
  if (!video && !hasAudioStream) {
    throw new MediaProbeError('No audio or video streams were found in this file.')
  }
  const formatName = data.format?.format_name ?? ''
  const rawFormatDuration = Number(data.format?.duration ?? Number.NaN)
  const formatDuration = Number.isFinite(rawFormatDuration) ? rawFormatDuration : null

  if (video) {
    const codec = video.codec_name ?? ''
    const looksLikeImage =
      IMAGE_CODECS.has(codec) &&
      (formatName.includes('image') || formatName.includes('_pipe') || formatDuration === null)
    if (looksLikeImage) {
      return {
        kind: 'image',
        duration: 0,
        width: Math.max(0, Math.round(video.width ?? 0)),
        height: Math.max(0, Math.round(video.height ?? 0)),
        fps: 0,
        hasAudio: false,
      }
    }
    const videoDuration = Number(video.duration ?? Number.NaN)
    const duration =
      formatDuration ?? (Number.isFinite(videoDuration) ? Math.max(0, videoDuration) : 0)
    const fps = parseFrameRate(video.avg_frame_rate) || parseFrameRate(video.r_frame_rate)
    return {
      kind: 'video',
      duration: round3(Math.max(0, duration)),
      width: Math.max(0, Math.round(video.width ?? 0)),
      height: Math.max(0, Math.round(video.height ?? 0)),
      fps,
      hasAudio: hasAudioStream,
    }
  }

  return {
    kind: 'audio',
    duration: round3(Math.max(0, formatDuration ?? 0)),
    width: 0,
    height: 0,
    fps: 0,
    hasAudio: true,
  }
}

export interface ProbeFileOptions {
  signal?: AbortSignal
}

/** Runs ffprobe and returns the media facts the asset record needs. */
export async function probeFile(
  filePath: string,
  options: ProbeFileOptions = {},
): Promise<MediaInfo> {
  let stdout = ''
  try {
    const result = await runBinary(
      ffprobeBinary(),
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      {
        label: 'ffprobe',
        ...(options.signal ? { signal: options.signal } : {}),
      },
    )
    stdout = result.stdout
  } catch (error) {
    if (error instanceof AbortedError) throw error
    throw new MediaProbeError(
      error instanceof Error ? error.message : 'ffprobe could not read this file.',
    )
  }
  let parsed: ProbeJson
  try {
    parsed = JSON.parse(stdout) as ProbeJson
  } catch {
    throw new MediaProbeError('ffprobe returned unreadable output.')
  }
  return parseMediaInfo(parsed)
}
