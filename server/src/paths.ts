import { extname, isAbsolute, relative, resolve } from 'node:path'
import { ApiError, badRequest } from './errors'

/** True when `candidate` resolves to `parent` itself or something inside it. */
export function isInside(parent: string, candidate: string): boolean {
  const resolvedParent = resolve(parent)
  const resolvedCandidate = resolve(candidate)
  if (resolvedCandidate === resolvedParent) return true
  const rel = relative(resolvedParent, resolvedCandidate)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Resolves a path relative to `parent` (absolute candidates are kept) and refuses anything
 * that would leave the folder. Every user-supplied path goes through this.
 */
export function assertInside(parent: string, candidate: string, label = 'path'): string {
  const resolved = resolve(parent, candidate)
  if (!isInside(parent, resolved)) {
    throw new ApiError(403, 'path_not_allowed', `${label} is outside the allowed folder.`)
  }
  return resolved
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export function isSafeId(id: string): boolean {
  return SAFE_ID.test(id)
}

export function assertSafeId(id: string, label = 'id'): string {
  if (!isSafeId(id)) throw badRequest('invalid_id', `Invalid ${label}.`)
  return id
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters from upload names is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g
const ILLEGAL_FILENAME = /[<>:"/\\|?*]/g
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const MAX_FILENAME = 120

/**
 * Makes an uploaded filename safe for `media/`: strips directories, control and reserved
 * characters, leading dots, Windows device names, and caps the length keeping the extension.
 */
export function sanitizeFileName(input: string): string {
  const base = input.replace(/\\/g, '/').split('/').pop() ?? ''
  let name = base.replace(CONTROL_CHARS, '').replace(ILLEGAL_FILENAME, '_').trim()
  name = name.replace(/^\.+/, '').replace(/[. ]+$/g, '')
  if (!name) name = 'clip'

  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  if (WINDOWS_DEVICE.test(ext.length > 0 ? stem : name)) {
    name = `clip_${name}`
  }

  if (name.length > MAX_FILENAME) {
    const longExt = extname(name)
    const keepExt = longExt.length > 0 && longExt.length <= 12
    const cutExt = keepExt ? longExt : ''
    const cutStem = name.slice(0, 120 - cutExt.length)
    name = `${cutStem}${cutExt}`.replace(/[. ]+$/g, '')
  }
  return name
}

/** `clip.mp4` → `clip.mp4` if free, else `clip-2.mp4`, `clip-3.mp4`… */
export function uniqueFileName(name: string, exists: (candidate: string) => boolean): string {
  if (!exists(name)) return name
  const ext = extname(name)
  const base = ext.length > 0 ? name.slice(0, name.length - ext.length) : name
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${base}-${n}${ext}`
    if (!exists(candidate)) return candidate
  }
  throw new Error(`Could not find a free file name for ${name}`)
}

/** `/x/a_1.mp4` → `/x/a_1.part.mp4` (keeps the extension so ffmpeg still knows the format). */
export function partFilePath(finalPath: string): string {
  const match = /\.[A-Za-z0-9]+$/.exec(finalPath)
  if (!match) return `${finalPath}.part`
  return `${finalPath.slice(0, finalPath.length - match[0].length)}.part${match[0]}`
}
