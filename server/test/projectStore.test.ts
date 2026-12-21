import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../src/errors'
import { createProjectStore, type ProjectStore } from '../src/services/projectStore'

let dir = ''

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'roughcut-store-'))
  return dir
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

function fixedClock(start = '2026-12-20T10:00:00.000Z') {
  let ms = Date.parse(start)
  return () => {
    const value = new Date(ms).toISOString()
    ms += 1000
    return value
  }
}

async function expectApiError(promise: Promise<unknown>, status: number, code: string) {
  let caught: unknown
  try {
    await promise
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(ApiError)
  expect((caught as ApiError).statusCode).toBe(status)
  expect((caught as ApiError).code).toBe(code)
  return caught as ApiError
}

describe('project store — create, get, list, remove', () => {
  it('creates a valid project folder with media, exports and cache folders', async () => {
    const projectsDir = join(tempDir(), 'nested', 'Roughcut')
    const store = createProjectStore({ projectsDir, now: fixedClock() })
    const project = await store.create({ name: 'My Trip: Day 1' })

    expect(project.id).toMatch(/^p_[a-z0-9]{10}$/)
    expect(project.name).toBe('My Trip: Day 1')
    expect(project.rev).toBe(0)
    expect(project.shots).toEqual([])
    expect(project.createdAt).toBe('2026-12-20T10:00:00.000Z')

    const folders = (await import('node:fs')).readdirSync(projectsDir)
    expect(folders).toHaveLength(1)
    expect(folders[0]).toMatch(/^my-trip-day-1-[a-z0-9]+$/)
    const projectDir = join(projectsDir, folders[0]!)
    expect(existsSync(join(projectDir, 'project.json'))).toBe(true)
    expect(existsSync(join(projectDir, 'media'))).toBe(true)
    expect(existsSync(join(projectDir, 'exports'))).toBe(true)
    expect(existsSync(join(projectDir, '.cache'))).toBe(true)

    const onDisk = JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8'))
    expect(onDisk).toEqual(project)
    expect(existsSync(join(projectDir, 'project.json.tmp'))).toBe(false)
  })

  it('defaults the name to Untitled cut', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const project = await store.create()
    expect(project.name).toBe('Untitled cut')
  })

  it('lists summaries newest first and skips broken folders', async () => {
    const projectsDir = tempDir()
    const store = createProjectStore({ projectsDir, now: fixedClock() })
    expect(await store.list()).toEqual([])

    const first = await store.create({ name: 'First cut' })
    const second = await store.create({ name: 'Second cut' })

    mkdirSync(join(projectsDir, 'not-a-project'), { recursive: true })
    writeFileSync(join(projectsDir, 'not-a-project', 'project.json'), '{broken', 'utf8')

    const list = await store.list()
    expect(list.map((p) => p.id)).toEqual([second.id, first.id])
    expect(list[0]).toMatchObject({
      id: second.id,
      name: 'Second cut',
      shotCount: 0,
      duration: 0,
    })
  })

  it('gets projects by id and rejects missing or unsafe ids', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'A cut' })
    expect((await store.get(created.id)).id).toBe(created.id)

    await expectApiError(store.get('p_missing0000'), 404, 'project_not_found')
    await expectApiError(store.get('../escape'), 400, 'invalid_id')
  })

  it('removes the whole project folder', async () => {
    const projectsDir = tempDir()
    const store = createProjectStore({ projectsDir, now: fixedClock() })
    const project = await store.create({ name: 'Doomed' })
    const paths = await store.paths(project.id)
    expect(existsSync(paths.dir)).toBe(true)

    await store.remove(project.id)
    expect(existsSync(paths.dir)).toBe(false)
    await expectApiError(store.get(project.id), 404, 'project_not_found')
    await expectApiError(store.remove(project.id), 404, 'project_not_found')
  })
})

describe('project store — save with rev checks', () => {
  it('bumps rev and updatedAt and persists changes', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    const doc = await store.get(created.id)
    doc.name = 'Renamed cut'
    doc.export.presetId = 'mp4-720'

    const result = await store.save(created.id, { rev: 0, project: doc })
    expect(result).toEqual({ rev: 1, updatedAt: '2026-12-20T10:00:01.000Z' })

    const reloaded = await store.get(created.id)
    expect(reloaded.rev).toBe(1)
    expect(reloaded.name).toBe('Renamed cut')
    expect(reloaded.export.presetId).toBe('mp4-720')
    expect(reloaded.createdAt).toBe(created.createdAt)
  })

  it('rejects a stale rev with 409 and returns the current doc', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    const doc = await store.get(created.id)
    await store.save(created.id, { rev: 0, project: doc })

    const stale = await store.get(created.id)
    stale.name = 'Should not land'
    const error = await expectApiError(
      store.save(created.id, { rev: 0, project: stale }),
      409,
      'rev_conflict',
    )
    expect((error.details as { project: { name: string; rev: number } }).project.name).toBe('Cut')
    expect((error.details as { project: { rev: number } }).project.rev).toBe(1)
    expect((await store.get(created.id)).name).toBe('Cut')
  })

  it('keeps server-owned fields under server control', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    const doc = (await store.get(created.id)) as unknown as Record<string, unknown>
    doc.createdAt = '1999-01-01T00:00:00.000Z'
    doc.rev = 99
    doc.updatedAt = '1999-01-01T00:00:00.000Z'
    const saved = await store.save(created.id, { rev: 0, project: doc })
    expect(saved.rev).toBe(1)
    const reloaded = await store.get(created.id)
    expect(reloaded.createdAt).toBe(created.createdAt)
    expect(reloaded.updatedAt).toBe(saved.updatedAt)
    expect(reloaded.rev).toBe(1)
  })

  it('rejects id mismatches and schema violations without touching the file', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    const doc = await store.get(created.id)

    const wrongId = { ...doc, id: 'p_other00000' }
    await expectApiError(store.save(created.id, { rev: 0, project: wrongId }), 400, 'id_mismatch')

    const broken = { ...doc, shots: [{ id: 's_1', assetId: 'a_missing' }] }
    const error = await expectApiError(
      store.save(created.id, { rev: 0, project: broken }),
      400,
      'invalid_project',
    )
    expect(Array.isArray((error.details as { issues: unknown[] }).issues)).toBe(true)

    const after = await store.get(created.id)
    expect(after.rev).toBe(0)
  })

  it('serialises concurrent saves so only one wins a rev race', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Race' })
    const a = await store.get(created.id)
    const b = await store.get(created.id)
    a.name = 'From A'
    b.name = 'From B'
    const results = await Promise.allSettled([
      store.save(created.id, { rev: 0, project: a }),
      store.save(created.id, { rev: 0, project: b }),
    ])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(((rejected[0] as PromiseRejectedResult).reason as ApiError).statusCode).toBe(409)
    expect((await store.get(created.id)).rev).toBe(1)
  })
})

describe('project store — server-side mutation', () => {
  it('mutates under the lock, bumps rev, and returns the new document', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    const result = await store.mutate(created.id, (project) => {
      project.name = 'Mutated'
    })
    expect(result.rev).toBe(1)
    expect(result.project.name).toBe('Mutated')
    expect(result.updatedAt).toBe('2026-12-20T10:00:01.000Z')
    expect((await store.get(created.id)).name).toBe('Mutated')
  })

  it('rolls back in memory when the mutator or validator throws', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    await expectApiError(
      store.mutate(created.id, (project) => {
        project.name = ''
      }),
      400,
      'invalid_project',
    )
    const after = await store.get(created.id)
    expect(after.name).toBe('Cut')
    expect(after.rev).toBe(0)
  })

  it('exposes confined paths for a project', async () => {
    const projectsDir = tempDir()
    const store: ProjectStore = createProjectStore({ projectsDir, now: fixedClock() })
    const created = await store.create({ name: 'Paths' })
    const paths = await store.paths(created.id)
    expect(paths.dir.startsWith(projectsDir)).toBe(true)
    expect(paths.projectFile).toBe(join(paths.dir, 'project.json'))
    expect(paths.mediaDir).toBe(join(paths.dir, 'media'))
    expect(paths.exportsDir).toBe(join(paths.dir, 'exports'))
    expect(paths.cacheDir).toBe(join(paths.dir, '.cache'))
  })
})

describe('project store — no-op mutation', () => {
  it('skips the write and the rev bump when the mutator returns false', async () => {
    const store = createProjectStore({ projectsDir: tempDir(), now: fixedClock() })
    const created = await store.create({ name: 'Cut' })
    const result = await store.mutate(created.id, () => false)
    expect(result.rev).toBe(0)
    expect(result.project.name).toBe('Cut')
    expect((await store.get(created.id)).rev).toBe(0)
  })
})
