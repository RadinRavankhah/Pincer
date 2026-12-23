import { type ChildProcess, spawn } from 'node:child_process'

export class FfmpegError extends Error {
  readonly code: number | null
  readonly stderrTail: string

  constructor(message: string, code: number | null, stderrTail: string) {
    super(message)
    this.name = 'FfmpegError'
    this.code = code
    this.stderrTail = stderrTail
  }
}

export class AbortedError extends Error {
  constructor() {
    super('The job was cancelled.')
    this.name = 'AbortedError'
  }
}

export function ffmpegBinary(): string {
  return process.env.FFMPEG_PATH?.trim() || 'ffmpeg'
}

export function ffprobeBinary(): string {
  return process.env.FFPROBE_PATH?.trim() || 'ffprobe'
}

const DEFAULT_TAIL_LINES = 50

/** Kills the whole process tree: taskkill on Windows, SIGKILL elsewhere. */
export function killProcessTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.pid === undefined) return
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.on('error', () => {
        try {
          child.kill()
        } catch {
          // already gone
        }
      })
    } catch {
      try {
        child.kill()
      } catch {
        // already gone
      }
    }
  } else {
    try {
      child.kill('SIGKILL')
    } catch {
      // already gone
    }
  }
}

export interface RunBinaryOptions {
  cwd?: string
  signal?: AbortSignal
  onStdoutLine?: (line: string) => void
  onStderrLine?: (line: string) => void
  /** How many stderr lines to keep for the error tail (default 50). */
  tailLines?: number
  /** Name used in error messages; defaults to the binary's base name. */
  label?: string
}

export interface BinaryResult {
  stdout: string
  stderrTail: string
}

/**
 * Spawns a binary with an argument array (never a shell), collects stdout and a rolling
 * stderr tail, streams stdout lines, and supports cancellation through AbortSignal.
 */
export function runBinary(
  binary: string,
  args: readonly string[],
  options: RunBinaryOptions = {},
): Promise<BinaryResult> {
  return new Promise((resolve, reject) => {
    const signal = options.signal
    if (signal?.aborted) {
      reject(new AbortedError())
      return
    }
    const tailLimit = options.tailLines ?? DEFAULT_TAIL_LINES
    const label = options.label ?? binary.split(/[\\/]/).pop() ?? binary

    let child: ChildProcess
    try {
      child = spawn(binary, [...args], {
        cwd: options.cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      reject(
        new FfmpegError(
          `Could not start ${label}: ${error instanceof Error ? error.message : String(error)}`,
          null,
          '',
        ),
      )
      return
    }

    let stdout = ''
    let stdoutPending = ''
    let stderrPending = ''
    const stderrLines: string[] = []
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

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stdout += text
      if (!options.onStdoutLine) return
      stdoutPending += text
      const lines = stdoutPending.split(/\r?\n/)
      stdoutPending = lines.pop() ?? ''
      for (const line of lines) options.onStdoutLine(line)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrPending += chunk.toString('utf8')
      const lines = stderrPending.split(/\r?\n/)
      stderrPending = lines.pop() ?? ''
      for (const line of lines) {
        stderrLines.push(line)
        if (stderrLines.length > tailLimit) stderrLines.shift()
        options.onStderrLine?.(line)
      }
    })
    child.on('error', (error) => {
      finish(() =>
        reject(
          new FfmpegError(
            `Could not start ${label}: ${error.message}`,
            null,
            stderrLines.join('\n'),
          ),
        ),
      )
    })
    child.on('close', (code, closeSignal) => {
      if (stderrPending.trim().length > 0) {
        stderrLines.push(stderrPending.trim())
        if (stderrLines.length > tailLimit) stderrLines.shift()
        options.onStderrLine?.(stderrPending.trim())
      }
      if (stdoutPending.length > 0 && options.onStdoutLine) options.onStdoutLine(stdoutPending)
      const tail = stderrLines.join('\n')
      if (aborted) {
        finish(() => reject(new AbortedError()))
        return
      }
      if (code === 0) {
        finish(() => resolve({ stdout, stderrTail: tail }))
        return
      }
      finish(() =>
        reject(
          new FfmpegError(
            `${label} exited with code ${code ?? closeSignal ?? 'unknown'}`,
            code,
            tail,
          ),
        ),
      )
    })
  })
}

export async function runFfmpeg(
  args: readonly string[],
  options: RunBinaryOptions = {},
): Promise<void> {
  await runBinary(ffmpegBinary(), args, { label: 'ffmpeg', ...options })
}
