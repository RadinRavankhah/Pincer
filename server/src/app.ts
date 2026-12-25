import { existsSync } from 'node:fs'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance } from 'fastify'
import { ZodError } from 'zod'
import { defaultSettingsFile, resolveProjectsDir } from './config'
import { ApiError } from './errors'
import { registerAssetRoutes } from './routes/assets'
import { registerExportRoutes } from './routes/exports'
import { registerHealthRoutes } from './routes/health'
import { registerProjectRoutes } from './routes/projects'
import { registerSystemRoutes } from './routes/system'
import { makeAuthHook } from './security'
import { type AssetService, createAssetService } from './services/assetService'
import type { Binaries } from './services/binaries'
import { createExportService, type ExportService } from './services/exportService'
import { createMediaQueue, type MediaQueue } from './services/mediaQueue'
import { createProjectStore, type ProjectStore } from './services/projectStore'
import { platformCanReveal, revealInFileManager } from './services/reveal'
import { openSettingsStore, type SettingsStore } from './services/settingsStore'

export interface CreateAppOptions {
  token: string
  port: number
  /** In production, the built web app (`web/dist`) to serve. Omitted in dev (Vite serves it). */
  staticDir?: string
  extraOrigins?: string[]
  /** Test seam: replaces the real ffmpeg/ffprobe probe. */
  probe?: () => Promise<Binaries>
  /** Overrides the projects folder (wins over env and settings; used by tests). */
  projectsDir?: string
  /** Lowest-priority projects folder default, e.g. portable PincerData/Projects. */
  defaultProjectsDir?: string
  /** Overrides the app-level settings file (tests); defaults to the OS app-data config.json. */
  settingsFile?: string
  /** Injectable clock for deterministic tests. */
  now?: () => string
  /** Test seam: replaces opening Explorer / Finder. */
  reveal?: (target: string) => void | Promise<void>
  /** Test seam: overrides the platform reveal check. */
  canReveal?: boolean
  /** Largest accepted upload in bytes (default 20 GB). */
  maxUploadBytes?: number
  /** Test seam: overrides the bundled font path used for text exports. */
  fontFile?: string
  /** Test seam: overrides the ffmpeg binary used by exports. */
  ffmpegPath?: string
}

export interface AppContext {
  store: ProjectStore
  settings: SettingsStore
  projectsDir: string
  canReveal: boolean
  reveal: (target: string) => void | Promise<void>
  queue: MediaQueue
  assets: AssetService
  exports: ExportService
  maxUploadBytes: number
}

function isApiUrl(url: string): boolean {
  return url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')
}

export async function createApp(opts: CreateAppOptions): Promise<FastifyInstance> {
  // On quit, before-quit closes the server while the renderer may still hold a
  // keep-alive/SSE connection. Force-close connections so shutdown cannot stall.
  const app = Fastify({ logger: false, forceCloseConnections: true })
  const settings = await openSettingsStore(opts.settingsFile ?? defaultSettingsFile())
  const projectsDir = resolveProjectsDir({
    explicit: opts.projectsDir,
    settings: settings.get().projectsDir,
    ...(opts.defaultProjectsDir ? { fallback: opts.defaultProjectsDir } : {}),
  })
  const store = createProjectStore({
    projectsDir,
    ...(opts.now ? { now: opts.now } : {}),
  })
  const maxUploadBytes = opts.maxUploadBytes ?? 20 * 1024 * 1024 * 1024
  let assetServiceRef: AssetService | null = null
  const queue = createMediaQueue({
    onJobEvent: (snapshot, event) => {
      void assetServiceRef?.handleJobEvent(snapshot, event)
    },
  })
  const assets = createAssetService({ store, queue })
  assetServiceRef = assets
  const exports = createExportService(store, {
    ...(opts.fontFile ? { fontFile: opts.fontFile } : {}),
    ...(opts.ffmpegPath ? { ffmpeg: () => opts.ffmpegPath as string } : {}),
    onExportDone: async (measured) => {
      const current = settings.get().exportCalibration
      const durationSec = Math.max(0.001, measured.durationSec)
      const effort = Math.max(0.05, measured.fast ? 1 : measured.effort)
      const sample = {
        baseSecondsPerSecond: Math.min(
          3600,
          Math.max(0.001, measured.elapsedSeconds / durationSec / effort),
        ),
        mbPerSecond: Math.min(100000, Math.max(0, measured.sizeBytes / 1_000_000 / durationSec)),
        fast: measured.fast,
        durationSec: Math.round(durationSec * 1000) / 1000,
        elapsedSeconds: Math.round(measured.elapsedSeconds * 1000) / 1000,
        sizeBytes: measured.sizeBytes,
        effort: Math.round(effort * 1000) / 1000,
        updatedAt: measured.finishedAt,
      }
      await settings.update({
        exportCalibration: { ...current, [measured.presetId]: sample },
      })
    },
  })
  const ctx: AppContext = {
    store,
    settings,
    projectsDir,
    canReveal: opts.canReveal ?? platformCanReveal(),
    reveal: opts.reveal ?? revealInFileManager,
    queue,
    assets,
    exports,
    maxUploadBytes,
  }
  await app.register(multipart, {
    limits: { fileSize: maxUploadBytes, files: 1 },
    throwFileSizeLimit: false,
  })
  app.addHook('onClose', async () => {
    await exports.shutdown()
    await queue.shutdown()
  })

  const authHook = makeAuthHook({
    token: opts.token,
    port: opts.port,
    ...(opts.extraOrigins ? { extraOrigins: opts.extraOrigins } : {}),
  })
  app.addHook('preHandler', async (request, reply) => {
    if (isApiUrl(request.url)) await authHook(request, reply)
  })

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        ...(error.details ?? {}),
      })
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'invalid_body',
        message: 'The request body failed validation.',
        issues: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      })
    }
    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500
    if (statusCode >= 400 && statusCode < 500) {
      const message = error instanceof Error ? error.message : 'Request failed.'
      return reply.code(statusCode).send({ error: 'bad_request', message })
    }
    return reply
      .code(500)
      .send({ error: 'internal', message: 'Something went wrong on the server.' })
  })

  registerHealthRoutes(app, opts.probe ? { probe: opts.probe } : {})
  registerProjectRoutes(app, ctx)
  registerSystemRoutes(app, ctx)
  registerAssetRoutes(app, ctx)
  registerExportRoutes(app, ctx)

  const staticDir = opts.staticDir
  const hasStatic = Boolean(staticDir && existsSync(staticDir))
  if (hasStatic && staticDir) {
    await app.register(fastifyStatic, { root: staticDir, prefix: '/' })
  }

  app.setNotFoundHandler((request, reply) => {
    if (!isApiUrl(request.url) && hasStatic && request.method === 'GET') {
      return reply.type('text/html; charset=utf-8').sendFile('index.html')
    }
    return reply.code(404).send({ error: 'not_found' })
  })

  return app
}
