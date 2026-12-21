import { slugify } from '@roughcut/shared'

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(digits)} ${units[unit]}`
}

/** 14.2 → "0:14" (rounded down to whole seconds). */
export function fmtMinSec(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const mins = Math.floor(safe / 60)
  const secs = Math.floor(safe % 60)
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function fmtDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const day = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return `${day}, ${time}`
}

/** C:\Users\me\Roughcut → ~\Roughcut (display only; never used for API calls). */
export function prettyPath(path: string): string {
  return path
    .replace(/^[A-Za-z]:\\Users\\[^\\]+/u, '~')
    .replace(/^\/home\/[^/]+/u, '~')
    .replace(/^\/Users\/[^/]+/u, '~')
}

/** Joins a folder onto a path with the separator that path already uses (display only). */
export function joinDisplayPath(dir: string, child: string | null): string {
  const trimmed = dir.replace(/[\\/]+$/u, '')
  if (!child) return trimmed
  const sep = trimmed.includes('\\') ? '\\' : '/'
  return `${trimmed}${sep}${child}`
}

export function folderDisplayName(folder: string | null, projectName: string): string {
  return folder ?? slugify(projectName)
}

export function signedPct(value: number): string {
  const n = Math.round(value * 100)
  return `${n > 0 ? '+' : ''}${n}%`
}
