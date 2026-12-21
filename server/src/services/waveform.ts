import { spawn } from 'node:child_process'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { partFilePath } from '../paths'
import { AbortedError, FfmpegError, ffmpegBinary, killProcessTree } from './ffmpeg'

export const WAVEFORM_BINS = 400
const WAVEFORM_SAMPLE_RATE = 8000

export interface WaveformData {
  peaks: number[]
}

/** Peak per bin across the decoded mono samples, normalised to 0–1 (3 decimals). */
export function computePeaks(samples: Float32Array, bins = WAVEFORM_BINS): number[] {
  const peaks: number[] = new Array(bins).fill(0)
  if (samples.length === 0) return peaks
  let max = 0
  for (let bin = 0; bin < bins; bin += 1) {
    const start = Math.floor((bin * samples.length) / bins)
    let end = Math.floor(((bin + 1) * samples.length) / bins)
    if (end <= start) end = start + 1
    let peak = 0
    for (let index = start; index < Math.min(end, samples.length); index += 1) {
      const value = Math.abs(samples[index] ?? 0)
      if (value > peak) peak = value
    }
    peaks[bin] = peak
    if (peak > max) max = peak
  }
  if (max > 0) {
    for (let bin = 0; bin < bins; bin += 1) {
      peaks[bin] = Math.round(((peaks[bin] ?? 0) / max) * 1000) / 1000
    }
  }
  return peaks
}

function decodeToPcm(inputPath: string, signal?: AbortSignal): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortedError())
      return
    }
    const child = spawn(
      ffmpegBinary(),
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(WAVEFORM_SAMPLE_RATE),
        '-f',
        'f32le',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    )
    const chunks: Buffer[] = []
    let stderr = ''
    let aborted = false
    let settled = false

    const finish = (settle: () => void) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      settle()
    }
    const onAbort = () => {
      aborted = true
      killProcessTree(child)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-2000)
    })
    child.on('error', (error) => {
      finish(() => reject(new FfmpegError(`Could not start ffmpeg: ${error.message}`, null, '')))
    })
    child.on('close', (code) => {
      if (aborted) {
        finish(() => reject(new AbortedError()))
        return
      }
      if (code !== 0) {
        finish(() =>
          reject(
            new FfmpegError(`ffmpeg exited with code ${code ?? 'unknown'}`, code, stderr.trim()),
          ),
        )
        return
      }
      const buffer = Buffer.concat(chunks)
      const usable = buffer.length - (buffer.length % 4)
      const floats = new Float32Array(usable / 4)
      for (let index = 0; index < floats.length; index += 1) {
        floats[index] = buffer.readFloatLE(index * 4)
      }
      finish(() => resolve(floats))
    })
  })
}

export interface BuildWaveformOptions {
  signal?: AbortSignal
  bins?: number
}

/** Decodes the audio to mono PCM, computes 400 peaks, writes `{ peaks }` JSON via `.part`. */
export async function buildWaveformFile(
  inputPath: string,
  outputPath: string,
  options: BuildWaveformOptions = {},
): Promise<WaveformData> {
  const temp = partFilePath(outputPath)
  await mkdir(dirname(outputPath), { recursive: true })
  try {
    const samples = await decodeToPcm(inputPath, options.signal)
    const data: WaveformData = { peaks: computePeaks(samples, options.bins ?? WAVEFORM_BINS) }
    await writeFile(temp, `${JSON.stringify(data)}\n`, 'utf8')
    await rename(temp, outputPath)
    return data
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}
