import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MediaProbeError,
  type ProbeJson,
  parseFrameRate,
  parseMediaInfo,
  probeFile,
} from '../src/services/ffprobe'
import { generateAudio, generateImage, generateVideo } from './helpers/media'

let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

const VIDEO_JSON: ProbeJson = {
  format: { duration: '3.003000', format_name: 'mov,mp4,m4a,3gp,3g2,mj2' },
  streams: [
    {
      codec_type: 'video',
      codec_name: 'h264',
      width: 1920,
      height: 1080,
      avg_frame_rate: '30000/1001',
      duration: '3.003',
    },
    { codec_type: 'audio', codec_name: 'aac', channels: 2 },
  ],
}

const SILENT_JSON: ProbeJson = {
  format: { duration: '2.500000', format_name: 'mov,mp4' },
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 640, height: 360, avg_frame_rate: '30/1' },
  ],
}

const AUDIO_JSON: ProbeJson = {
  format: { duration: '34.000000', format_name: 'mp3' },
  streams: [{ codec_type: 'audio', codec_name: 'mp3', channels: 2 }],
}

const IMAGE_JSON: ProbeJson = {
  format: { format_name: 'png_pipe' },
  streams: [{ codec_type: 'video', codec_name: 'png', width: 160, height: 90 }],
}

describe('parseFrameRate', () => {
  it('parses rational frame rates', () => {
    expect(parseFrameRate('30000/1001')).toBe(29.97)
    expect(parseFrameRate('30/1')).toBe(30)
    expect(parseFrameRate('24000/1001')).toBe(23.976)
    expect(parseFrameRate('60000/1001')).toBe(59.94)
  })

  it('returns 0 for missing or nonsense values', () => {
    expect(parseFrameRate(undefined)).toBe(0)
    expect(parseFrameRate('0/0')).toBe(0)
    expect(parseFrameRate('garbage')).toBe(0)
    expect(parseFrameRate('30')).toBe(0)
  })
})

describe('parseMediaInfo', () => {
  it('reads video with audio', () => {
    expect(parseMediaInfo(VIDEO_JSON)).toEqual({
      kind: 'video',
      duration: 3.003,
      width: 1920,
      height: 1080,
      fps: 29.97,
      hasAudio: true,
    })
  })

  it('reads silent video', () => {
    expect(parseMediaInfo(SILENT_JSON)).toEqual({
      kind: 'video',
      duration: 2.5,
      width: 640,
      height: 360,
      fps: 30,
      hasAudio: false,
    })
  })

  it('reads audio only', () => {
    expect(parseMediaInfo(AUDIO_JSON)).toEqual({
      kind: 'audio',
      duration: 34,
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
    })
  })

  it('reads still images as kind image with no duration', () => {
    expect(parseMediaInfo(IMAGE_JSON)).toEqual({
      kind: 'image',
      duration: 0,
      width: 160,
      height: 90,
      fps: 0,
      hasAudio: false,
    })
  })

  it('throws MediaProbeError when there are no usable streams', () => {
    expect(() => parseMediaInfo({})).toThrow(MediaProbeError)
    expect(() => parseMediaInfo({ format: {}, streams: [] })).toThrow(MediaProbeError)
  })
})

describe('probeFile (real ffprobe on generated fixtures)', () => {
  it('probes a generated 1080p clip with audio', async () => {
    dir = mkdtempSync(join(tmpdir(), 'roughcut-probe-'))
    const file = generateVideo(dir, {
      width: 1920,
      height: 1080,
      duration: 1,
      fps: 30,
      name: 'full.mp4',
    })
    const info = await probeFile(file)
    expect(info.kind).toBe('video')
    expect(info.width).toBe(1920)
    expect(info.height).toBe(1080)
    expect(info.fps).toBe(30)
    expect(info.hasAudio).toBe(true)
    expect(info.duration).toBeGreaterThan(0.9)
    expect(info.duration).toBeLessThan(1.2)
  })

  it('probes audio and image fixtures', async () => {
    dir = mkdtempSync(join(tmpdir(), 'roughcut-probe-'))
    const audio = await probeFile(generateAudio(dir, { duration: 1.2, name: 'beat.m4a' }))
    expect(audio).toMatchObject({ kind: 'audio', width: 0, height: 0, fps: 0, hasAudio: true })
    expect(audio.duration).toBeGreaterThan(1.0)

    const image = await probeFile(generateImage(dir, 'still.png'))
    expect(image).toMatchObject({ kind: 'image', duration: 0, width: 160, height: 90, fps: 0 })
  })

  it('reports unreadable files as MediaProbeError', async () => {
    dir = mkdtempSync(join(tmpdir(), 'roughcut-probe-'))
    const { writeFileSync } = await import('node:fs')
    const junk = join(dir, 'not-media.mp4')
    writeFileSync(junk, 'this is not a video', 'utf8')
    await expect(probeFile(junk)).rejects.toBeInstanceOf(MediaProbeError)
  })
})
