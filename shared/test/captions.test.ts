import { describe, expect, it } from 'vitest'
import { buildCaptionsAss } from '../src/ffmpeg/captions'
import type { Captions } from '../src/project'

const cues: Captions['cues'] = [
  { start: 0.6, end: 3.6, text: 'We got to the coast just before sunset.' },
  { start: 3.79, end: 7.6, text: 'The light was doing that thing.' },
]

describe('buildCaptionsAss', () => {
  it('writes a 1080p ASS document with timestamps and dialogue lines', () => {
    const ass = buildCaptionsAss({ style: 'Clean', cues }, 1920, 1080)
    expect(ass).toContain('ScriptType: v4.00+')
    expect(ass).toContain('PlayResX: 1920')
    expect(ass).toContain('PlayResY: 1080')
    expect(ass).toContain('Style: Default,Onest,')
    expect(ass).toContain(
      'Dialogue: 0,0:00:00.60,0:00:03.60,Default,,0,0,0,,We got to the coast just before sunset.',
    )
    expect(ass).toContain(
      'Dialogue: 0,0:00:03.79,0:00:07.60,Default,,0,0,0,,The light was doing that thing.',
    )
    expect(ass.endsWith('\n')).toBe(true)
  })

  it('follows the frame when the canvas is vertical', () => {
    const ass = buildCaptionsAss({ style: 'Clean', cues }, 1080, 1920)
    expect(ass).toContain('PlayResX: 1080')
    expect(ass).toContain('PlayResY: 1920')
    const styleLine = ass.split('\n').find((line) => line.startsWith('Style: Default'))
    expect(styleLine).toBeDefined()
    expect(styleLine).toContain('Onest,86,')
  })

  it('styles Clean as outlined white, Bold as bold with a thicker outline', () => {
    const clean = buildCaptionsAss({ style: 'Clean', cues: [cues[0]!] }, 1920, 1080)
    const bold = buildCaptionsAss({ style: 'Bold', cues: [cues[0]!] }, 1920, 1080)
    const cleanStyle = clean.split('\n').find((line) => line.startsWith('Style: Default'))!
    const boldStyle = bold.split('\n').find((line) => line.startsWith('Style: Default'))!
    expect(cleanStyle).toContain('Onest,49,')
    expect(cleanStyle).toContain(',0,0,0,0,100,100,0,0,1,3,1,2,')
    expect(boldStyle).toContain(',-1,0,0,0,100,100,0,0,1,4,0,2,')
  })

  it('styles Tape as cobalt box fill and Box as a dark translucent box', () => {
    const tape = buildCaptionsAss({ style: 'Tape', cues: [cues[0]!] }, 1920, 1080)
    const box = buildCaptionsAss({ style: 'Box', cues: [cues[0]!] }, 1920, 1080)
    const tapeStyle = tape.split('\n').find((line) => line.startsWith('Style: Default'))!
    const boxStyle = box.split('\n').find((line) => line.startsWith('Style: Default'))!
    expect(tapeStyle).toContain('&H00FFFFFF,&H00FFFFFF,&H00DB4B2B,')
    expect(tapeStyle).toContain(',0,0,0,0,100,100,0,0,3,15,0,2,')
    expect(boxStyle).toContain('&H00FFFFFF,&H00FFFFFF,&H26000000,')
    expect(boxStyle).toContain(',0,0,0,0,100,100,0,0,3,13,0,2,')
  })

  it('escapes ass control characters and newlines in cue text', () => {
    const ass = buildCaptionsAss(
      { style: 'Clean', cues: [{ start: 0, end: 1, text: 'A {tag}\nline \\ two' }] },
      1920,
      1080,
    )
    expect(ass).toContain(',,A \\{tag\\}\\Nline \\\\ two')
    expect(ass).not.toContain('A {tag} line')
  })

  it('formats hours and centiseconds correctly', () => {
    const ass = buildCaptionsAss(
      { style: 'Clean', cues: [{ start: 3661.234, end: 3662.5, text: 'Late' }] },
      1920,
      1080,
    )
    expect(ass).toContain('Dialogue: 0,1:01:01.23,1:01:02.50,Default,,0,0,0,,Late')
  })
})
