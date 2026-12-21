import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { partFilePath } from '../paths'
import { type RunBinaryOptions, runFfmpeg } from './ffmpeg'

export const SPRITE_COLS = 10
export const SPRITE_ROWS = 1
export const SPRITE_FRAME_WIDTH = 160

export interface SpriteInfo {
  cols: number
  rows: number
  frameWidth: number
}

/**
 * Frames are sampled across the whole clip: (cols + 0.5) / duration guarantees at least
 * `cols` frames for the tile, even after rounding.
 */
export function spriteFrameRate(duration: number, cols = SPRITE_COLS): number {
  if (!(duration > 0)) return 1
  return Math.min(120, (cols + 0.5) / duration)
}

export function spriteArgs(
  inputPath: string,
  outputPath: string,
  duration: number,
  info: SpriteInfo = { cols: SPRITE_COLS, rows: SPRITE_ROWS, frameWidth: SPRITE_FRAME_WIDTH },
): string[] {
  const fps = spriteFrameRate(duration, info.cols).toFixed(6)
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    inputPath,
    '-vf',
    `fps=${fps},scale=${info.frameWidth}:-2,tile=${info.cols}x${info.rows}`,
    '-frames:v',
    '1',
    '-update',
    '1',
    '-q:v',
    '4',
    outputPath,
  ]
}

export interface BuildSpriteOptions extends Pick<RunBinaryOptions, 'signal'> {
  duration: number
  cols?: number
  rows?: number
  frameWidth?: number
}

/** Builds the filmstrip sprite (10 frames in one row) via a `.part` temp file. */
export async function buildSpriteFile(
  inputPath: string,
  outputPath: string,
  options: BuildSpriteOptions,
): Promise<SpriteInfo> {
  const info: SpriteInfo = {
    cols: options.cols ?? SPRITE_COLS,
    rows: options.rows ?? SPRITE_ROWS,
    frameWidth: options.frameWidth ?? SPRITE_FRAME_WIDTH,
  }
  const temp = partFilePath(outputPath)
  await mkdir(dirname(outputPath), { recursive: true })
  try {
    await runFfmpeg(spriteArgs(inputPath, temp, options.duration, info), {
      ...(options.signal ? { signal: options.signal } : {}),
    })
    await rename(temp, outputPath)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
  return info
}
