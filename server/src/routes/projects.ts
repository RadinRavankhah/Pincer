import { stat } from 'node:fs/promises'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppContext } from '../app'
import { ApiError, notFound } from '../errors'
import { assertInside } from '../paths'

const CreateProjectBody = z.object({ name: z.string().max(80).optional() })
const SaveProjectBody = z.object({ rev: z.number().int().nonnegative(), project: z.unknown() })
const IdParams = z.object({ id: z.string() })
const RevealBody = z.object({ relativePath: z.string().max(1024).optional() })

export function registerProjectRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/projects', async () => ({ projects: await ctx.store.list() }))

  app.post('/api/projects', async (request, reply) => {
    const body = CreateProjectBody.parse(request.body ?? {})
    const project = await ctx.store.create(body.name !== undefined ? { name: body.name } : {})
    return reply.code(201).send(project)
  })

  app.get('/api/projects/:id', async (request) => {
    const { id } = IdParams.parse(request.params)
    return ctx.store.get(id)
  })

  app.put('/api/projects/:id', async (request) => {
    const { id } = IdParams.parse(request.params)
    const body = SaveProjectBody.parse(request.body)
    return ctx.store.save(id, { rev: body.rev, project: body.project })
  })

  app.delete('/api/projects/:id', async (request) => {
    const { id } = IdParams.parse(request.params)
    await ctx.store.remove(id)
    return { ok: true }
  })

  // Server resolves the project folder, so clients never send display-formatted paths.
  app.post('/api/projects/:id/reveal', async (request) => {
    const { id } = IdParams.parse(request.params)
    const body = RevealBody.parse(request.body ?? {})
    const paths = await ctx.store.paths(id)
    const relativePath = body.relativePath?.trim()
    const target = relativePath ? assertInside(paths.dir, relativePath, 'reveal path') : paths.dir
    try {
      await stat(target)
    } catch {
      throw notFound('not_found', 'That file is not there anymore.')
    }
    try {
      await ctx.reveal(target)
    } catch (error) {
      throw new ApiError(
        500,
        'reveal_failed',
        error instanceof Error && error.message
          ? `Could not open that folder: ${error.message}`
          : 'Could not open that folder.',
      )
    }
    return { ok: true }
  })
}
