import type { FastifyReply, FastifyRequest } from 'fastify'
import { describe, expect, it } from 'vitest'
import { allowsQueryToken, isSseEventsUrl, makeAuthHook } from '../src/security'

const TOKEN = 'c'.repeat(64)
const HOST = '127.0.0.1:5178'

function fakeRequest(
  url: string,
  headers: Record<string, string> = {},
  method = 'GET',
): FastifyRequest {
  return { url, method, headers: { host: HOST, ...headers } } as unknown as FastifyRequest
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

describe('allowsQueryToken', () => {
  it('allows the sse events route and GET/HEAD asset media routes only', () => {
    expect(allowsQueryToken('GET', '/api/projects/p_1/exports/j_2/events')).toBe(true)
    expect(allowsQueryToken('GET', '/api/projects/p_1/exports/j_2/events?token=x')).toBe(true)
    for (const kind of ['file', 'proxy', 'sprite', 'waveform']) {
      expect(allowsQueryToken('GET', `/api/projects/p_1/assets/a_1/${kind}`)).toBe(true)
      expect(allowsQueryToken('HEAD', `/api/projects/p_1/assets/a_1/${kind}?token=x`)).toBe(true)
      expect(allowsQueryToken('POST', `/api/projects/p_1/assets/a_1/${kind}`)).toBe(false)
      expect(allowsQueryToken('DELETE', `/api/projects/p_1/assets/a_1/${kind}`)).toBe(false)
    }
    expect(allowsQueryToken('GET', '/api/projects/p_1/assets/a_1/file/extra')).toBe(false)
    expect(allowsQueryToken('GET', '/api/projects/p_1/assets/a_1')).toBe(false)
    expect(allowsQueryToken('GET', '/api/projects/p_1')).toBe(false)
    expect(allowsQueryToken('GET', '/api/projects')).toBe(false)
    expect(allowsQueryToken('GET', '/api/projects/p_1/assets')).toBe(false)
  })
})

describe('makeAuthHook — media query token', () => {
  it('accepts ?token= on GET media routes but not on writes', async () => {
    const hook = makeAuthHook({ token: TOKEN, port: 5178 })
    for (const kind of ['file', 'proxy', 'sprite', 'waveform']) {
      const reply = fakeReply()
      await hook(fakeRequest(`/api/projects/p_1/assets/a_1/${kind}?token=${TOKEN}`), reply.reply)
      expect(reply.state.payload).toBeUndefined()
      expect(reply.state.statusCode).toBe(200)
    }
    const wrong = fakeReply()
    await hook(fakeRequest('/api/projects/p_1/assets/a_1/proxy?token=nope'), wrong.reply)
    expect(wrong.state.statusCode).toBe(401)

    const del = fakeReply()
    await hook(
      fakeRequest(`/api/projects/p_1/assets/a_1/file?token=${TOKEN}`, {}, 'DELETE'),
      del.reply,
    )
    expect(del.state.statusCode).toBe(401)
    expect(del.state.payload).toEqual({ error: 'unauthorized' })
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
