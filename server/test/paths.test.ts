import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/errors'
import {
  assertInside,
  assertSafeId,
  isInside,
  isSafeId,
  sanitizeFileName,
  uniqueFileName,
} from '../src/paths'

const ROOT = 'C:/Users/demo/Roughcut'

describe('isInside / assertInside', () => {
  it('accepts children and the folder itself', () => {
    expect(isInside(ROOT, `${ROOT}/untitled-cut-abc/media/a.mp4`)).toBe(true)
    expect(isInside(ROOT, ROOT)).toBe(true)
    expect(assertInside(ROOT, 'untitled-cut-abc/exports/out.mp4')).toBe(
      resolve(ROOT, 'untitled-cut-abc/exports/out.mp4'),
    )
  })

  it('rejects siblings that only share a string prefix', () => {
    expect(isInside(ROOT, 'C:/Users/demo/Roughcut-evil/x.mp4')).toBe(false)
  })

  it('rejects traversal and absolute paths elsewhere', () => {
    expect(isInside(ROOT, `${ROOT}/../outside.txt`)).toBe(false)
    expect(isInside(ROOT, 'C:/Windows/System32/cmd.exe')).toBe(false)
    expect(isInside(ROOT, '../../etc/passwd')).toBe(false)
  })

  it('throws a 403 ApiError when a path escapes', () => {
    let caught: unknown
    try {
      assertInside(ROOT, '../outside.txt', 'reveal path')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).statusCode).toBe(403)
    expect((caught as ApiError).code).toBe('path_not_allowed')
  })
})

describe('isSafeId / assertSafeId', () => {
  it('accepts project and asset ids', () => {
    expect(isSafeId('p_8f3k2m')).toBe(true)
    expect(isSafeId('a-1_b')).toBe(true)
    expect(assertSafeId('s_1')).toBe('s_1')
  })

  it('rejects traversal, separators, spaces, empty strings and overlong ids', () => {
    for (const id of ['', '..', '../x', 'a/b', 'a\\b', 'a b', '-lead', 'x'.repeat(65)]) {
      expect(isSafeId(id)).toBe(false)
    }
    expect(() => assertSafeId('..')).toThrow(ApiError)
  })
})

describe('sanitizeFileName', () => {
  it('keeps plain names and strips directories from either separator style', () => {
    expect(sanitizeFileName('coastline.mp4')).toBe('coastline.mp4')
    expect(sanitizeFileName('C:\\Users\\me\\My Clip.MP4')).toBe('My Clip.MP4')
    expect(sanitizeFileName('../../evil.mp4')).toBe('evil.mp4')
  })

  it('replaces illegal characters and control chars', () => {
    expect(sanitizeFileName('a<b>c:d"e|f?g*h.mp4')).toBe('a_b_c_d_e_f_g_h.mp4')
    expect(sanitizeFileName('bad\u0000name\n.mp4')).toBe('badname.mp4')
  })

  it('strips leading dots, falls back to clip, and avoids Windows device names', () => {
    expect(sanitizeFileName('...hidden.mp4')).toBe('hidden.mp4')
    expect(sanitizeFileName('   ')).toBe('clip')
    expect(sanitizeFileName('CON')).toBe('clip_CON')
    expect(sanitizeFileName('lpt1.mp4')).toBe('clip_lpt1.mp4')
  })

  it('caps the length while keeping the extension', () => {
    const long = `${'a'.repeat(300)}.mp4`
    const result = sanitizeFileName(long)
    expect(result.length).toBeLessThanOrEqual(120)
    expect(result.endsWith('.mp4')).toBe(true)
  })
})

describe('uniqueFileName', () => {
  it('returns the name unchanged when free and suffixes on collision', () => {
    const existing = new Set(['coastline.mp4', 'coastline-2.mp4'])
    expect(uniqueFileName('clip.mp4', (name) => existing.has(name))).toBe('clip.mp4')
    expect(uniqueFileName('coastline.mp4', (name) => existing.has(name))).toBe('coastline-3.mp4')
    expect(uniqueFileName('a.tar.gz', (name) => name === 'a.tar.gz')).toBe('a.tar-2.gz')
  })
})
