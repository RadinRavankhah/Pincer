import { newId } from '@roughcut/shared'
import { AbortedError } from './ffmpeg'

export type MediaJobKind = 'proxy' | 'sprite' | 'waveform'
export type MediaJobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export type MediaJobEvent = 'start' | 'done' | 'failed' | 'cancelled'

export interface MediaJobContext {
  jobId: string
  projectId: string
  assetId: string
  kind: MediaJobKind
  signal: AbortSignal
}

export type MediaJobRunner = (context: MediaJobContext) => Promise<void>

export interface EnqueueMediaJob {
  projectId: string
  assetId: string
  kind: MediaJobKind
  run: MediaJobRunner
}

export interface MediaJobSnapshot {
  id: string
  projectId: string
  assetId: string
  kind: MediaJobKind
  state: MediaJobState
}

export interface MediaQueueOptions {
  onJobEvent?: (snapshot: MediaJobSnapshot, event: MediaJobEvent, error?: string) => void
}

export interface MediaQueue {
  enqueue(job: EnqueueMediaJob): string
  has(projectId: string, assetId: string, kind: MediaJobKind): boolean
  /** Removes queued jobs for the asset and aborts the running one; resolves once settled. */
  cancelAsset(projectId: string, assetId: string): Promise<void>
  /** Cancels every queued job and aborts the running one (used when the server closes). */
  shutdown(): Promise<void>
  whenIdle(): Promise<void>
  stats(): { queued: number; running: number }
}

interface Entry extends EnqueueMediaJob {
  id: string
}

interface CurrentJob {
  entry: Entry
  controller: AbortController
  settled: Promise<void>
}

/**
 * Serial (concurrency 1) background queue for proxy / sprite / waveform jobs.
 * Dedupes by (projectId, assetId, kind); failures never block the next job.
 */
export function createMediaQueue(options: MediaQueueOptions = {}): MediaQueue {
  const pending: Entry[] = []
  const idleResolvers: Array<() => void> = []
  let current: CurrentJob | null = null
  let running = false

  const snapshot = (entry: Entry, state: MediaJobState): MediaJobSnapshot => ({
    id: entry.id,
    projectId: entry.projectId,
    assetId: entry.assetId,
    kind: entry.kind,
    state,
  })

  const notify = (entry: Entry, state: MediaJobState, event: MediaJobEvent, error?: string) => {
    options.onJobEvent?.(snapshot(entry, state), event, error)
  }

  const sameAsset = (entry: Entry, projectId: string, assetId: string): boolean =>
    entry.projectId === projectId && entry.assetId === assetId

  function maybeResolveIdle(): void {
    if (running || current !== null || pending.length > 0) return
    while (idleResolvers.length > 0) idleResolvers.shift()?.()
  }

  async function drain(): Promise<void> {
    if (running) return
    running = true
    try {
      while (pending.length > 0) {
        const entry = pending.shift()
        if (!entry) break
        const controller = new AbortController()
        let release: () => void = () => undefined
        const settled = new Promise<void>((resolve) => {
          release = resolve
        })
        current = { entry, controller, settled }
        notify(entry, 'running', 'start')
        try {
          await entry.run({
            jobId: entry.id,
            projectId: entry.projectId,
            assetId: entry.assetId,
            kind: entry.kind,
            signal: controller.signal,
          })
          notify(entry, 'done', 'done')
        } catch (error) {
          if (controller.signal.aborted || error instanceof AbortedError) {
            notify(entry, 'cancelled', 'cancelled')
          } else {
            notify(
              entry,
              'failed',
              'failed',
              error instanceof Error ? error.message : String(error),
            )
          }
        } finally {
          current = null
          release()
        }
      }
    } finally {
      running = false
      maybeResolveIdle()
    }
  }

  function enqueue(job: EnqueueMediaJob): string {
    const queued = pending.find(
      (entry) =>
        entry.projectId === job.projectId &&
        entry.assetId === job.assetId &&
        entry.kind === job.kind,
    )
    if (queued) return queued.id
    if (
      current &&
      current.entry.projectId === job.projectId &&
      current.entry.assetId === job.assetId &&
      current.entry.kind === job.kind
    ) {
      return current.entry.id
    }
    const entry: Entry = {
      id: newId('j'),
      projectId: job.projectId,
      assetId: job.assetId,
      kind: job.kind,
      run: job.run,
    }
    pending.push(entry)
    if (!running) void drain()
    return entry.id
  }

  function has(projectId: string, assetId: string, kind: MediaJobKind): boolean {
    const queued = pending.some(
      (entry) => entry.projectId === projectId && entry.assetId === assetId && entry.kind === kind,
    )
    const active = Boolean(
      current && sameAsset(current.entry, projectId, assetId) && current.entry.kind === kind,
    )
    return queued || active
  }

  async function cancelAsset(projectId: string, assetId: string): Promise<void> {
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const entry = pending[index]
      if (entry && sameAsset(entry, projectId, assetId)) {
        pending.splice(index, 1)
        notify(entry, 'cancelled', 'cancelled')
      }
    }
    const active = current
    if (active && sameAsset(active.entry, projectId, assetId)) {
      active.controller.abort()
      await active.settled
    }
  }

  async function shutdown(): Promise<void> {
    for (const entry of pending.splice(0)) notify(entry, 'cancelled', 'cancelled')
    const active = current
    if (active) {
      active.controller.abort()
      await active.settled
    }
    await whenIdle()
  }

  function whenIdle(): Promise<void> {
    if (!running && current === null && pending.length === 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      idleResolvers.push(resolve)
    })
  }

  return {
    enqueue,
    has,
    cancelAsset,
    shutdown,
    whenIdle,
    stats: () => ({ queued: pending.length, running: current ? 1 : 0 }),
  }
}
