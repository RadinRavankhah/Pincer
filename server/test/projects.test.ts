import type { Project } from '@roughcut/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { authHeaders, startTestServer, type TestServer, tickingClock } from './helpers/server'

let server: TestServer

beforeEach(async () => {
  server = await startTestServer({ now: tickingClock() })
})

afterEach(async () => {
  await server.close()
})

function asProject(body: Record<string, unknown>): Project {
  return body as unknown as Project
}

describe('projects routes', () => {
  it('creates, lists, reads, updates and deletes projects', async () => {
    const empty = await server.api('GET', '/api/projects')
    expect(empty.statusCode).toBe(200)
    expect(empty.body).toEqual({ projects: [] })

    const created = await server.api('POST', '/api/projects', { name: 'Beach day' })
    expect(created.statusCode).toBe(201)
    const project = asProject(created.body)
    expect(project.id).toMatch(/^p_[a-z0-9]{10}$/)
    expect(project.name).toBe('Beach day')
    expect(project.rev).toBe(0)

    const untitled = await server.api('POST', '/api/projects')
    expect(untitled.statusCode).toBe(201)
    expect(asProject(untitled.body).name).toBe('Untitled cut')

    const list = await server.api('GET', '/api/projects')
    expect(list.statusCode).toBe(200)
    const projects = list.body.projects as Array<Record<string, unknown>>
    expect(projects.map((p) => p.id)).toEqual([asProject(untitled.body).id, project.id])
    expect(projects[1]).toMatchObject({
      id: project.id,
      name: 'Beach day',
      shotCount: 0,
      duration: 0,
    })
    expect(projects[1]?.folder).toMatch(/^beach-day-/)

    const read = await server.api('GET', `/api/projects/${project.id}`)
    expect(read.statusCode).toBe(200)
    expect(asProject(read.body).id).toBe(project.id)

    const doc = asProject(read.body)
    doc.name = 'Beach day — final'
    const saved = await server.api('PUT', `/api/projects/${project.id}`, { rev: 0, project: doc })
    expect(saved.statusCode).toBe(200)
    expect(saved.body).toMatchObject({ rev: 1 })
    expect(typeof saved.body.updatedAt).toBe('string')

    const after = await server.api('GET', `/api/projects/${project.id}`)
    expect(asProject(after.body).name).toBe('Beach day — final')
    expect(asProject(after.body).rev).toBe(1)

    const removed = await server.api('DELETE', `/api/projects/${project.id}`)
    expect(removed.statusCode).toBe(200)
    expect(removed.body).toEqual({ ok: true })

    const gone = await server.api('GET', `/api/projects/${project.id}`)
    expect(gone.statusCode).toBe(404)
    expect(gone.body.error).toBe('project_not_found')
  })

  it('returns 409 with the current doc when a save carries a stale rev', async () => {
    const project = await server.createProject('Conflict')
    const first = asProject((await server.api('GET', `/api/projects/${project.id}`)).body)
    first.name = 'First save'
    expect(
      (await server.api('PUT', `/api/projects/${project.id}`, { rev: 0, project: first }))
        .statusCode,
    ).toBe(200)

    const stale = { ...first, name: 'Second save (stale)' }
    const conflict = await server.api('PUT', `/api/projects/${project.id}`, {
      rev: 0,
      project: stale,
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.body.error).toBe('rev_conflict')
    const current = conflict.body.project as unknown as Project
    expect(current.name).toBe('First save')
    expect(current.rev).toBe(1)
  })

  it('maps unknown ids, bad bodies and invalid documents to plain error codes', async () => {
    const missing = await server.api('GET', '/api/projects/p_missing000')
    expect(missing.statusCode).toBe(404)
    expect(missing.body.error).toBe('project_not_found')

    expect((await server.api('DELETE', '/api/projects/p_missing000')).statusCode).toBe(404)

    const arrayBody = await server.api('POST', '/api/projects', [1, 2, 3])
    expect(arrayBody.statusCode).toBe(400)
    expect(arrayBody.body.error).toBe('invalid_body')

    const badName = await server.api('POST', '/api/projects', { name: 42 })
    expect(badName.statusCode).toBe(400)
    expect(badName.body.error).toBe('invalid_body')

    const tooLong = await server.api('POST', '/api/projects', { name: 'x'.repeat(81) })
    expect(tooLong.statusCode).toBe(400)

    const project = await server.createProject('Errors')
    const badRev = await server.api('PUT', `/api/projects/${project.id}`, { rev: 'zero', project })
    expect(badRev.statusCode).toBe(400)
    expect(badRev.body.error).toBe('invalid_body')

    const doc = asProject((await server.api('GET', `/api/projects/${project.id}`)).body)
    const wrongId = await server.api('PUT', `/api/projects/${project.id}`, {
      rev: 0,
      project: { ...doc, id: 'p_other00000' },
    })
    expect(wrongId.statusCode).toBe(400)
    expect(wrongId.body.error).toBe('id_mismatch')

    const invalid = await server.api('PUT', `/api/projects/${project.id}`, {
      rev: 0,
      project: { ...doc, export: { presetId: 'not-a-preset' } },
    })
    expect(invalid.statusCode).toBe(400)
    expect(invalid.body.error).toBe('invalid_project')
    expect(Array.isArray(invalid.body.issues)).toBe(true)
  })

  it('keeps the token and origin guard on project routes', async () => {
    const noToken = await server.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { host: authHeaders().host },
    })
    expect(noToken.statusCode).toBe(401)
    expect(noToken.json()).toEqual({ error: 'unauthorized' })

    const foreign = await server.app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { ...authHeaders(), origin: 'https://evil.example' },
    })
    expect(foreign.statusCode).toBe(403)
    expect(foreign.json()).toEqual({ error: 'origin_not_allowed' })

    const queryToken = await server.app.inject({
      method: 'GET',
      url: `/api/projects?token=${authHeaders()['x-roughcut-token']}`,
      headers: { host: authHeaders().host },
    })
    expect(queryToken.statusCode).toBe(401)
  })

  it('answers unknown api routes with a json 404', async () => {
    const unknown = await server.api('GET', '/api/nope')
    expect(unknown.statusCode).toBe(404)
    expect(unknown.body).toEqual({ error: 'not_found' })
  })
})
