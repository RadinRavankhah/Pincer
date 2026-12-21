import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppContext } from '../app'

const CreateProjectBody = z.object({ name: z.string().max(80).optional() })
const SaveProjectBody = z.object({ rev: z.number().int().nonnegative(), project: z.unknown() })
const IdParams = z.object({ id: z.string() })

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
}
