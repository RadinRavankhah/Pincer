import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AbortedError,
  FfmpegError,
  ffmpegBinary,
  ffprobeBinary,
  runBinary,
  runFfmpeg,
} from '../src/services/ffmpeg'
import { generateVideo } from './helpers/media'

let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe('binary resolution', () => {
  it('uses env overrides then bare names', () => {
    const before = { ffmpeg: process.env.FFMPEG_PATH, ffprobe: process.env.FFPROBE_PATH }
    delete process.env.FFMPEG_PATH
    delete process.env.FFPROBE_PATH
    expect(ffmpegBinary()).toBe('ffmpeg')
    expect(ffprobeBinary()).toBe('ffprobe')
    process.env.FFMPEG_PATH = ' /custom/ffmpeg '
    process.env.FFPROBE_PATH = '/custom/ffprobe'
    expect(ffmpegBinary()).toBe('/custom/ffmpeg')
    expect(ffprobeBinary()).toBe('/custom/ffprobe')
    if (before.ffmpeg === undefined) delete process.env.FFMPEG_PATH
    else process.env.FFMPEG_PATH = before.ffmpeg
    if (before.ffprobe === undefined) delete process.env.FFPROBE_PATH
    else process.env.FFPROBE_PATH = before.ffprobe
  })
})

describe('runBinary', () => {
  it('collects stdout lines and stderr tail of a failing process', async () => {
    const lines: string[] = []
    const result = await runBinary(
      process.execPath,
      ['-e', "console.log('out1'); console.log('out2'); console.error('warn a'); process.exit(0)"],
      { onStdoutLine: (line) => lines.push(line) },
    )
    expect(result.stdout).toContain('out1')
    expect(lines).toEqual(['out1', 'out2'])

    let caught: unknown
    try {
      await runBinary(process.execPath, [
        '-e',
        'for (let i = 0; i < 60; i += 1) console.error(`err-${i}`); process.exit(3)',
      ])
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(FfmpegError)
    const failure = caught as FfmpegError
    expect(failure.code).toBe(3)
    expect(failure.stderrTail).toContain('err-59')
    expect(failure.stderrTail.split('\n').length).toBeLessThanOrEqual(50)
  })

  it('reports a missing binary without throwing synchronously', async () => {
    let caught: unknown
    try {
      await runBinary('roughcut-definitely-missing-binary', ['-version'])
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(FfmpegError)
    expect((caught as FfmpegError).code).toBeNull()
    expect((caught as Error).message).toMatch(/could not start/i)
  })
})

describe('runFfmpeg', () => {
  it('runs ffmpeg -version and streams stdout lines', async () => {
    const lines: string[] = []
    await runFfmpeg(['-version'], { onStdoutLine: (line) => lines.push(line) })
    expect(lines[0]).toMatch(/^ffmpeg version /)
  })

  it('rejects with stderr tail on a bad flag', async () => {
    let caught: unknown
    try {
      await runFfmpeg(['-hide_banner', '-definitely-not-a-flag'])
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(FfmpegError)
    expect((caught as FfmpegError).stderrTail.length).toBeGreaterThan(0)
  })

  it('aborts a running encode via AbortSignal', async () => {
    dir = mkdtempSync(join(tmpdir(), 'roughcut-ffmpeg-'))
    generateVideo(dir, { duration: 1, name: 'short.mp4' })
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 120)
    const started = Date.now()
    let caught: unknown
    try {
      await runFfmpeg(
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-stream_loop',
          '-1',
          '-i',
          join(dir, 'short.mp4'),
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-f',
          'null',
          '-',
        ],
        { signal: controller.signal },
      )
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(AbortedError)
    expect(Date.now() - started).toBeLessThan(9000)
  })

  it('rejects immediately when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(runFfmpeg(['-version'], { signal: controller.signal })).rejects.toBeInstanceOf(
      AbortedError,
    )
  })
})
