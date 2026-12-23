import { describe, expect, it } from 'vitest'
import { fitCuesToCut, parseCaptionFile } from '../src/lib/captions'

describe('parseCaptionFile', () => {
  it('parses a standard SRT with multiline text and inline tags', () => {
    const cues = parseCaptionFile(`1
00:00:01,000 --> 00:00:02,500
Hello <i>world</i>

2
00:00:03,000 --> 00:00:04,000
Line one
Line two`)
    expect(cues).toEqual([
      { start: 1, end: 2.5, text: 'Hello world' },
      { start: 3, end: 4, text: 'Line one Line two' },
    ])
  })

  it('parses WebVTT with a header, NOTE blocks, identifiers and cue settings', () => {
    const cues = parseCaptionFile(`\uFEFFWEBVTT

NOTE this is a comment

cue-one
00:01.000 --> 00:02.000 align:start line:90%
First & <b>bold</b>

00:00:02.000 --> 00:00:04.000
Second`)
    expect(cues).toEqual([
      { start: 1, end: 2, text: 'First & bold' },
      { start: 2, end: 4, text: 'Second' },
    ])
  })

  it('returns an empty list for files without cues', () => {
    expect(parseCaptionFile('not a caption file')).toEqual([])
    expect(parseCaptionFile('')).toEqual([])
  })
})

describe('fitCuesToCut', () => {
  it('clamps to the cut, drops cues outside it and resolves overlaps', () => {
    const cues = [
      { start: 2, end: 8, text: 'Long tail' },
      { start: 0, end: 2, text: 'First' },
      { start: 1, end: 3, text: 'Overlaps' },
      { start: 5, end: 6, text: 'After the cut' },
    ]
    const fitted = fitCuesToCut(cues, 5)
    expect(fitted).toEqual([
      { start: 0, end: 2, text: 'First' },
      { start: 2, end: 3, text: 'Overlaps' },
      { start: 3, end: 5, text: 'Long tail' },
    ])
  })

  it('drops empty text and zero-length cues', () => {
    expect(
      fitCuesToCut(
        [
          { start: 1, end: 1, text: 'Zero' },
          { start: 0, end: 1, text: '   ' },
          { start: 0, end: 1, text: 'Kept' },
        ],
        4,
      ),
    ).toEqual([{ start: 0, end: 1, text: 'Kept' }])
  })
})
