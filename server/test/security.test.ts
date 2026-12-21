import type { FastifyReply, FastifyRequest } from 'fastify'
import { describe, expect, it } from 'vitest'
import { isSseEventsUrl, makeAuthHook } from '../src/security'

const TOKEN = 'c'.repeat(64)
const HOST = '127.0.0.1:5178'

function fakeRequest(url: string, headers: Record<string, string> = {}): FastifyRequest {
  return { url, headers: { host: HOST, ...headers } } as unknown as FastifyRequest
}

function fakeReply() {
  const state: { statusCode: number; payload: unknown } = { statusCode: 200, payload: undefined }
  const reply = {
    code(status: number) {
      state.statusCode = status
      return reply
    },
    send(payload: unknown) {
      state.payload = payload
      return reply
    },
  } as unknown as FastifyReply
  return { reply, state }
}

describe('isSseEventsUrl', () => {
  it('matches only the export events route', () => {
    expect(isSseEventsUrl('/api/projects/p_1/exports/j_2/events')).toBe(true)
    expect(isSseEventsUrl('/api/projects/p_1/exports/j_2/events?token=abc')).toBe(true)
    expect(isSseEventsUrl('/api/projects/p_1/exports/j_2')).toBe(false)
    expect(isSseEventsUrl('/api/projects/p_1/exports/j_2/events/extra')).toBe(false)
    expect(isSseEventsUrl('/api/health?token=abc')).toBe(false)
  })
})

describe('makeAuthHook — sse query token', () => {
  it('accepts ?token= on the SSE events route when the header is absent', async () => {
    const hook = makeAuthHook({ token: TOKEN, port: 5178 })
    const { reply, state } = fakeReply()
    await hook(
      fakeRequest(`/api/projects/p_1/exports/j_2/events?token=${TOKEN}`, {
        'x-roughcut-token': '',
      }),
      reply,
    )
    // An empty header is treated as a provided (wrong) token; EventSource sends no header at all.
    expect(state.statusCode).toBe(401)

    const second = fakeReply()
    await hook(fakeRequest(`/api/projects/p_1/exports/j_2/events?token=${TOKEN}`), second.reply)
    expect(second.state.payload).toBeUndefined()
    expect(second.state.statusCode).toBe(200)
  })

  it('does not accept a query token on any other api route', async () => {
    const hook = makeAuthHook({ token: TOKEN, port: 5178 })
    const { reply, state } = fakeReply()
    await hook(fakeRequest(`/api/projects?token=${TOKEN}`), reply)
    expect(state.statusCode).toBe(401)
    expect(state.payload).toEqual({ error: 'unauthorized' })
  })

  it('prefers the header on the SSE route and still rejects a wrong query token', async () => {
    const hook = makeAuthHook({ token: TOKEN, port: 5178 })
    const headerWins = fakeReply()
    await hook(
      fakeRequest('/api/projects/p_1/exports/j_2/events?token=wrong', {
        'x-roughcut-token': TOKEN,
      }),
      headerWins.reply,
    )
    expect(headerWins.state.payload).toBeUndefined()

    const wrong = fakeReply()
    await hook(fakeRequest('/api/projects/p_1/exports/j_2/events?token=wrong'), wrong.reply)
    expect(wrong.state.statusCode).toBe(401)
  })
})
