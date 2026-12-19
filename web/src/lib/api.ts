export interface HealthResponse {
  ok: true
  version: string
  ffmpeg: { available: boolean; version: string | null }
  ffprobe: { available: boolean; version: string | null }
}

const TOKEN_KEY = 'roughcut.token'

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

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = readToken()
  if (token) headers.set('x-roughcut-token', token)
  const response = await fetch(path, { ...init, headers })
  if (!response.ok) throw new Error(`API ${response.status}`)
  return (await response.json()) as T
}

export function getHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>('/api/health')
}
