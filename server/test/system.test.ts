import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startTestServer, type TestServer, tickingClock } from './helpers/server'

let server: TestServer
let revealed: string[] = []

beforeEach(async () => {
  revealed = []
  server = await startTestServer({
    now: tickingClock(),
    reveal: (target) => {
      revealed.push(target)
    },
    canReveal: true,
  })
})

afterEach(async () => {
  await server.close()
})

describe('GET /api/system', () => {
  it('reports the projects folder, platform, reveal support and config', async () => {
    const result = await server.api('GET', '/api/system')
    expect(result.statusCode).toBe(200)
    expect(result.body).toMatchObject({
      projectsDir: server.projectsDir,
      platform: process.platform,
      canReveal: true,
      config: {
        lastOpenedProjectId: null,
        previewQuality: 'draft',
        projectsDir: null,
        exportCalibration: {},
      },
    })
  })
})

describe('PUT /api/system/settings', () => {
  it('validates, merges and persists settings changes', async () => {
    const first = await server.api('PUT', '/api/system/settings', {
      lastOpenedProjectId: 'p_abc1234567',
      previewQuality: 'full',
    })
    expect(first.statusCode).toBe(200)
    expect(first.body.config).toEqual({
      lastOpenedProjectId: 'p_abc1234567',
      previewQuality: 'full',
      projectsDir: null,
      exportCalibration: {},
    })
    expect(JSON.parse(readFileSync(server.settingsFile, 'utf8'))).toEqual(first.body.config)

    const partial = await server.api('PUT', '/api/system/settings', {
      lastOpenedProjectId: 'p_def7654321',
    })
    expect(partial.statusCode).toBe(200)
    expect(partial.body.config).toEqual({
      lastOpenedProjectId: 'p_def7654321',
      previewQuality: 'full',
      projectsDir: null,
      exportCalibration: {},
    })

    const system = await server.api('GET', '/api/system')
    expect((system.body.config as Record<string, unknown>).previewQuality).toBe('full')
    expect((system.body.config as Record<string, unknown>).lastOpenedProjectId).toBe('p_def7654321')
  })

  it('rejects invalid settings with 400 invalid_body', async () => {
    const badQuality = await server.api('PUT', '/api/system/settings', { previewQuality: 'ultra' })
    expect(badQuality.statusCode).toBe(400)
    expect(badQuality.body.error).toBe('invalid_body')

    const badId = await server.api('PUT', '/api/system/settings', { lastOpenedProjectId: 42 })
    expect(badId.statusCode).toBe(400)
    expect(badId.body.error).toBe('invalid_body')
  })
})

describe('POST /api/system/reveal', () => {
  it('reveals files and folders inside the projects folder', async () => {
    await server.createProject('Reveal me')
    const folder = readdirSync(server.projectsDir)[0] as string

    const relative = await server.api('POST', '/api/system/reveal', { path: folder })
    expect(relative.statusCode).toBe(200)
    expect(relative.body).toEqual({ ok: true })
    expect(revealed[0]).toBe(join(server.projectsDir, folder))

    const absolute = join(server.projectsDir, folder, 'project.json')
    const second = await server.api('POST', '/api/system/reveal', { path: absolute })
    expect(second.statusCode).toBe(200)
    expect(revealed[1]).toBe(absolute)
  })

  it('refuses paths outside the projects folder and missing targets', async () => {
    const escapeAttempt = await server.api('POST', '/api/system/reveal', { path: '../outside.txt' })
    expect(escapeAttempt.statusCode).toBe(403)
    expect(escapeAttempt.body.error).toBe('path_not_allowed')

    const absoluteEscape = await server.api('POST', '/api/system/reveal', {
      path: join(server.root, 'config', 'config.json'),
    })
    expect(absoluteEscape.statusCode).toBe(403)
    expect(revealed).toEqual([])

    const missing = await server.api('POST', '/api/system/reveal', { path: 'no/such/file.mp4' })
    expect(missing.statusCode).toBe(404)
    expect(missing.body.error).toBe('not_found')

    const badBody = await server.api('POST', '/api/system/reveal', { path: 42 })
    expect(badBody.statusCode).toBe(400)
    expect(badBody.body.error).toBe('invalid_body')
    expect(revealed).toEqual([])
  })
})
