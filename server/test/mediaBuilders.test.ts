import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { partFilePath } from '../src/paths'
import { AbortedError } from '../src/services/ffmpeg'
import { probeFile } from '../src/services/ffprobe'
import { buildProxyFile, proxyArgs } from '../src/services/proxy'
import { buildSpriteFile, spriteFrameRate } from '../src/services/sprite'
import { buildWaveformFile, computePeaks, WAVEFORM_BINS } from '../src/services/waveform'
import { generateAudio, generateVideo } from './helpers/media'

let dir = ''

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'roughcut-builders-'))
  return dir
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe('partFilePath', () => {
  it('inserts .part before the extension', () => {
    expect(partFilePath('/x/a_1.mp4')).toBe('/x/a_1.part.mp4')
    expect(partFilePath('/x/thumb')).toBe('/x/thumb.part')
    expect(partFilePath('C:/a/b.json')).toBe('C:/a/b.part.json')
  })
})

describe('proxyArgs', () => {
  it('fits into a 1280 box and keeps optional audio', () => {
    const args = proxyArgs('in.mp4', 'out.mp4')
    expect(args).toContain('0:a:0?')
    expect(args).toContain(
      'scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p',
    )
    expect(args).toContain('libx264')
    expect(args).toContain('+faststart')
    expect(args.at(-1)).toBe('out.mp4')
  })
})

describe('buildProxyFile (real ffmpeg)', () => {
  it('builds a 1280×720 proxy with audio from a generated 1080p clip', async () => {
    const d = tempDir()
    const input = generateVideo(d, { width: 1920, height: 1080, duration: 0.8, fps: 30 })
    const out = join(d, '.cache', 'proxies', 'a_1.mp4')
    await buildProxyFile(input, out)
    expect(existsSync(out)).toBe(true)
    const cacheFiles = readdirSync(join(d, '.cache', 'proxies'))
    expect(cacheFiles.filter((name) => name.includes('.part'))).toEqual([])

    const info = await probeFile(out)
    expect(info).toMatchObject({ kind: 'video', width: 1280, height: 720, hasAudio: true })
    expect(info.duration).toBeGreaterThan(0.6)
    expect(info.duration).toBeLessThan(1.2)
  })

  it('fits a vertical source inside the 1280 box and keeps silent clips silent', async () => {
    const d = tempDir()
    const input = generateVideo(d, {
      width: 360,
      height: 640,
      duration: 0.5,
      withAudio: false,
      name: 'vertical.mp4',
    })
    const out = join(d, 'proxy.mp4')
    await buildProxyFile(input, out)
    const info = await probeFile(out)
    expect(info).toMatchObject({ kind: 'video', width: 720, height: 1280, hasAudio: false })
  })

  it('aborts a running build and leaves no output or partial file behind', async () => {
    const d = tempDir()
    const input = generateVideo(d, { width: 1280, height: 720, duration: 6, name: 'long.mp4' })
    const outDir = join(d, '.cache', 'proxies')
    const out = join(outDir, 'a_long.mp4')
    const controller = new AbortController()
    const promise = buildProxyFile(input, out, { signal: controller.signal })
    setTimeout(() => controller.abort(), 60)
    await expect(promise).rejects.toBeInstanceOf(AbortedError)
    expect(existsSync(out)).toBe(false)
    expect(readdirSync(outDir).filter((name) => name.includes('.part'))).toEqual([])
  })
})

describe('spriteFrameRate', () => {
  it('samples just over `cols` frames across the clip and clamps extremes', () => {
    expect(spriteFrameRate(10)).toBeCloseTo(1.05, 5)
    expect(spriteFrameRate(0)).toBe(1)
    expect(spriteFrameRate(0.2)).toBe(52.5)
    expect(spriteFrameRate(0.01)).toBe(120)
  })
})

describe('buildSpriteFile (real ffmpeg)', () => {
  it('builds a 10-frame 160px filmstrip JPEG', async () => {
    const d = tempDir()
    const input = generateVideo(d, {
      width: 320,
      height: 180,
      duration: 1.5,
      name: 'sprite-src.mp4',
    })
    const out = join(d, 'sprite.jpg')
    const info = await buildSpriteFile(input, out, { duration: 1.5 })
    expect(info).toEqual({ cols: 10, rows: 1, frameWidth: 160 })
    expect(existsSync(out)).toBe(true)
    const probed = await probeFile(out)
    expect(probed.kind).toBe('image')
    expect(probed.width).toBe(1600)
    expect(probed.height).toBe(90)
  })
})

describe('computePeaks', () => {
  it('returns zeros when there are no samples', () => {
    const peaks = computePeaks(new Float32Array(0))
    expect(peaks).toHaveLength(WAVEFORM_BINS)
    expect(Math.max(...peaks)).toBe(0)
  })

  it('normalises peaks to 0–1 across 400 bins', () => {
    const samples = new Float32Array(4000)
    for (let i = 0; i < 2000; i += 1) samples[i] = 0.5
    for (let i = 2000; i < 4000; i += 1) samples[i] = -1
    const peaks = computePeaks(samples)
    expect(peaks).toHaveLength(400)
    expect(peaks[0]).toBe(0.5)
    expect(peaks[199]).toBe(0.5)
    expect(peaks[200]).toBe(1)
    expect(peaks[399]).toBe(1)
    expect(peaks.every((value) => value >= 0 && value <= 1)).toBe(true)
  })

  it('copes with sample arrays shorter than the bin count', () => {
    const peaks = computePeaks(new Float32Array([0.5, -1, 0.25]), 400)
    expect(peaks).toHaveLength(400)
    expect(Math.max(...peaks)).toBe(1)
    expect(peaks.every((value) => value >= 0 && value <= 1)).toBe(true)
  })
})

describe('buildWaveformFile (real ffmpeg)', () => {
  it('builds 400 normalised peaks from an audio file and caches them as JSON', async () => {
    const d = tempDir()
    const input = generateAudio(d, { duration: 1.2, name: 'beat.m4a' })
    const out = join(d, 'wave.json')
    const data = await buildWaveformFile(input, out)
    expect(data.peaks).toHaveLength(WAVEFORM_BINS)
    expect(Math.max(...data.peaks)).toBe(1)
    expect(data.peaks.every((value) => value >= 0 && value <= 1)).toBe(true)
    expect(data.peaks.some((value) => value > 0.1)).toBe(true)
    expect(JSON.parse(readFileSync(out, 'utf8')).peaks).toEqual(data.peaks)
  })

  it('reads the audio track out of a video clip too', async () => {
    const d = tempDir()
    const input = generateVideo(d, { duration: 1, name: 'with-audio.mp4' })
    const data = await buildWaveformFile(input, join(d, 'wave.json'))
    expect(data.peaks).toHaveLength(400)
    expect(Math.max(...data.peaks)).toBe(1)
  })
})
