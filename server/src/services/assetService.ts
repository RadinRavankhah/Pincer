import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Readable } from 'node:stream'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { type Asset, newId } from '@pincer/shared'
import { ApiError, badRequest, conflict, notFound } from '../errors'
import { assertInside, sanitizeFileName, uniqueFileName } from '../paths'
import { type MediaInfo, MediaProbeError, probeFile } from './ffprobe'
import type { MediaJobEvent, MediaJobKind, MediaJobSnapshot, MediaQueue } from './mediaQueue'
import type { ProjectStore } from './projectStore'
import { buildProxyFile } from './proxy'
import { buildSpriteFile, SPRITE_COLS, SPRITE_ROWS } from './sprite'
import { buildWaveformFile } from './waveform'

export interface ImportAssetInput {
  projectId: string
  fileName: string
  stream: Readable
  /** Set by the multipart route when the upload hit the size limit and was truncated. */
  isTruncated?: () => boolean
}

export interface AssetServiceDeps {
  store: ProjectStore
  queue: MediaQueue
}

export type JobLookup = 'ready' | 'building' | 'unavailable'

export interface AssetService {
  importAsset(input: ImportAssetInput): Promise<{ asset: Asset; rev: number }>
  deleteAsset(projectId: string, assetId: string): Promise<{ rev: number }>
  /** Resolves whether the cached artifact exists; lazily enqueues the job when it doesn't. */
  ensureJob(projectId: string, assetId: string, kind: MediaJobKind): Promise<JobLookup>
  originalFilePath(projectId: string, assetId: string): Promise<string>
  cacheFilePath(projectId: string, assetId: string, kind: MediaJobKind): Promise<string>
  handleJobEvent(snapshot: MediaJobSnapshot, event: MediaJobEvent): Promise<void>
}

/** Project-relative cache paths that get stored on the asset record. */
export function cacheRelPath(kind: MediaJobKind, assetId: string): string {
  if (kind === 'proxy') return `.cache/proxies/${assetId}.mp4`
  if (kind === 'sprite') return `.cache/sprites/${assetId}.jpg`
  return `.cache/waveforms/${assetId}.json`
}

export function assetFromProbe(input: {
  id: string
  name: string
  file: string
  sizeBytes: number
  info: MediaInfo
}): Asset {
  const { info } = input
  const base = {
    id: input.id,
    kind: info.kind,
    name: input.name,
    file: input.file,
    sizeBytes: input.sizeBytes,
    duration: info.duration,
    width: info.width,
    height: info.height,
    fps: info.fps,
    hasAudio: info.hasAudio,
  }
  if (info.kind === 'video') {
    return {
      ...base,
      proxy: { state: 'pending' },
      sprite: { state: 'pending', cols: SPRITE_COLS, rows: SPRITE_ROWS },
      waveform: info.hasAudio ? { state: 'pending' } : { state: 'none' },
    }
  }
  if (info.kind === 'audio') {
    return {
      ...base,
      proxy: { state: 'none' },
      sprite: { state: 'none', cols: 0, rows: 0 },
      waveform: { state: 'pending' },
    }
  }
  return {
    ...base,
    proxy: { state: 'none' },
    sprite: { state: 'none', cols: 0, rows: 0 },
    waveform: { state: 'none' },
  }
}

async function writeStreamToFile(stream: Readable, filePath: string): Promise<number> {
  let bytes = 0
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length
      callback(null, chunk)
    },
  })
  await pipeline(stream, counter, createWriteStream(filePath))
  return bytes
}

export function createAssetService(deps: AssetServiceDeps): AssetService {
  const { store, queue } = deps

  function enqueueJob(
    projectId: string,
    assetId: string,
    file: string,
    duration: number,
    kind: MediaJobKind,
    projectDir: string,
  ): void {
    const inputPath = join(projectDir, file)
    const outputPath = join(projectDir, cacheRelPath(kind, assetId))
    queue.enqueue({
      projectId,
      assetId,
      kind,
      run: async ({ signal }) => {
        if (kind === 'proxy') {
          await buildProxyFile(inputPath, outputPath, { signal })
        } else if (kind === 'sprite') {
          await buildSpriteFile(inputPath, outputPath, { duration, signal })
        } else {
          await buildWaveformFile(inputPath, outputPath, { signal })
        }
      },
    })
  }

  function enqueueAssetJobs(projectId: string, asset: Asset, projectDir: string): void {
    const kinds: MediaJobKind[] =
      asset.kind === 'video'
        ? asset.hasAudio
          ? ['proxy', 'sprite', 'waveform']
          : ['proxy', 'sprite']
        : asset.kind === 'audio'
          ? ['waveform']
          : []
    for (const kind of kinds) {
      enqueueJob(projectId, asset.id, asset.file, asset.duration, kind, projectDir)
    }
  }

  async function importAsset(input: ImportAssetInput): Promise<{ asset: Asset; rev: number }> {
    const paths = await store.paths(input.projectId)
    await mkdir(paths.mediaDir, { recursive: true })
    const safeName = sanitizeFileName(input.fileName)
    const tempPath = join(paths.mediaDir, `.upload-${newId('u')}.part`)

    let sizeBytes = 0
    try {
      sizeBytes = await writeStreamToFile(input.stream, tempPath)
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      throw error
    }
    if (input.isTruncated?.()) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      throw new ApiError(413, 'file_too_large', 'That file is larger than the upload limit.')
    }
    if (sizeBytes === 0) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      throw badRequest('empty_file', 'That file is empty.')
    }

    let info: MediaInfo
    try {
      info = await probeFile(tempPath)
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      if (error instanceof MediaProbeError) {
        throw badRequest(
          'unreadable_media',
          'That file could not be read as a video, audio clip or image.',
        )
      }
      throw error
    }

    const names = new Set(await readdir(paths.mediaDir).catch(() => [] as string[]))
    names.delete(basename(tempPath))
    const finalName = uniqueFileName(safeName, (candidate) => names.has(candidate))
    const finalPath = join(paths.mediaDir, finalName)
    await rename(tempPath, finalPath)

    const asset = assetFromProbe({
      id: newId('a'),
      name: finalName,
      file: `media/${finalName}`,
      sizeBytes,
      info,
    })
    const saved = await store.mutate(input.projectId, (project) => {
      project.assets.push(asset)
    })
    enqueueAssetJobs(input.projectId, asset, paths.dir)
    return { asset, rev: saved.rev }
  }

  async function deleteAsset(projectId: string, assetId: string): Promise<{ rev: number }> {
    const project = await store.get(projectId)
    const asset = project.assets.find((candidate) => candidate.id === assetId)
    if (!asset) throw notFound('asset_not_found', 'That clip is no longer in this project.')
    const inUse =
      project.shots.some((shot) => shot.assetId === assetId) ||
      project.audioClips.some((clip) => clip.assetId === assetId)
    if (inUse) {
      throw conflict('asset_in_use', 'This clip is still used in the edit. Remove its clips first.')
    }
    const paths = await store.paths(projectId)
    await queue.cancelAsset(projectId, assetId)
    const saved = await store.mutate(projectId, (draft) => {
      draft.assets = draft.assets.filter((candidate) => candidate.id !== assetId)
    })
    try {
      const originalAbs = assertInside(paths.dir, asset.file, 'asset file')
      await rm(originalAbs, { force: true })
    } catch {
      // Ignore a tampered or already-missing stored path; never delete outside the folder.
    }
    for (const kind of ['proxy', 'sprite', 'waveform'] as const) {
      await rm(join(paths.dir, cacheRelPath(kind, assetId)), { force: true }).catch(() => undefined)
    }
    return { rev: saved.rev }
  }

  async function ensureJob(
    projectId: string,
    assetId: string,
    kind: MediaJobKind,
  ): Promise<JobLookup> {
    const project = await store.get(projectId)
    const asset = project.assets.find((candidate) => candidate.id === assetId)
    if (!asset) throw notFound('asset_not_found', 'That clip is no longer in this project.')
    const state =
      kind === 'proxy'
        ? asset.proxy.state
        : kind === 'sprite'
          ? asset.sprite.state
          : asset.waveform.state
    if (state === 'none') return 'unavailable'
    const paths = await store.paths(projectId)
    const abs = join(paths.dir, cacheRelPath(kind, assetId))
    if (state === 'ready' && existsSync(abs)) return 'ready'
    if (queue.has(projectId, assetId, kind)) return 'building'
    enqueueJob(projectId, asset.id, asset.file, asset.duration, kind, paths.dir)
    return 'building'
  }

  async function originalFilePath(projectId: string, assetId: string): Promise<string> {
    const project = await store.get(projectId)
    const asset = project.assets.find((candidate) => candidate.id === assetId)
    if (!asset) throw notFound('asset_not_found', 'That clip is no longer in this project.')
    const paths = await store.paths(projectId)
    return assertInside(paths.dir, asset.file, 'asset file')
  }

  async function cacheFilePath(
    projectId: string,
    assetId: string,
    kind: MediaJobKind,
  ): Promise<string> {
    const paths = await store.paths(projectId)
    return join(paths.dir, cacheRelPath(kind, assetId))
  }

  async function handleJobEvent(snapshot: MediaJobSnapshot, event: MediaJobEvent): Promise<void> {
    try {
      await store.mutate(snapshot.projectId, (project) => {
        const asset = project.assets.find((candidate) => candidate.id === snapshot.assetId)
        if (!asset) return false
        type JobTarget = { state: Asset['proxy']['state']; file?: string }
        const apply = (target: JobTarget) => {
          if (event === 'start') {
            target.state = 'building'
          } else if (event === 'done') {
            target.state = 'ready'
            target.file = cacheRelPath(snapshot.kind, asset.id)
          } else if (event === 'failed') {
            target.state = 'failed'
            target.file = undefined
          } else {
            target.state = 'pending'
          }
        }
        if (snapshot.kind === 'proxy') {
          apply(asset.proxy)
        } else if (snapshot.kind === 'waveform') {
          apply(asset.waveform)
        } else {
          apply(asset.sprite)
          if (event === 'done') {
            if (asset.sprite.cols === 0) asset.sprite.cols = SPRITE_COLS
            if (asset.sprite.rows === 0) asset.sprite.rows = SPRITE_ROWS
          }
        }
        return undefined
      })
    } catch (error) {
      // A project/asset deleted mid-job is expected; anything else must not vanish silently.
      if (!(error instanceof ApiError && error.statusCode === 404)) {
        console.error('[pincer] media job update failed:', error)
      }
    }
  }

  return {
    importAsset,
    deleteAsset,
    ensureJob,
    originalFilePath,
    cacheFilePath,
    handleJobEvent,
  }
}
