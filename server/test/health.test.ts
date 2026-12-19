import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CreateAppOptions, createApp } from '../src/app'
import { parseVersionLine, probeBinary } from '../src/services/binaries'

const TOKEN = 'a'.repeat(64)
const PORT = 5178
const HOST = `127.0.0.1:${PORT}`

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { host: HOST, 'x-roughcut-token': TOKEN, ...extra }
}

function fakeProbe() {
  return Promise.resolve({
    ffmpeg: { available: true, version: '9.0.2' },
    ffprobe: { available: true, version: '9.0.2' },
  })
}

function makeApp(overrides: Partial<CreateAppOptions> = {}): Promise<FastifyInstance> {
  return createApp({ token: TOKEN, port: PORT, probe: fakeProbe, ...overrides })
}

describe('GET /api/health', () => {
  it('returns ok plus version info with a valid token', async () => {
    const app = await makeApp()
    const response = await app.inject({ method: 'GET', url: '/api/health', headers: headers() })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      ok: true,
      version: '0.1.0',
      ffmpeg: { available: true, version: '9.0.2' },
      ffprobe: { available: true, version: '9.0.2' },
    })
    await app.close()
  })

  it('rejects a request with no token (401)', async () => {
    const app = await makeApp()
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: HOST },
    })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ error: 'unauthorized' })
    await app.close()
  })

  it('rejects a wrong token (401)', async () => {
    const app = await makeApp()
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: headers({ 'x-roughcut-token': 'b'.repeat(64) }),
    })
    expect(response.statusCode).toBe(401)
    await app.close()
  })

  it('rejects a foreign Origin even with the right token (403)', async () => {
    const app = await makeApp()
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: headers({ origin: 'https://evil.example' }),
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: 'origin_not_allowed' })
    await app.close()
  })

  it('rejects a foreign Host header (403)', async () => {
    const app = await makeApp()
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: headers({ host: 'evil.example:5178' }),
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: 'host_not_allowed' })
    await app.close()
  })

  it('accepts the Vite dev origin through the proxy', async () => {
    const app = await makeApp()
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: headers({ origin: 'http://localhost:5173' }),
    })
    expect(response.statusCode).toBe(200)
    await app.close()
  })

  it('never runs the probe for an unauthorized request', async () => {
    const probe = vi.fn(fakeProbe)
    const app = await makeApp({ probe })
    await app.inject({ method: 'GET', url: '/api/health', headers: { host: HOST } })
    expect(probe).not.toHaveBeenCalled()
    await app.close()
  })
})

describe('built web app in production mode', () => {
  let staticDir = ''

  function createStaticDir(): string {
    staticDir = mkdtempSync(join(tmpdir(), 'roughcut-web-'))
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Roughcut</title>', 'utf8')
    return staticDir
  }

  afterEach(() => {
    if (staticDir) rmSync(staticDir, { recursive: true, force: true })
    staticDir = ''
  })

  it('serves index.html at / without an API token', async () => {
    const app = await makeApp({ staticDir: createStaticDir() })
    const response = await app.inject({ method: 'GET', url: '/', headers: { host: HOST } })
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toContain('text/html')
    expect(response.body).toContain('Roughcut')
    await app.close()
  })

  it('falls back to index.html for SPA routes and keeps unknown /api JSON', async () => {
    const app = await makeApp({ staticDir: createStaticDir() })
    const spa = await app.inject({ method: 'GET', url: '/projects/abc', headers: { host: HOST } })
    expect(spa.statusCode).toBe(200)
    expect(spa.body).toContain('Roughcut')

    const api = await app.inject({
      method: 'GET',
      url: '/api/nope',
      headers: headers({ host: HOST }),
    })
    expect(api.statusCode).toBe(404)
    expect(api.json()).toEqual({ error: 'not_found' })
    await app.close()
  })
})

describe('binaries', () => {
  it('parses ffmpeg/ffprobe version lines', () => {
    expect(
      parseVersionLine('ffmpeg version 9.0.2-full_build Copyright (c) 2000-2026', 'ffmpeg'),
    ).toBe('9.0.2-full_build')
    expect(parseVersionLine('ffprobe version 6.1.1 Copyright', 'ffprobe')).toBe('6.1.1')
    expect(parseVersionLine('weird output', 'ffmpeg')).toBeNull()
    expect(parseVersionLine(null, 'ffprobe')).toBeNull()
  })

  it('resolves unavailable for a missing binary without throwing', async () => {
    const info = await probeBinary('roughcut-definitely-missing-binary', 'ffmpeg')
    expect(info).toEqual({ available: false, version: null })
  })
})
