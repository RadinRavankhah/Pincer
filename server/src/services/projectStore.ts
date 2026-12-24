import { type Dirent, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  createEmptyProject,
  layout,
  newId,
  type Project,
  ProjectSchema,
  safeParseProject,
  slugify,
} from '@pincer/shared'
import type { ZodError } from 'zod'
import { badRequest, conflict, notFound } from '../errors'
import { renameWithRetry } from '../fsAtomic'
import { assertSafeId } from '../paths'

export interface ProjectSummary {
  id: string
  name: string
  /** Folder name inside `projectsDir` (used for reveal + status path). */
  folder: string
  updatedAt: string
  shotCount: number
  /** Timeline length in seconds (layout total). */
  duration: number
}

export interface ProjectPaths {
  dir: string
  projectFile: string
  mediaDir: string
  exportsDir: string
  cacheDir: string
}

export interface SaveProjectInput {
  rev: number
  project: unknown
}

export interface SaveResult {
  rev: number
  updatedAt: string
}

export interface MutateResult {
  project: Project
  rev: number
  updatedAt: string
}

export interface ProjectStoreOptions {
  projectsDir: string
  /** Injectable clock for deterministic tests. */
  now?: () => string
}

export interface ProjectStore {
  readonly projectsDir: string
  list(): Promise<ProjectSummary[]>
  create(input?: { name?: string }): Promise<Project>
  get(id: string): Promise<Project>
  save(id: string, input: SaveProjectInput): Promise<SaveResult>
  remove(id: string): Promise<void>
  /** Read-modify-write with the server's own lock; bumps rev, validates, persists. */
  mutate(id: string, fn: (project: Project) => unknown | Promise<unknown>): Promise<MutateResult>
  paths(id: string): Promise<ProjectPaths>
}

export function projectPathsFor(dir: string): ProjectPaths {
  return {
    dir,
    projectFile: join(dir, 'project.json'),
    mediaDir: join(dir, 'media'),
    exportsDir: join(dir, 'exports'),
    cacheDir: join(dir, '.cache'),
  }
}

function invalidProject(error: ZodError) {
  return badRequest('invalid_project', 'The project failed validation.', {
    issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  })
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.tmp`
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await renameWithRetry(tmp, file)
}

export function createProjectStore(options: ProjectStoreOptions): ProjectStore {
  const projectsDir = options.projectsDir
  const now = options.now ?? (() => new Date().toISOString())
  const locks = new Map<string, Promise<unknown>>()

  function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = locks.get(key) ?? Promise.resolve()
    const run = previous.then(fn, fn)
    locks.set(
      key,
      run.then(
        () => undefined,
        () => undefined,
      ),
    )
    return run
  }

  async function readProjectAt(dir: string): Promise<Project> {
    const text = await readFile(join(dir, 'project.json'), 'utf8').catch(() => null)
    if (text === null) throw notFound('project_not_found', 'Project not found.')
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw notFound('project_not_found', 'Project not found.')
    }
    const parsed = safeParseProject(raw)
    if (!parsed.success) throw notFound('project_not_found', 'Project not found.')
    return parsed.data
  }

  async function findDir(id: string): Promise<string | null> {
    assertSafeId(id, 'project id')
    let entries: Dirent[] = []
    try {
      entries = await readdir(projectsDir, { withFileTypes: true })
    } catch {
      return null
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const dir = join(projectsDir, entry.name)
      const text = await readFile(join(dir, 'project.json'), 'utf8').catch(() => null)
      if (text === null) continue
      try {
        const parsed = JSON.parse(text) as { id?: unknown }
        if (parsed.id === id) return dir
      } catch {
        // A broken project.json never blocks lookups of the others.
      }
    }
    return null
  }

  async function requireDir(id: string): Promise<string> {
    const dir = await findDir(id)
    if (dir === null) throw notFound('project_not_found', 'Project not found.')
    return dir
  }

  async function create(input: { name?: string } = {}): Promise<Project> {
    const name = (input.name ?? 'Untitled cut').trim() || 'Untitled cut'
    if (name.length > 80) {
      throw badRequest('invalid_name', 'Project names are limited to 80 characters.')
    }
    const id = newId('p')
    const baseFolder = `${slugify(name)}-${id.slice(2)}`
    await mkdir(projectsDir, { recursive: true })
    let folder = baseFolder
    let suffix = 2
    while (existsSync(join(projectsDir, folder))) {
      folder = `${baseFolder}-${suffix}`
      suffix += 1
    }
    const dir = join(projectsDir, folder)
    await mkdir(join(dir, 'media'), { recursive: true })
    await mkdir(join(dir, 'exports'), { recursive: true })
    await mkdir(join(dir, '.cache'), { recursive: true })

    const project = createEmptyProject({ id, name, now: now() })
    await writeJsonAtomic(join(dir, 'project.json'), project)
    return project
  }

  async function list(): Promise<ProjectSummary[]> {
    let entries: Dirent[] = []
    try {
      entries = await readdir(projectsDir, { withFileTypes: true })
    } catch {
      return []
    }
    const summaries: ProjectSummary[] = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const text = await readFile(join(projectsDir, entry.name, 'project.json'), 'utf8').catch(
        () => null,
      )
      if (text === null) continue
      let raw: unknown
      try {
        raw = JSON.parse(text)
      } catch {
        continue
      }
      const parsed = safeParseProject(raw)
      if (!parsed.success) continue
      const project = parsed.data
      summaries.push({
        id: project.id,
        name: project.name,
        folder: entry.name,
        updatedAt: project.updatedAt,
        shotCount: project.shots.length,
        duration: layout(project).total,
      })
    }
    summaries.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    return summaries
  }

  async function get(id: string): Promise<Project> {
    const dir = await requireDir(id)
    return readProjectAt(dir)
  }

  async function save(id: string, input: SaveProjectInput): Promise<SaveResult> {
    assertSafeId(id, 'project id')
    if (typeof input !== 'object' || input === null) {
      throw badRequest('invalid_body', 'Expected { rev, project }.')
    }
    if (typeof input.rev !== 'number' || !Number.isInteger(input.rev) || input.rev < 0) {
      throw badRequest('invalid_body', 'rev must be a non-negative integer.')
    }
    if (
      typeof input.project !== 'object' ||
      input.project === null ||
      Array.isArray(input.project)
    ) {
      throw badRequest('invalid_body', 'project must be an object.')
    }

    return withLock(id, async () => {
      const dir = await requireDir(id)
      const current = await readProjectAt(dir)
      if (input.rev !== current.rev) {
        throw conflict('rev_conflict', 'The project changed on disk.', { project: current })
      }
      const incoming = input.project as Record<string, unknown>
      if (incoming.id !== id) {
        throw badRequest('id_mismatch', 'The project id cannot be changed.')
      }
      const updatedAt = now()
      const candidate = {
        ...incoming,
        version: 2,
        id: current.id,
        rev: current.rev + 1,
        createdAt: current.createdAt,
        updatedAt,
      }
      const parsed = ProjectSchema.safeParse(candidate)
      if (!parsed.success) throw invalidProject(parsed.error)
      await writeJsonAtomic(join(dir, 'project.json'), parsed.data)
      return { rev: parsed.data.rev, updatedAt }
    })
  }

  async function mutate(
    id: string,
    fn: (project: Project) => unknown | Promise<unknown>,
  ): Promise<MutateResult> {
    assertSafeId(id, 'project id')
    return withLock(id, async () => {
      const dir = await requireDir(id)
      const current = await readProjectAt(dir)
      const draft = structuredClone(current)
      const outcome = await fn(draft)
      if (outcome === false) {
        return { project: current, rev: current.rev, updatedAt: current.updatedAt }
      }
      const updatedAt = now()
      const candidate = {
        ...draft,
        id: current.id,
        rev: current.rev + 1,
        createdAt: current.createdAt,
        updatedAt,
      }
      const parsed = ProjectSchema.safeParse(candidate)
      if (!parsed.success) throw invalidProject(parsed.error)
      await writeJsonAtomic(join(dir, 'project.json'), parsed.data)
      return { project: parsed.data, rev: parsed.data.rev, updatedAt }
    })
  }

  async function remove(id: string): Promise<void> {
    assertSafeId(id, 'project id')
    return withLock(id, async () => {
      const dir = await requireDir(id)
      await rm(dir, { recursive: true, force: true })
    })
  }

  async function paths(id: string): Promise<ProjectPaths> {
    return projectPathsFor(await requireDir(id))
  }

  return { projectsDir, list, create, get, save, remove, mutate, paths }
}
