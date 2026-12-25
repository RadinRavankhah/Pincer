import type { Asset, ExportCalibration, ExportPresetId, Project } from '@pincer/shared'

export interface HealthResponse {
  ok: true
  version: string
  ffmpeg: { available: boolean; version: string | null }
  ffprobe: { available: boolean; version: string | null }
}

export interface SystemConfig {
  lastOpenedProjectId: string | null
  previewQuality: 'draft' | 'full'
  projectsDir: string | null
  exportCalibration: ExportCalibration
}

export interface SystemResponse {
  projectsDir: string
  platform: string
  canReveal: boolean
  config: SystemConfig
}

export interface ProjectSummary {
  id: string
  name: string
  folder: string
  updatedAt: string
  shotCount: number
  duration: number
}

export type AssetMediaKind = 'file' | 'proxy' | 'sprite' | 'waveform'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const TOKEN_KEY = 'pincer.token'

/** In production the app is opened with ?token=…; keep it for the session and strip it from the URL. */
export function readToken(): string {
  try {
    const url = new URL(window.location.href)
    const fromQuery = url.searchParams.get('token')
    if (fromQuery) {
      sessionStorage.setItem(TOKEN_KEY, fromQuery)
      url.searchParams.delete('token')
      window.history.replaceState(null, '', url)
      return fromQuery
    }
    return sessionStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

async function errorFromResponse(response: Response): Promise<ApiError> {
  let payload: Record<string, unknown> = {}
  try {
    const body: unknown = await response.json()
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      payload = body as Record<string, unknown>
    }
  } catch {
    payload = {}
  }
  const code = typeof payload.error === 'string' ? payload.error : 'request_failed'
  const message =
    typeof payload.message === 'string'
      ? payload.message
      : `The server answered ${response.status}.`
  return new ApiError(response.status, code, message, payload)
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = readToken()
  if (token) headers.set('x-pincer-token', token)
  const response = await fetch(path, { ...init, headers })
  if (!response.ok) throw await errorFromResponse(response)
  const text = await response.text()
  if (!text) return null as T
  return JSON.parse(text) as T
}

function jsonBody(method: string, body: unknown): RequestInit {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
}

export function getHealth(): Promise<HealthResponse> {
  return apiFetch('/api/health')
}

export function getSystem(): Promise<SystemResponse> {
  return apiFetch('/api/system')
}

export function updateSettings(patch: {
  lastOpenedProjectId?: string | null
  previewQuality?: 'draft' | 'full'
}): Promise<{ config: SystemConfig }> {
  return apiFetch('/api/system/settings', jsonBody('PUT', patch))
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const result = await apiFetch<{ projects: ProjectSummary[] }>('/api/projects')
  return result.projects
}

export function createProject(name?: string): Promise<Project> {
  return apiFetch('/api/projects', jsonBody('POST', name ? { name } : {}))
}

export function getProject(id: string): Promise<Project> {
  return apiFetch(`/api/projects/${encodeURIComponent(id)}`)
}

export function saveProject(
  id: string,
  rev: number,
  project: Project,
): Promise<{ rev: number; updatedAt: string }> {
  return apiFetch(`/api/projects/${encodeURIComponent(id)}`, jsonBody('PUT', { rev, project }))
}

export async function deleteProject(id: string): Promise<void> {
  await apiFetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function revealPath(path: string): Promise<void> {
  await apiFetch('/api/system/reveal', jsonBody('POST', { path }))
}

/** Reveals the project folder itself, or a path relative to it (e.g. `exports/cut.mp4`). */
export async function revealProjectPath(projectId: string, relativePath?: string): Promise<void> {
  await apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/reveal`,
    jsonBody('POST', relativePath ? { relativePath } : {}),
  )
}

export async function uploadAsset(
  projectId: string,
  file: File,
): Promise<{ asset: Asset; rev: number }> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiFetch(`/api/projects/${encodeURIComponent(projectId)}/assets`, {
    method: 'POST',
    body: form,
  })
}

export async function deleteAsset(projectId: string, assetId: string): Promise<{ rev: number }> {
  return apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
    { method: 'DELETE' },
  )
}

/** Returns null while the waveform is still building (202); throws on real errors. */
export async function getWaveformPeaks(
  projectId: string,
  assetId: string,
): Promise<number[] | null> {
  const result = await apiFetch<{ peaks?: unknown }>(
    `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/waveform`,
  )
  return Array.isArray(result?.peaks) ? (result.peaks as number[]) : null
}

/** Media URLs are loaded by <img>/<video> tags, which cannot send the token header. */
export function mediaUrl(projectId: string, assetId: string, kind: AssetMediaKind): string {
  const token = readToken()
  const base = `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/${kind}`
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
}

export interface ExportProgressInfo {
  pct: number
  frame: number
  fps: number
  speed: number
  etaSeconds: number
  outTime: number
}

export type ExportStreamEvent =
  | ({ type: 'progress' } & ExportProgressInfo)
  | { type: 'log'; line: string }
  | { type: 'done'; file: string; sizeBytes: number; duration: number }
  | { type: 'error'; message: string; tail: string }
  | { type: 'cancelled' }

export interface ExportStatusResponse {
  jobId: string
  projectId: string
  presetId: ExportPresetId
  state: 'running' | 'done' | 'failed' | 'cancelled'
  progress: ExportProgressInfo | null
  createdAt: string
  finishedAt: string | null
  file?: string
  sizeBytes?: number
  duration?: number
  error?: string
  tail?: string
}

export function startExportJob(
  projectId: string,
  presetId: ExportPresetId,
): Promise<{ jobId: string }> {
  return apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/exports`,
    jsonBody('POST', { presetId }),
  )
}

export function getExportStatus(projectId: string, jobId: string): Promise<ExportStatusResponse> {
  return apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/exports/${encodeURIComponent(jobId)}`,
  )
}

export function cancelExportJob(
  projectId: string,
  jobId: string,
): Promise<{ ok: boolean; state: string }> {
  return apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/exports/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST' },
  )
}

/** EventSource cannot send the auth header; the SSE route accepts ?token= only. */
export function exportEventsUrl(projectId: string, jobId: string): string {
  const token = readToken()
  const base = `/api/projects/${encodeURIComponent(projectId)}/exports/${encodeURIComponent(jobId)}/events`
  return token ? `${base}?token=${encodeURIComponent(token)}` : base
}
