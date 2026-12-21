import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { partFilePath } from '../paths'
import { type RunBinaryOptions, runFfmpeg } from './ffmpeg'

/** Preview proxy: fits inside a 1280×1280 box, H.264/AAC, faststart, CRF 24 veryfast. */
export function proxyArgs(inputPath: string, outputPath: string): string[] {
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    inputPath,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    'scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '24',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    outputPath,
  ]
}

/**
 * Builds the proxy next to `outputPath` using a `.part` temp file, so a crash or cancel
 * never leaves a half-written MP4 that looks ready.
 */
export async function buildProxyFile(
  inputPath: string,
  outputPath: string,
  options: Pick<RunBinaryOptions, 'signal'> = {},
): Promise<void> {
  const temp = partFilePath(outputPath)
  await mkdir(dirname(outputPath), { recursive: true })
  try {
    await runFfmpeg(proxyArgs(inputPath, temp), {
      ...(options.signal ? { signal: options.signal } : {}),
    })
    await rename(temp, outputPath)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}
