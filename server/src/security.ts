import { timingSafeEqual } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'

export interface SecurityOptions {
  /** Per-launch token. Every /api request must carry it in `x-roughcut-token`. */
  token: string
  /** Port the server listens on (allowed Host / Origin values are derived from it). */
  port: number
  extraOrigins?: string[]
}

function tokenMatches(provided: string | undefined, expected: string): boolean {
  if (typeof provided !== 'string') return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

const SSE_EVENTS_PATH = /^\/api\/projects\/[^/]+\/exports\/[^/]+\/events$/
const MEDIA_ASSET_PATH = /^\/api\/projects\/[^/]+\/assets\/[^/]+\/(file|proxy|sprite|waveform)$/

/**
 * Helper kept for docs/tests: the SSE events URL is the one stream-shaped route.
 */
export function isSseEventsUrl(url: string): boolean {
  const path = url.split('?')[0] ?? ''
  return SSE_EVENTS_PATH.test(path)
}

function queryToken(url: string): string | undefined {
  const queryStart = url.indexOf('?')
  if (queryStart === -1) return undefined
  return new URLSearchParams(url.slice(queryStart + 1)).get('token') ?? undefined
}

/**
 * EventSource and <img>/<video> tags cannot send custom headers, so exactly two kinds of
 * URLs may carry `?token=`: the export events stream and GET/HEAD asset media routes.
 */
export function allowsQueryToken(method: string, url: string): boolean {
  const path = url.split('?')[0] ?? ''
  if (SSE_EVENTS_PATH.test(path)) return true
  return (method === 'GET' || method === 'HEAD') && MEDIA_ASSET_PATH.test(path)
}

/**
 * Local-only guard: refuses cross-site Origins, foreign Host headers and requests without
 * the per-launch token. Returns a Fastify preHandler.
 */
export function makeAuthHook(opts: SecurityOptions) {
  const allowedOrigins = new Set<string>([
    `http://localhost:${opts.port}`,
    `http://127.0.0.1:${opts.port}`,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...(opts.extraOrigins ?? []),
  ])
  const allowedHosts = new Set<string>([`localhost:${opts.port}`, `127.0.0.1:${opts.port}`])

  return async function authHook(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const origin = request.headers.origin
    if (typeof origin === 'string' && !allowedOrigins.has(origin)) {
      reply.code(403).send({ error: 'origin_not_allowed' })
      return
    }
    const host = request.headers.host
    if (typeof host !== 'string' || !allowedHosts.has(host)) {
      reply.code(403).send({ error: 'host_not_allowed' })
      return
    }
    const header = request.headers['x-roughcut-token']
    let provided = typeof header === 'string' ? header : undefined
    if (provided === undefined && allowsQueryToken(request.method, request.url)) {
      provided = queryToken(request.url)
    }
    if (!tokenMatches(provided, opts.token)) {
      reply.code(401).send({ error: 'unauthorized' })
      return
    }
  }
}
