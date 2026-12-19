import { spawn } from 'node:child_process'

export interface BinaryInfo {
  available: boolean
  version: string | null
}

export interface Binaries {
  ffmpeg: BinaryInfo
  ffprobe: BinaryInfo
}

const PROBE_TIMEOUT_MS = 3000

function firstLine(text: string): string | null {
  const line = text.split(/\r?\n/).find((candidate) => candidate.trim().length > 0)
  return line ? line.trim() : null
}

export function parseVersionLine(line: string | null, name: 'ffmpeg' | 'ffprobe'): string | null {
  if (!line) return null
  const match = line.match(new RegExp(`${name} version (\\S+)`))
  return match?.[1] ?? null
}

/** Runs `<binary> -version` and never rejects; missing binaries resolve to available: false. */
export function probeBinary(binary: string, kind: 'ffmpeg' | 'ffprobe'): Promise<BinaryInfo> {
  return new Promise((resolve) => {
    let settled = false
    let output = ''
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (info: BinaryInfo) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(info)
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(binary, ['-version'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch {
      finish({ available: false, version: null })
      return
    }

    timer = setTimeout(() => {
      child.kill()
      finish({ available: false, version: null })
    }, PROBE_TIMEOUT_MS)

    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.on('error', () => finish({ available: false, version: null }))
    child.on('close', (code) => {
      if (code !== 0) {
        finish({ available: false, version: null })
        return
      }
      finish({ available: true, version: parseVersionLine(firstLine(output), kind) })
    })
  })
}

export async function probeBinaries(): Promise<Binaries> {
  const ffmpegPath = process.env.FFMPEG_PATH?.trim() || 'ffmpeg'
  const ffprobePath = process.env.FFPROBE_PATH?.trim() || 'ffprobe'
  const [ffmpeg, ffprobe] = await Promise.all([
    probeBinary(ffmpegPath, 'ffmpeg'),
    probeBinary(ffprobePath, 'ffprobe'),
  ])
  return { ffmpeg, ffprobe }
}
