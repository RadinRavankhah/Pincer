import { describe, expect, it } from 'vitest'
import { AbortedError } from '../src/services/ffmpeg'
import { createMediaQueue, type MediaJobKind } from '../src/services/mediaQueue'
import { waitFor } from './helpers/poll'

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function job(assetId: string, kind: MediaJobKind, run: (signal: AbortSignal) => Promise<void>) {
  return {
    projectId: 'p_1',
    assetId,
    kind,
    run: ({ signal }: { signal: AbortSignal }) => run(signal),
  }
}

describe('mediaQueue', () => {
  it('runs jobs one at a time, strictly in order', async () => {
    const events: string[] = []
    const queue = createMediaQueue({
      onJobEvent: (snapshot, event) => events.push(`${snapshot.assetId}:${snapshot.kind}:${event}`),
    })
    const gates = [deferred(), deferred(), deferred()]
    const started: string[] = []

    queue.enqueue(
      job('a_1', 'proxy', async () => {
        started.push('a_1')
        await gates[0]!.promise
      }),
    )
    queue.enqueue(
      job('a_2', 'sprite', async () => {
        started.push('a_2')
        await gates[1]!.promise
      }),
    )
    queue.enqueue(
      job('a_3', 'waveform', async () => {
        started.push('a_3')
        await gates[2]!.promise
      }),
    )

    await waitFor(() => started.length === 1)
    expect(started).toEqual(['a_1'])
    expect(queue.stats()).toEqual({ queued: 2, running: 1 })

    gates[0]!.resolve()
    await waitFor(() => started.length === 2)
    expect(started).toEqual(['a_1', 'a_2'])

    gates[1]!.resolve()
    gates[2]!.resolve()
    await queue.whenIdle()
    expect(started).toEqual(['a_1', 'a_2', 'a_3'])
    expect(events).toEqual([
      'a_1:proxy:start',
      'a_1:proxy:done',
      'a_2:sprite:start',
      'a_2:sprite:done',
      'a_3:waveform:start',
      'a_3:waveform:done',
    ])
    expect(queue.stats()).toEqual({ queued: 0, running: 0 })
  })

  it('keeps going after a failing job and reports the error', async () => {
    const events: string[] = []
    const queue = createMediaQueue({
      onJobEvent: (snapshot, event, error) =>
        events.push(`${snapshot.assetId}:${event}${error ? `:${error}` : ''}`),
    })
    queue.enqueue(
      job('a_bad', 'proxy', async () => {
        throw new Error('boom')
      }),
    )
    queue.enqueue(job('a_ok', 'sprite', async () => {}))
    await queue.whenIdle()
    expect(events).toEqual(['a_bad:start', 'a_bad:failed:boom', 'a_ok:start', 'a_ok:done'])
  })

  it('dedupes a queued job for the same project, asset and kind', async () => {
    const queue = createMediaQueue()
    const gate = deferred()
    let runs = 0
    const first = queue.enqueue(
      job('a_1', 'proxy', async () => {
        runs += 1
        await gate.promise
      }),
    )
    const second = queue.enqueue(
      job('a_1', 'proxy', async () => {
        runs += 1
      }),
    )
    expect(second).toBe(first)
    expect(queue.has('p_1', 'a_1', 'proxy')).toBe(true)
    gate.resolve()
    await queue.whenIdle()
    expect(runs).toBe(1)
    expect(queue.has('p_1', 'a_1', 'proxy')).toBe(false)

    // After completion the same job can be queued again (lazy rebuild).
    const third = queue.enqueue(job('a_1', 'proxy', async () => {}))
    expect(third).not.toBe(first)
    await queue.whenIdle()
  })

  it('cancels queued jobs for an asset without touching other assets', async () => {
    const events: string[] = []
    const queue = createMediaQueue({
      onJobEvent: (snapshot, event) => events.push(`${snapshot.assetId}:${event}`),
    })
    const gates = [deferred(), deferred(), deferred()]
    const started: string[] = []
    queue.enqueue(
      job('a_1', 'proxy', async () => {
        started.push('a_1')
        await gates[0]!.promise
      }),
    )
    queue.enqueue(
      job('a_2', 'sprite', async () => {
        started.push('a_2')
        await gates[1]!.promise
      }),
    )
    queue.enqueue(
      job('a_3', 'proxy', async () => {
        started.push('a_3')
        await gates[2]!.promise
      }),
    )

    await waitFor(() => started.length === 1)
    await queue.cancelAsset('p_1', 'a_2')
    expect(events).toContain('a_2:cancelled')
    expect(queue.has('p_1', 'a_2', 'sprite')).toBe(false)

    gates[0]!.resolve()
    await waitFor(() => started.length === 2)
    expect(started).toEqual(['a_1', 'a_3'])
    gates[2]!.resolve()
    await queue.whenIdle()
    expect(started).toEqual(['a_1', 'a_3'])
  })

  it('aborts the running job for an asset and then runs the next one', async () => {
    const events: string[] = []
    const queue = createMediaQueue({
      onJobEvent: (snapshot, event) => events.push(`${snapshot.assetId}:${event}`),
    })
    let abortedSeen = false
    queue.enqueue(
      job('a_1', 'proxy', (signal) => {
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            abortedSeen = true
            reject(new AbortedError())
          })
        })
      }),
    )
    queue.enqueue(job('a_2', 'proxy', async () => {}))

    await waitFor(() => queue.stats().running === 1)
    await queue.cancelAsset('p_1', 'a_1')
    expect(abortedSeen).toBe(true)
    await queue.whenIdle()
    expect(events).toEqual(['a_1:start', 'a_1:cancelled', 'a_2:start', 'a_2:done'])
  })

  it('shutdown cancels queued jobs and aborts the running one', async () => {
    const events: string[] = []
    const queue = createMediaQueue({
      onJobEvent: (snapshot, event) => events.push(`${snapshot.assetId}:${event}`),
    })
    queue.enqueue(
      job('a_running', 'proxy', (signal) => {
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new AbortedError()))
        })
      }),
    )
    queue.enqueue(job('a_queued', 'sprite', async () => {}))
    await waitFor(() => queue.stats().running === 1)
    await queue.shutdown()
    expect(events).toEqual(['a_running:start', 'a_queued:cancelled', 'a_running:cancelled'])
    expect(queue.stats()).toEqual({ queued: 0, running: 0 })
  })

  it('resolves whenIdle immediately when there is nothing to do', async () => {
    const queue = createMediaQueue()
    await expect(queue.whenIdle()).resolves.toBeUndefined()
  })
})
