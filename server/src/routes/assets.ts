import { readFile } from 'node:fs/promises'
import type { MultipartFile } from '@fastify/multipart'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppContext } from '../app'
import { ApiError, badRequest, notFound } from '../errors'
import { sendMediaFile } from '../services/httpMedia'

const ProjectParams = z.object({ id: z.string() })
const AssetParams = z.object({ id: z.string(), assetId: z.string() })
const NO_FILE_MESSAGE = 'Send the clip as multipart/form-data in the "file" field.'

export function registerAssetRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/projects/:id/assets', async (request, reply) => {
    const { id } = ProjectParams.parse(request.params)
    await ctx.store.get(id)

    let part: MultipartFile | undefined
    try {
      part = await request.file()
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode
      if (status === 406 || status === 415) throw badRequest('no_file', NO_FILE_MESSAGE)
      throw error
    }
    if (part?.fieldname !== 'file') {
      part?.file.resume()
      throw badRequest('no_file', NO_FILE_MESSAGE)
    }

    const result = await ctx.assets.importAsset({
      projectId: id,
      fileName: part.filename,
      stream: part.file,
      isTruncated: () => part.file.truncated,
    })
    return reply.code(201).send(result)
  })

  app.delete('/api/projects/:id/assets/:assetId', async (request) => {
    const { id, assetId } = AssetParams.parse(request.params)
    const result = await ctx.assets.deleteAsset(id, assetId)
    return { ok: true, rev: result.rev }
  })

  app.get('/api/projects/:id/assets/:assetId/file', async (request, reply) => {
    const { id, assetId } = AssetParams.parse(request.params)
    const filePath = await ctx.assets.originalFilePath(id, assetId)
    return sendMediaFile(request, reply, filePath)
  })

  app.get('/api/projects/:id/assets/:assetId/proxy', async (request, reply) => {
    const { id, assetId } = AssetParams.parse(request.params)
    const status = await ctx.assets.ensureJob(id, assetId, 'proxy')
    if (status === 'unavailable')
      throw notFound('proxy_unavailable', 'This clip has no preview proxy.')
    if (status === 'building') return reply.code(202).send({ state: 'building' })
    return sendMediaFile(request, reply, await ctx.assets.cacheFilePath(id, assetId, 'proxy'))
  })

  app.get('/api/projects/:id/assets/:assetId/sprite', async (request, reply) => {
    const { id, assetId } = AssetParams.parse(request.params)
    const status = await ctx.assets.ensureJob(id, assetId, 'sprite')
    if (status === 'unavailable')
      throw notFound('sprite_unavailable', 'This clip has no filmstrip.')
    if (status === 'building') return reply.code(202).send({ state: 'building' })
    return sendMediaFile(request, reply, await ctx.assets.cacheFilePath(id, assetId, 'sprite'))
  })

  app.get('/api/projects/:id/assets/:assetId/waveform', async (request, reply) => {
    const { id, assetId } = AssetParams.parse(request.params)
    const status = await ctx.assets.ensureJob(id, assetId, 'waveform')
    if (status === 'unavailable') {
      throw notFound('waveform_unavailable', 'This clip has no waveform.')
    }
    if (status === 'building') return reply.code(202).send({ state: 'building' })
    try {
      const raw = await readFile(await ctx.assets.cacheFilePath(id, assetId, 'waveform'), 'utf8')
      const data = JSON.parse(raw) as { peaks?: unknown }
      if (!Array.isArray(data.peaks)) throw new Error('bad shape')
      return { peaks: data.peaks }
    } catch {
      throw new ApiError(500, 'waveform_unreadable', 'The waveform cache could not be read.')
    }
  })
}
