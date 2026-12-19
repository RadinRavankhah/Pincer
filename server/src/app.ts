import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance } from 'fastify'
import { registerHealthRoutes } from './routes/health'
import { makeAuthHook } from './security'
import type { Binaries } from './services/binaries'

export interface CreateAppOptions {
  token: string
  port: number
  /** In production, the built web app (`web/dist`) to serve. Omitted in dev (Vite serves it). */
  staticDir?: string
  extraOrigins?: string[]
  /** Test seam: replaces the real ffmpeg/ffprobe probe. */
  probe?: () => Promise<Binaries>
}

export async function createApp(opts: CreateAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false })
  const auth = makeAuthHook({
    token: opts.token,
    port: opts.port,
    ...(opts.extraOrigins ? { extraOrigins: opts.extraOrigins } : {}),
  })
  registerHealthRoutes(app, {
    auth,
    ...(opts.probe ? { probe: opts.probe } : {}),
  })

  const staticDir = opts.staticDir
  if (staticDir && existsSync(staticDir)) {
    await app.register(fastifyStatic, { root: staticDir, prefix: '/' })
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.type('text/html; charset=utf-8').sendFile('index.html')
      }
      return reply.code(404).send({ error: 'not_found' })
    })
  }

  return app
}
