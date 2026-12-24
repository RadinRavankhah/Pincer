import { mkdir, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppContext } from '../app'
import { ApiError, notFound } from '../errors'
import { assertInside } from '../paths'

const SettingsPatchBody = z.object({
  lastOpenedProjectId: z.string().min(1).max(64).nullable().optional(),
  previewQuality: z.enum(['draft', 'full']).optional(),
})
const RevealBody = z.object({ path: z.string().min(1).max(1024) })

export function registerSystemRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/system', async () => ({
    projectsDir: ctx.projectsDir,
    platform: process.platform,
    canReveal: ctx.canReveal,
    config: ctx.settings.get(),
  }))

  app.put('/api/system/settings', async (request) => {
    const patch = SettingsPatchBody.parse(request.body ?? {})
    const config = await ctx.settings.update(patch)
    return { config }
  })

  app.post('/api/system/reveal', async (request) => {
    const { path } = RevealBody.parse(request.body)
    const target = assertInside(ctx.projectsDir, path, 'reveal path')
    try {
      await stat(target)
    } catch {
      if (target === resolve(ctx.projectsDir)) {
        // The projects root may not exist until the first project is created.
        await mkdir(target, { recursive: true })
      } else {
        throw notFound('not_found', 'That file is not there anymore.')
      }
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
