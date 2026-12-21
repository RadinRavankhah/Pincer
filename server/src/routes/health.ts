import type { FastifyInstance } from 'fastify'
import { APP_VERSION } from '../config'
import { type Binaries, probeBinaries } from '../services/binaries'

export interface HealthResponse {
  ok: true
  version: string
  ffmpeg: Binaries['ffmpeg']
  ffprobe: Binaries['ffprobe']
}

export interface HealthRouteOptions {
  probe?: () => Promise<Binaries>
}

export function registerHealthRoutes(app: FastifyInstance, opts: HealthRouteOptions = {}): void {
  app.get('/api/health', async (): Promise<HealthResponse> => {
    const binaries = await (opts.probe ?? probeBinaries)()
    return { ok: true, version: APP_VERSION, ffmpeg: binaries.ffmpeg, ffprobe: binaries.ffprobe }
  })
}
