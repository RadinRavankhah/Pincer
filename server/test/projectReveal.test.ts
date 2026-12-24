import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startTestServer, type TestServer, tickingClock } from './helpers/server'

let server: TestServer
let revealed: string[] = []
let failReveal = false

beforeEach(async () => {
  revealed = []
  failReveal = false
  server = await startTestServer({
    now: tickingClock(),
    canReveal: true,
    reveal: async (target) => {
      if (failReveal) throw new Error('explorer exploded')
      revealed.push(target)
    },
  })
})

afterEach(async () => {
  await server.close()
})

async function folderOf(projectId: string): Promise<string> {
  const list = await server.api('GET', '/api/projects')
  const projects = list.body.projects as { id: string; folder: string }[]
  const found = projects.find((entry) => entry.id === projectId)
  if (!found) throw new Error(`No summary for ${projectId}`)
  return found.folder
}

describe('POST /api/projects/:id/reveal', () => {
  it('reveals the server-resolved project folder', async () => {
    const project = await server.createProject('Reveal Project')
    const folder = await folderOf(project.id)

    const result = await server.api('POST', `/api/projects/${project.id}/reveal`, {})
    expect(result.statusCode).toBe(200)
    expect(result.body).toEqual({ ok: true })
    expect(revealed).toEqual([join(server.projectsDir, folder)])
  })

  it('reveals an export file relative to the project folder and rejects escapes', async () => {
    const project = await server.createProject('Reveal Export')
    const folder = await folderOf(project.id)
    const exportsDir = join(server.projectsDir, folder, 'exports')
    mkdirSync(exportsDir, { recursive: true })
    writeFileSync(join(exportsDir, 'cut.mp4'), 'fake')

    const away = await server.api('POST', '/api/projects/unknown/reveal', {})
    expect(away.statusCode).toBe(404)
    expect(away.body.error).toBe('project_not_found')

    const result = await server.api('POST', `/api/projects/${project.id}/reveal`, {
      relativePath: 'exports/cut.mp4',
    })
    expect(result.statusCode).toBe(200)
    expect(revealed[0]).toBe(join(server.projectsDir, folder, 'exports', 'cut.mp4'))

    const missing = await server.api('POST', `/api/projects/${project.id}/reveal`, {
      relativePath: 'exports/nope.mp4',
    })
    expect(missing.statusCode).toBe(404)
    expect(missing.body.error).toBe('not_found')

    const escapeAttempt = await server.api('POST', `/api/projects/${project.id}/reveal`, {
      relativePath: '../outside.txt',
    })
    expect(escapeAttempt.statusCode).toBe(403)
    expect(escapeAttempt.body.error).toBe('path_not_allowed')
    expect(revealed).toHaveLength(1)
  })

  it('reports reveal failures instead of returning ok', async () => {
    const project = await server.createProject('Reveal Fails')
    failReveal = true

    const projectReveal = await server.api('POST', `/api/projects/${project.id}/reveal`, {})
    expect(projectReveal.statusCode).toBe(500)
    expect(projectReveal.body.error).toBe('reveal_failed')
    expect(String(projectReveal.body.message)).toContain('Could not open that folder')

    const systemReveal = await server.api('POST', '/api/system/reveal', { path: '.' })
    expect(systemReveal.statusCode).toBe(500)
    expect(systemReveal.body.error).toBe('reveal_failed')
  })
})
