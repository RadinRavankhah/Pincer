import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Project } from '@roughcut/shared'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { type CreateAppOptions, createApp } from '../../src/app'

export const TEST_TOKEN = 'a'.repeat(64)
export const TEST_PORT = 5178
export const TEST_HOST = `127.0.0.1:${TEST_PORT}`

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { host: TEST_HOST, 'x-roughcut-token': TEST_TOKEN, ...extra }
}

const FAST_PROBE = async () => ({
  ffmpeg: { available: true, version: '9.0.2' },
  ffprobe: { available: true, version: '9.0.2' },
})

export interface ApiResult {
  statusCode: number
  body: Record<string, unknown>
  raw: string
  headers: Record<string, unknown>
}

export interface TestServer {
  app: FastifyInstance
  root: string
  projectsDir: string
  settingsFile: string
  close(): Promise<void>
  api(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
    headers?: Record<string, string>,
  ): Promise<ApiResult>
  inject(options: InjectOptions): Promise<ApiResult>
  createProject(name?: string): Promise<Project>
}

/** Ticking clock for deterministic createdAt/updatedAt ordering. */
export function tickingClock(start = '2026-12-20T10:00:00.000Z'): () => string {
  let ms = Date.parse(start)
  return () => {
    const value = new Date(ms).toISOString()
    ms += 1000
    return value
  }
}

export async function startTestServer(
  overrides: Partial<CreateAppOptions> = {},
): Promise<TestServer> {
  const root = mkdtempSync(join(tmpdir(), 'roughcut-srv-'))
  const projectsDir = overrides.projectsDir ?? join(root, 'projects')
  const settingsFile = overrides.settingsFile ?? join(root, 'config', 'config.json')
  const app = await createApp({
    token: TEST_TOKEN,
    port: TEST_PORT,
    probe: FAST_PROBE,
    ...overrides,
    projectsDir,
    settingsFile,
  })

  async function inject(options: InjectOptions): Promise<ApiResult> {
    const response = await app.inject({
      ...options,
      headers: { ...authHeaders(), ...(options.headers ?? {}) },
    })
    let body: Record<string, unknown> = {}
    try {
      const parsed = response.json()
      if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>
    } catch {
      body = {}
    }
    return {
      statusCode: response.statusCode,
      body,
      raw: response.body,
      headers: response.headers as Record<string, unknown>,
    }
  }

  function api(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
    headers?: Record<string, string>,
  ): Promise<ApiResult> {
    return inject({
      method,
      url,
      ...(payload !== undefined ? { payload: payload as InjectOptions['payload'] } : {}),
      ...(headers ? { headers } : {}),
    })
  }

  async function createProject(name?: string): Promise<Project> {
    const result = await api('POST', '/api/projects', name === undefined ? undefined : { name })
    if (result.statusCode !== 201) {
      throw new Error(`createProject failed: ${result.statusCode} ${result.raw}`)
    }
    return result.body as unknown as Project
  }

  return {
    app,
    root,
    projectsDir,
    settingsFile,
    api,
    inject,
    createProject,
    async close() {
      await app.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}
