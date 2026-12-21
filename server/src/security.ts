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

/**
 * EventSource cannot send custom headers, so the one SSE route accepts `?token=` too
 * (see BUILD_PLAN §7.1). Every other /api route only trusts the header.
 */
export function isSseEventsUrl(url: string): boolean {
  const path = url.split('?')[0] ?? ''
  return SSE_EVENTS_PATH.test(path)
}

function sseQueryToken(url: string): string | undefined {
  const queryStart = url.indexOf('?')
  if (queryStart === -1) return undefined
  return new URLSearchParams(url.slice(queryStart + 1)).get('token') ?? undefined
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
    if (provided === undefined && isSseEventsUrl(request.url)) {
      provided = sseQueryToken(request.url)
    }
    if (!tokenMatches(provided, opts.token)) {
      reply.code(401).send({ error: 'unauthorized' })
      return
    }
  }
}
