import { EXPORT_PRESET_IDS } from '@roughcut/shared'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppContext } from '../app'
import type { ExportEvent } from '../services/exportService'

const ProjectParams = z.object({ id: z.string() })
const JobParams = z.object({ id: z.string(), jobId: z.string() })
const StartBody = z.object({ presetId: z.enum(EXPORT_PRESET_IDS) })

export function registerExportRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/projects/:id/exports', async (request, reply) => {
    const { id } = ProjectParams.parse(request.params)
    const body = StartBody.parse(request.body ?? {})
    const result = await ctx.exports.start({ projectId: id, presetId: body.presetId })
    return reply.code(201).send(result)
  })

  app.get('/api/projects/:id/exports/:jobId', async (request) => {
    const { id, jobId } = JobParams.parse(request.params)
    return ctx.exports.getStatus(id, jobId)
  })

  app.get('/api/projects/:id/exports/:jobId/events', async (request, reply) => {
    const { id, jobId } = JobParams.parse(request.params)
    // Validate before switching to a raw SSE stream so errors keep the normal JSON shape.
    ctx.exports.getStatus(id, jobId)

    reply.hijack()
    const raw = reply.raw
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    raw.write(': connected\n\n')

    let closed = false
    let unsubscribe: (() => void) | undefined
    let ping: ReturnType<typeof setInterval> | null = null

    const cleanup = () => {
      if (ping) {
        clearInterval(ping)
        ping = null
      }
      unsubscribe?.()
    }
    const finish = () => {
      if (closed) return
      closed = true
      cleanup()
      if (!raw.writableEnded) raw.end()
    }
    const writeEvent = (event: ExportEvent) => {
      if (closed || raw.writableEnded || raw.destroyed) return
      raw.write(`data: ${JSON.stringify(event)}\n\n`)
      if (event.type === 'done' || event.type === 'error' || event.type === 'cancelled') {
        finish()
      }
    }

    unsubscribe = ctx.exports.subscribe(id, jobId, writeEvent)
    if (closed) unsubscribe()

    ping = setInterval(() => {
      if (closed || raw.writableEnded || raw.destroyed) return
      raw.write(': ping\n\n')
    }, 15_000)
    ping.unref?.()

    raw.on('close', () => {
      closed = true
      cleanup()
    })
  })

  app.post('/api/projects/:id/exports/:jobId/cancel', async (request) => {
    const { id, jobId } = JobParams.parse(request.params)
    const status = await ctx.exports.cancel(id, jobId)
    return { ok: true, state: status.state }
  })
}
