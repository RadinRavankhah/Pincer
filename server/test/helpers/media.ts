import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export const FFMPEG = process.env.FFMPEG_PATH?.trim() || 'ffmpeg'
export const FFPROBE = process.env.FFPROBE_PATH?.trim() || 'ffprobe'

/** Runs ffmpeg synchronously to build test fixtures; throws with stderr on failure. */
export function runFfmpegSync(args: string[], cwd?: string): void {
  const result = spawnSync(FFMPEG, args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(
      `fixture ffmpeg failed (${result.status}): ${(result.stderr ?? '').slice(-900)}`,
    )
  }
}

export interface GeneratedVideoOptions {
  width?: number
  height?: number
  duration?: number
  fps?: number
  withAudio?: boolean
  pattern?: string
  name?: string
  /** Extra ffmpeg output args placed before the file name (e.g. -c:v, copy). */
  extra?: string[]
}

export function generateVideo(dir: string, options: GeneratedVideoOptions = {}): string {
  const {
    width = 320,
    height = 180,
    duration = 1,
    fps = 30,
    withAudio = true,
    pattern = 'testsrc2',
    name = 'clip.mp4',
    extra = [],
  } = options
  const out = join(dir, name)
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `${pattern}=size=${width}x${height}:rate=${fps}:duration=${duration}`,
  ]
  if (withAudio) {
    args.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${duration}`)
  }
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-g',
    String(Math.max(1, Math.round(fps))),
    '-pix_fmt',
    'yuv420p',
  )
  if (withAudio) args.push('-c:a', 'aac', '-b:a', '96k', '-shortest')
  args.push(...extra, out)
  runFfmpegSync(args)
  return out
}

export function generateAudio(
  dir: string,
  options: { duration?: number; name?: string; frequency?: number } = {},
): string {
  const { duration = 1.5, name = 'music.m4a', frequency = 330 } = options
  const out = join(dir, name)
  const codec = name.endsWith('.mp3')
    ? ['-c:a', 'libmp3lame', '-b:a', '128k']
    : name.endsWith('.wav')
      ? ['-c:a', 'pcm_s16le']
      : ['-c:a', 'aac', '-b:a', '128k']
  runFfmpegSync([
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${frequency}:sample_rate=48000:duration=${duration}`,
    ...codec,
    out,
  ])
  return out
}

export function generateImage(dir: string, name = 'still.png'): string {
  const out = join(dir, name)
  runFfmpegSync([
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x2B4BDB:size=160x90:duration=0.1',
    '-frames:v',
    '1',
    out,
  ])
  return out
}

/** Builds a single-file multipart/form-data body for Fastify's inject(). */
export function multipartFile(
  filePath: string,
  options: { fieldName?: string; fileName?: string } = {},
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----roughcutTest${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  const name = options.fileName ?? basename(filePath)
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${options.fieldName ?? 'file'}"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    'utf8',
  )
  const body = readFileSync(filePath)
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  return {
    payload: Buffer.concat([head, body, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}
