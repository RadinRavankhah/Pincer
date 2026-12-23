import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startTestServer, type TestServer } from './helpers/server'

let server: TestServer

beforeEach(async () => {
  server = await startTestServer()
})

afterEach(async () => {
  await server.close()
})

describe('exports routes', () => {
  it('validates request bodies and returns 404 for unknown projects/jobs', async () => {
    const project = await server.createProject('Route export')
    const badPreset = await server.api('POST', `/api/projects/${project.id}/exports`, {
      presetId: 'not-a-preset',
    })
    expect(badPreset.statusCode).toBe(400)
    expect(badPreset.body.error).toBe('invalid_body')

    const empty = await server.api('POST', `/api/projects/${project.id}/exports`, {
      presetId: 'mp4-1080',
    })
    expect(empty.statusCode).toBe(400)
    expect(empty.body.error).toBe('empty_project')

    const missingProject = await server.api('POST', '/api/projects/p_missing000/exports', {
      presetId: 'mp4-1080',
    })
    expect(missingProject.statusCode).toBe(404)
    expect(missingProject.body.error).toBe('project_not_found')

    const missingJob = await server.api('GET', `/api/projects/${project.id}/exports/e_missing`)
    expect(missingJob.statusCode).toBe(404)
    expect(missingJob.body.error).toBe('export_not_found')

    const missingStream = await server.api(
      'GET',
      `/api/projects/${project.id}/exports/e_missing/events`,
    )
    expect(missingStream.statusCode).toBe(404)
    expect(missingStream.body.error).toBe('export_not_found')

    const missingCancel = await server.api(
      'POST',
      `/api/projects/${project.id}/exports/e_missing/cancel`,
    )
    expect(missingCancel.statusCode).toBe(404)
    expect(missingCancel.body.error).toBe('export_not_found')
  })
})
