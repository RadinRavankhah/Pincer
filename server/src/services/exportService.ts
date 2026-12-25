import { existsSync } from 'node:fs'
import { copyFile, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  buildExportCommand,
  type ExportPresetId,
  encodeReasons,
  exportEffortFactor,
  layout,
  newId,
  type Project,
} from '@pincer/shared'
import { FONT_FILE } from '../config'
import { ApiError, badRequest, conflict, notFound } from '../errors'
import { assertInside, uniqueFileName } from '../paths'
import { createExportProgressParser, type ExportProgress } from './exportProgress'
import { FfmpegError, ffmpegBinary, AbortedError as RunAbortedError, runBinary } from './ffmpeg'

export type ExportJobState = 'running' | 'done' | 'failed' | 'cancelled'

export interface ExportStatus {
  jobId: string
  projectId: string
  presetId: ExportPresetId
  state: ExportJobState
  progress: ExportProgress | null
  createdAt: string
  finishedAt: string | null
  file?: string
  sizeBytes?: number
  duration?: number
  error?: string
  tail?: string
}

export type ExportEvent =
  | ({ type: 'progress' } & ExportProgress)
  | { type: 'log'; line: string }
  | { type: 'done'; file: string; sizeBytes: number; duration: number }
  | { type: 'error'; message: string; tail: string }
  | { type: 'cancelled' }

export type ExportListener = (event: ExportEvent) => void

export interface StartExportInput {
  projectId: string
  presetId: ExportPresetId
}

export interface ExportMeasurement {
  presetId: ExportPresetId
  fast: boolean
  effort: number
  durationSec: number
  elapsedSeconds: number
  sizeBytes: number
  finishedAt: string
}

export interface ExportServiceOptions {
  fontFile?: string
  ffmpeg?: () => string
  now?: () => string
  /** Called after a successful export so callers can persist calibration (best effort). */
  onExportDone?: (measurement: ExportMeasurement) => void | Promise<void>
}

export interface ExportService {
  start(input: StartExportInput): Promise<{ jobId: string }>
  getStatus(projectId: string, jobId: string): ExportStatus
  subscribe(projectId: string, jobId: string, listener: ExportListener): () => void
  cancel(projectId: string, jobId: string): Promise<ExportStatus>
  shutdown(): Promise<void>
}

interface InternalJob extends ExportStatus {
  controller: AbortController | null
  subscribers: Set<ExportListener>
  settled: Promise<void>
  resolveSettled: () => void
  cancelRequested: boolean
}

interface ProjectStoreLike {
  get(id: string): Promise<Project>
  paths(id: string): Promise<{ dir: string; exportsDir: string; cacheDir: string }>
}

const MAX_JOBS = 20

function quoteConcat(file: string): string {
  return file.replace(/'/g, "'\\''")
}

function rewriteConcat(content: string, inputMap: Map<string, string>): string {
  return content
    .split('\n')
    .map((line) => {
      const match = /^file '(.*)'$/.exec(line)
      if (!match) return line
      const original = (match[1] ?? '').replace(/'\\''/g, "'")
      const resolved = inputMap.get(original)
      if (!resolved) return line
      const portable = resolved.replace(/\\/g, '/')
      return `file '${quoteConcat(portable)}'`
    })
    .join('\n')
}

/**
 * Single-slot local export runner. It builds the command from the saved project,
 * stages helper files + the bundled font in a job directory, runs ffmpeg with parsed
 * `-progress` output, and publishes progress/log/result events for SSE subscribers.
 */
export function createExportService(
  store: ProjectStoreLike,
  options: ExportServiceOptions = {},
): ExportService {
  const jobs = new Map<string, InternalJob>()
  const fontFile = options.fontFile ?? FONT_FILE
  const getFfmpeg = options.ffmpeg ?? ffmpegBinary
  const now = options.now ?? (() => new Date().toISOString())
  let activeJob: InternalJob | null = null
  let starting = false

  function snapshot(job: InternalJob): ExportStatus {
    return {
      jobId: job.jobId,
      projectId: job.projectId,
      presetId: job.presetId,
      state: job.state,
      progress: job.progress,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt,
      ...(job.file !== undefined ? { file: job.file } : {}),
      ...(job.sizeBytes !== undefined ? { sizeBytes: job.sizeBytes } : {}),
      ...(job.duration !== undefined ? { duration: job.duration } : {}),
      ...(job.error !== undefined ? { error: job.error } : {}),
      ...(job.tail !== undefined ? { tail: job.tail } : {}),
    }
  }

  function emit(job: InternalJob, event: ExportEvent): void {
    for (const listener of [...job.subscribers]) {
      try {
        listener(event)
      } catch {
        // A broken SSE connection must never break an export.
      }
    }
  }

  function requireJob(projectId: string, jobId: string): InternalJob {
    const job = jobs.get(jobId)
    if (!job || job.projectId !== projectId) {
      throw notFound('export_not_found', 'That export job was not found.')
    }
    return job
  }

  function pruneJobs(): void {
    const completed = [...jobs.values()]
      .filter((job) => job.state !== 'running')
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    while (completed.length > MAX_JOBS) {
      const oldest = completed.shift()
      if (oldest) jobs.delete(oldest.jobId)
    }
  }

  async function executeJob(
    job: InternalJob,
    context: {
      args: string[]
      jobDir: string
      stageName: string
      exportsDir: string
      finalName: string
      extraFiles: Array<{ name: string; content: string }>
      projectText: boolean
      total: number
      presetId: ExportPresetId
      fast: boolean
      effort: number
      startedAtMs: number
    },
  ): Promise<void> {
    const {
      args,
      jobDir,
      stageName,
      exportsDir,
      finalName,
      extraFiles,
      projectText,
      total,
      fast,
      effort,
      startedAtMs,
    } = context
    const controller = new AbortController()
    job.controller = controller

    try {
      if (job.cancelRequested) throw new RunAbortedError()
      await mkdir(jobDir, { recursive: true })
      for (const file of extraFiles) {
        await writeFile(join(jobDir, file.name), file.content, 'utf8')
      }
      if (projectText) {
        await copyFile(fontFile, join(jobDir, 'font.ttf'))
      }
      if (job.cancelRequested) throw new RunAbortedError()

      const progressFps = context.presetId === 'gif' ? 12 : context.presetId === 'mp3' ? 0 : 30
      const parser = createExportProgressParser(total, progressFps)
      let lastLogAt = 0
      await runBinary(getFfmpeg(), args, {
        cwd: jobDir,
        signal: controller.signal,
        label: 'ffmpeg',
        tailLines: 50,
        onStdoutLine(line) {
          const progress = parser.pushLine(line)
          if (!progress) return
          job.progress = progress
          emit(job, { type: 'progress', ...progress })
        },
        onStderrLine(line) {
          const nowMs = Date.now()
          if (nowMs - lastLogAt < 250) return
          lastLogAt = nowMs
          emit(job, { type: 'log', line })
        },
      })

      const staged = join(jobDir, stageName)
      const info = await stat(staged).catch(() => null)
      if (!info?.isFile() || info.size <= 0) {
        throw new FfmpegError('ffmpeg finished without writing an output file', 0, '')
      }
      await mkdir(exportsDir, { recursive: true })
      await rename(staged, join(exportsDir, finalName))
      job.state = 'done'
      job.finishedAt = now()
      job.file = `exports/${finalName}`
      job.sizeBytes = info.size
      job.duration = Math.round(total * 1000) / 1000
      job.progress = {
        ...(job.progress ?? {
          pct: 0,
          frame: 0,
          fps: 0,
          speed: 0,
          etaSeconds: 0,
          outTime: 0,
        }),
        pct: 100,
        outTime: job.duration,
        etaSeconds: 0,
      }
      job.controller = null
      if (activeJob === job) activeJob = null
      const finishedAt = job.finishedAt
      if (options.onExportDone) {
        try {
          await options.onExportDone({
            presetId: context.presetId,
            fast,
            effort: fast ? 1 : effort,
            durationSec: Math.max(0.001, total),
            elapsedSeconds: Math.max(0.001, (Date.now() - startedAtMs) / 1000),
            sizeBytes: info.size,
            finishedAt,
          })
        } catch {
          // Calibration is best effort; a settings write must never fail the export.
        }
      }
      emit(job, {
        type: 'done',
        file: job.file,
        sizeBytes: info.size,
        duration: job.duration,
      })
    } catch (error) {
      job.controller = null
      const aborted =
        job.cancelRequested || controller.signal.aborted || error instanceof RunAbortedError
      if (aborted) {
        job.state = 'cancelled'
        job.finishedAt = now()
        if (activeJob === job) activeJob = null
        emit(job, { type: 'cancelled' })
      } else {
        const message = error instanceof Error ? error.message : 'The export failed.'
        const tail =
          error instanceof FfmpegError
            ? error.stderrTail.split('\n').filter(Boolean).slice(-40).join('\n')
            : ''
        job.state = 'failed'
        job.finishedAt = now()
        job.error = message
        job.tail = tail
        if (activeJob === job) activeJob = null
        emit(job, { type: 'error', message, tail })
      }
    } finally {
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined)
      job.subscribers.clear()
      job.resolveSettled()
    }
  }

  async function start(input: StartExportInput): Promise<{ jobId: string }> {
    if (starting || activeJob) {
      throw conflict('export_running', 'An export is already running.')
    }
    starting = true
    try {
      const project = await store.get(input.projectId)
      const referenced = new Set<string>()
      for (const shot of project.shots) referenced.add(shot.assetId)
      for (const clip of project.audioClips) referenced.add(clip.assetId)
      if (
        referenced.size === 0 &&
        project.text === null &&
        !(project.captions && project.captions.cues.length > 0)
      ) {
        throw badRequest('empty_project', 'Add a clip, audio, text or caption before exporting.')
      }

      const exportProject: Project = {
        ...project,
        export: { presetId: input.presetId },
      }
      let built: ReturnType<typeof buildExportCommand>
      try {
        built = buildExportCommand(exportProject)
      } catch (error) {
        throw badRequest(
          'export_unavailable',
          error instanceof Error ? error.message : 'This project cannot be exported yet.',
        )
      }

      const paths = await store.paths(input.projectId)
      const inputMap = new Map<string, string>()
      for (const assetId of referenced) {
        const asset = project.assets.find((candidate) => candidate.id === assetId)
        if (!asset) {
          throw badRequest('missing_media', 'A clip used in the cut is missing from the project.')
        }
        let absolute: string
        try {
          absolute = assertInside(paths.dir, asset.file, 'asset file')
        } catch {
          throw badRequest('missing_media', `${asset.name} points outside the project folder.`)
        }
        if (!existsSync(absolute)) {
          throw badRequest('missing_media', `${asset.name} is missing from the project folder.`)
        }
        inputMap.set(asset.file, absolute)
      }
      if (project.text !== null && !existsSync(fontFile)) {
        throw new ApiError(
          500,
          'font_missing',
          'The bundled font file is missing, so text cannot be exported.',
        )
      }

      await mkdir(paths.exportsDir, { recursive: true })
      const finalName = uniqueFileName(built.outputName, (candidate) =>
        existsSync(join(paths.exportsDir, candidate)),
      )
      const jobId = newId('e')
      const jobDir = join(paths.cacheDir, 'exports', jobId)
      // With no active export, any leftover job folders are from an earlier crash.
      await rm(join(paths.cacheDir, 'exports'), { recursive: true, force: true })
      await mkdir(jobDir, { recursive: true })

      const calibrationEffort = built.fast ? 1 : exportEffortFactor(encodeReasons(exportProject))
      const startedAtMs = Date.now()
      const args = built.args.map((arg) => inputMap.get(arg) ?? arg)
      const extraFiles = built.extraFiles.map((file) =>
        file.name === 'concat.txt'
          ? { ...file, content: rewriteConcat(file.content, inputMap) }
          : file,
      )

      let resolveSettled: () => void = () => undefined
      const settled = new Promise<void>((resolve) => {
        resolveSettled = resolve
      })
      const job: InternalJob = {
        jobId,
        projectId: input.projectId,
        presetId: input.presetId,
        state: 'running',
        progress: null,
        createdAt: now(),
        finishedAt: null,
        controller: null,
        subscribers: new Set(),
        settled,
        resolveSettled,
        cancelRequested: false,
      }
      jobs.set(jobId, job)
      activeJob = job
      pruneJobs()
      starting = false

      void executeJob(job, {
        args,
        jobDir,
        stageName: built.outputName,
        exportsDir: paths.exportsDir,
        finalName,
        extraFiles,
        projectText: project.text !== null,
        total: layout(project).total,
        presetId: input.presetId,
        fast: built.fast,
        effort: calibrationEffort,
        startedAtMs,
      })
      return { jobId }
    } catch (error) {
      starting = false
      throw error
    }
  }

  function getStatus(projectId: string, jobId: string): ExportStatus {
    return snapshot(requireJob(projectId, jobId))
  }

  function subscribe(projectId: string, jobId: string, listener: ExportListener): () => void {
    const job = requireJob(projectId, jobId)
    job.subscribers.add(listener)
    if (job.state === 'running') {
      if (job.progress) listener({ type: 'progress', ...job.progress })
    } else if (job.state === 'done' && job.file && job.sizeBytes !== undefined) {
      listener({
        type: 'done',
        file: job.file,
        sizeBytes: job.sizeBytes,
        duration: job.duration ?? 0,
      })
    } else if (job.state === 'failed') {
      listener({ type: 'error', message: job.error ?? 'The export failed.', tail: job.tail ?? '' })
    } else {
      listener({ type: 'cancelled' })
    }
    return () => {
      job.subscribers.delete(listener)
    }
  }

  async function cancel(projectId: string, jobId: string): Promise<ExportStatus> {
    const job = requireJob(projectId, jobId)
    if (job.state !== 'running') return snapshot(job)
    job.cancelRequested = true
    job.controller?.abort()
    await job.settled
    return snapshot(job)
  }

  async function shutdown(): Promise<void> {
    const running = [...jobs.values()].filter((job) => job.state === 'running')
    for (const job of running) {
      job.cancelRequested = true
      job.controller?.abort()
    }
    await Promise.all(running.map((job) => job.settled))
  }

  return { start, getStatus, subscribe, cancel, shutdown }
}
