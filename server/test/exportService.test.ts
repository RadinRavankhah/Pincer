import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Asset, type ExportPresetId, makeLook, type Project } from '@pincer/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createExportService,
  type ExportEvent,
  type ExportMeasurement,
  type ExportService,
} from '../src/services/exportService'
import { probeFile } from '../src/services/ffprobe'
import { createProjectStore, type ProjectStore } from '../src/services/projectStore'
import { FFPROBE, generateAudio, generateVideo } from './helpers/media'

let root: string
let store: ProjectStore
let service: ExportService
let project: Project
let projectDir: string
let measurements: ExportMeasurement[] = []

function makeAsset(id: string, name: string, kind: 'video' | 'audio'): Asset {
  return {
    id,
    kind,
    name,
    file: `media/${name}`,
    sizeBytes: 1000,
    duration: kind === 'video' ? 1.2 : 1.5,
    width: kind === 'video' ? 320 : 0,
    height: kind === 'video' ? 180 : 0,
    fps: kind === 'video' ? 30 : 0,
    hasAudio: true,
    proxy: { state: 'none' },
    sprite: { state: 'none', cols: 0, rows: 0 },
    waveform: { state: 'none' },
  }
}

async function waitFor(
  jobId: string,
  predicate: (job: ReturnType<ExportService['getStatus']>) => boolean,
  timeoutMs = 30_000,
  projectId = project.id,
): Promise<ReturnType<ExportService['getStatus']>> {
  const started = Date.now()
  for (;;) {
    const job = service.getStatus(projectId, jobId)
    if (predicate(job)) return job
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out waiting for export job (${job.state})`)
    }
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'pincer-export-'))
  const projectsDir = join(root, 'projects')
  store = createProjectStore({ projectsDir })
  measurements = []
  service = createExportService(store, {
    onExportDone: (measurement) => {
      measurements.push(measurement)
    },
  })
  project = await store.create({ name: 'Export test' })
  const paths = await store.paths(project.id)
  projectDir = paths.dir
  await mkdir(paths.mediaDir, { recursive: true })
  generateVideo(paths.mediaDir, { duration: 1.2, width: 320, height: 180, name: 'one.mp4' })
  generateVideo(paths.mediaDir, {
    duration: 1.2,
    width: 320,
    height: 180,
    name: 'two.mp4',
    pattern: 'testsrc',
  })
  generateVideo(paths.mediaDir, { duration: 1.2, width: 320, height: 180, name: 'three.mp4' })
  generateAudio(paths.mediaDir, { duration: 1.5, name: 'music.m4a' })
  const saved = await store.mutate(project.id, (draft) => {
    draft.assets = [
      makeAsset('a_one', 'one.mp4', 'video'),
      makeAsset('a_two', 'two.mp4', 'video'),
      makeAsset('a_three', 'three.mp4', 'video'),
      makeAsset('a_music', 'music.m4a', 'audio'),
    ]
    draft.shots = [
      {
        id: 's_one',
        assetId: 'a_one',
        start: 0,
        srcIn: 0,
        srcOut: 0.9,
        speed: 1,
        pitch: true,
        look: { preset: 'Original', ...makeLook('Original') },
        transition: null,
      },
      {
        id: 's_two',
        assetId: 'a_two',
        start: 0.9,
        srcIn: 0.1,
        srcOut: 0.9,
        speed: 1,
        pitch: true,
        look: { preset: 'Golden hour', ...makeLook('Golden hour') },
        transition: null,
      },
      {
        id: 's_three',
        assetId: 'a_three',
        start: 1.7,
        srcIn: 0,
        srcOut: 0.7,
        speed: 1,
        pitch: true,
        look: { preset: 'Original', ...makeLook('Original') },
        transition: null,
      },
    ]
    draft.audioClips = [
      {
        id: 'ac_s1',
        assetId: 'a_one',
        role: 'source',
        start: 0,
        srcIn: 0,
        srcOut: 0.9,
        speed: 1,
        pitch: true,
        volume: 1,
        muted: false,
        linkedShotId: 's_one',
      },
      {
        id: 'ac_s2',
        assetId: 'a_two',
        role: 'source',
        start: 0.9,
        srcIn: 0.1,
        srcOut: 0.9,
        speed: 1,
        pitch: true,
        volume: 1,
        muted: false,
        linkedShotId: 's_two',
      },
      {
        id: 'ac_s3',
        assetId: 'a_three',
        role: 'source',
        start: 1.7,
        srcIn: 0,
        srcOut: 0.7,
        speed: 1,
        pitch: true,
        volume: 1,
        muted: false,
        linkedShotId: 's_three',
      },
      {
        id: 'ac_music',
        assetId: 'a_music',
        role: 'music',
        start: 0,
        srcIn: 0,
        srcOut: 1.5,
        speed: 1,
        pitch: true,
        volume: 0.4,
        muted: false,
        linkedShotId: null,
      },
    ]
    draft.text = {
      text: 'Export title',
      style: 'Tape',
      size: 40,
      color: '#F2ECDF',
      x: 0.5,
      y: 0.2,
      start: 0.1,
      end: 0.8,
    }
    draft.captions = {
      style: 'Box',
      cues: [{ start: 0.2, end: 1.0, text: 'A caption line' }],
    }
  })
  project = saved.project
})

afterEach(async () => {
  await service.shutdown()
  rmSync(root, { recursive: true, force: true })
})

describe('exportService — real ffmpeg', () => {
  it('reports a calibration measurement after a successful export', async () => {
    const { jobId } = await service.start({ projectId: project.id, presetId: 'mp4-720' })
    const done = await waitFor(jobId, (job) => job.state !== 'running')
    expect(done.state).toBe('done')
    expect(measurements).toHaveLength(1)
    expect(measurements[0]).toMatchObject({
      presetId: 'mp4-720',
      fast: false,
      effort: 1.27,
      sizeBytes: done.sizeBytes,
      durationSec: 2.4,
    })
    expect(measurements[0]?.elapsedSeconds).toBeGreaterThan(0)
    expect(measurements[0]?.finishedAt).toBe(done.finishedAt)
  })

  it('exports a 3-shot project to a playable MP4, emits progress and reports the file', async () => {
    const { jobId } = await service.start({ projectId: project.id, presetId: 'mp4-720' })
    const events: ExportEvent[] = []
    const unsubscribe = service.subscribe(project.id, jobId, (event) => events.push(event))
    const done = await waitFor(jobId, (job) => job.state !== 'running')
    unsubscribe()

    expect(done.state).toBe('done')
    expect(done.file).toMatch(/^exports\/export-test.*\.mp4$/)
    expect(done.duration).toBeCloseTo(2.4, 2)
    expect(done.sizeBytes).toBeGreaterThan(10_000)
    expect(events.some((event) => event.type === 'progress')).toBe(true)
    expect(events.at(-1)?.type).toBe('done')

    const filePath = join(projectDir, done.file ?? '')
    expect(existsSync(filePath)).toBe(true)
    const info = await probeFile(filePath)
    expect(info).toMatchObject({ kind: 'video', width: 1280, height: 720 })
    expect(info.duration).toBeGreaterThan(2.2)
    expect(info.duration).toBeLessThan(2.8)
    expect(readdirSync(join(projectDir, '.cache', 'exports'))).toEqual([])
  })

  it('never overwrites an existing export — uses -2, then -3', async () => {
    for (const expected of ['export-test.mp4', 'export-test-2.mp4', 'export-test-3.mp4']) {
      const { jobId } = await service.start({ projectId: project.id, presetId: 'mp4-720' })
      const done = await waitFor(jobId, (job) => job.state !== 'running')
      expect(done.state).toBe('done')
      expect(done.file).toBe(`exports/${expected}`)
      expect(existsSync(join(projectDir, 'exports', expected))).toBe(true)
    }
    expect(readdirSync(join(projectDir, 'exports')).sort()).toEqual([
      'export-test-2.mp4',
      'export-test-3.mp4',
      'export-test.mp4',
    ])
  }, 60_000)

  it('allows one export at a time, cancels cleanly and removes the partial file', async () => {
    const { jobId } = await service.start({ projectId: project.id, presetId: 'mp4-1080' })
    await expect(
      service.start({ projectId: project.id, presetId: 'mp4-1080' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'export_running' })

    const cancelled = await service.cancel(project.id, jobId)
    expect(cancelled.state).toBe('cancelled')
    const status = await waitFor(jobId, (job) => job.state !== 'running')
    expect(status.state).toBe('cancelled')
    expect(readdirSync(join(projectDir, 'exports'))).toEqual([])
    expect(readdirSync(join(projectDir, '.cache', 'exports'))).toEqual([])
  })

  it('rejects an empty project and unknown jobs with clear errors', async () => {
    const empty = await store.create({ name: 'Empty' })
    await expect(
      service.start({ projectId: empty.id, presetId: 'mp4-1080' }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'empty_project' })
    expect(() => service.getStatus(project.id, 'e_missing')).toThrowError(/not found/i)
    await expect(service.cancel(project.id, 'e_missing')).rejects.toMatchObject({
      statusCode: 404,
      code: 'export_not_found',
    })
  })

  it('exports trim-only projects through the fast stream-copy path at source resolution', async () => {
    const fast = await store.create({ name: 'Fast copy' })
    const fastPaths = await store.paths(fast.id)
    await mkdir(fastPaths.mediaDir, { recursive: true })
    for (const name of ['one.mp4']) {
      const from = join(projectDir, 'media', name)
      const to = join(fastPaths.mediaDir, name)
      const { copyFile } = await import('node:fs/promises')
      await copyFile(from, to)
    }
    const saved = await store.mutate(fast.id, (draft) => {
      draft.assets = [makeAsset('a_one', 'one.mp4', 'video')]
      draft.shots = [
        {
          id: 's_one',
          assetId: 'a_one',
          start: 0,
          srcIn: 0,
          srcOut: 0.8,
          speed: 1,
          pitch: true,
          look: { preset: 'Original', ...makeLook('Original') },
          transition: null,
        },
      ]
      draft.canvas = { ratio: '16:9', fps: 30, ratioChanged: false }
      draft.export = { presetId: 'mp4-1080' }
      draft.sound = { originalVolume: 1, ducking: false, normalize: false }
      draft.audioClips = [
        {
          id: 'ac_fast',
          assetId: 'a_one',
          role: 'source',
          start: 0,
          srcIn: 0,
          srcOut: 0.8,
          speed: 1,
          pitch: true,
          volume: 1,
          muted: false,
          linkedShotId: 's_one',
        },
      ]
      draft.text = null
      draft.captions = null
    })
    const { jobId } = await service.start({ projectId: saved.project.id, presetId: 'mp4-1080' })
    const done = await waitFor(jobId, (job) => job.state !== 'running', 30_000, fast.id)
    expect(done.state).toBe('done')
    const info = await probeFile(join(fastPaths.dir, done.file ?? ''))
    // A full re-encode would upscale to 1920×1080; stream copy keeps the 320×180 source.
    expect(info).toMatchObject({ kind: 'video', width: 320, height: 180 })
    expect(info.duration).toBeGreaterThan(0.6)
    expect(measurements[0]).toMatchObject({ presetId: 'mp4-1080', fast: true, effort: 1 })
  })

  it('produces an audio-only MP3 and a GIF when asked', async () => {
    for (const presetId of ['mp3', 'gif'] as ExportPresetId[]) {
      const { jobId } = await service.start({ projectId: project.id, presetId })
      const done = await waitFor(jobId, (job) => job.state !== 'running')
      expect(done.state).toBe('done')
      const filePath = join(projectDir, done.file ?? '')
      const info = await probeFile(filePath)
      if (presetId === 'mp3') {
        expect(info.kind).toBe('audio')
      } else {
        expect(info).toMatchObject({ kind: 'video', width: 854, height: 480 })
      }
    }
  }, 60_000)
})

/** Probe output cross-check independent of the service's own ffprobe wrapper. */
describe('exported file probe', () => {
  it('ffprobe reads the produced file when requested', async () => {
    const { jobId } = await service.start({ projectId: project.id, presetId: 'mp4-720' })
    const done = await waitFor(jobId, (job) => job.state !== 'running')
    const result = spawnSync(
      FFPROBE,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=nw=1:nk=1',
        join(projectDir, done.file ?? ''),
      ],
      { encoding: 'utf8' },
    )
    expect(result.status).toBe(0)
    expect(Number(result.stdout.trim())).toBeGreaterThan(2)
  })
})
