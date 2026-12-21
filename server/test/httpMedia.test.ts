import { describe, expect, it } from 'vitest'
import { mimeForFile, parseRangeHeader } from '../src/services/httpMedia'

describe('parseRangeHeader', () => {
  it('returns null when there is no range header', () => {
    expect(parseRangeHeader(undefined, 100)).toBeNull()
    expect(parseRangeHeader('', 100)).toBeNull()
  })

  it('parses closed, open-ended and suffix ranges', () => {
    expect(parseRangeHeader('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
    expect(parseRangeHeader('bytes=10-', 100)).toEqual({ start: 10, end: 99 })
    expect(parseRangeHeader('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRangeHeader('bytes=0-0', 100)).toEqual({ start: 0, end: 0 })
  })

  it('clamps the end to the file size', () => {
    expect(parseRangeHeader('bytes=90-500', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRangeHeader('bytes=-500', 100)).toEqual({ start: 0, end: 99 })
  })

  it('rejects unsatisfiable, malformed and multi-part ranges', () => {
    expect(parseRangeHeader('bytes=100-', 100)).toBe('invalid')
    expect(parseRangeHeader('bytes=5-2', 100)).toBe('invalid')
    expect(parseRangeHeader('bytes=-0', 100)).toBe('invalid')
    expect(parseRangeHeader('bytes=-', 100)).toBe('invalid')
    expect(parseRangeHeader('bytes=0-1,4-5', 100)).toBe('invalid')
    expect(parseRangeHeader('items=0-1', 100)).toBe('invalid')
    expect(parseRangeHeader('bytes=abc-def', 100)).toBe('invalid')
    expect(parseRangeHeader('bytes=0-1', 0)).toBe('invalid')
  })
})

describe('mimeForFile', () => {
  it('maps media extensions and falls back to octet-stream', () => {
    expect(mimeForFile('/x/clip.MP4')).toBe('video/mp4')
    expect(mimeForFile('a.mov')).toBe('video/quicktime')
    expect(mimeForFile('music.mp3')).toBe('audio/mpeg')
    expect(mimeForFile('music.m4a')).toBe('audio/mp4')
    expect(mimeForFile('still.png')).toBe('image/png')
    expect(mimeForFile('sprite.jpg')).toBe('image/jpeg')
    expect(mimeForFile('weird.xyz')).toBe('application/octet-stream')
    expect(mimeForFile('no-extension')).toBe('application/octet-stream')
  })
})
