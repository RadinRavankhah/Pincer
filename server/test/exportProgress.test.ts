import { describe, expect, it } from 'vitest'
import { createExportProgressParser } from '../src/services/exportProgress'

describe('createExportProgressParser', () => {
  it('emits normalized progress when a block ends', () => {
    const parser = createExportProgressParser(10)
    expect(parser.pushLine('frame=30')).toBeNull()
    expect(parser.pushLine('fps=60.5')).toBeNull()
    expect(parser.pushLine('out_time_us=2000000')).toBeNull()
    expect(parser.pushLine('speed=2.0x')).toBeNull()
    const progress = parser.pushLine('progress=continue')
    expect(progress).toEqual({
      pct: 20,
      frame: 30,
      fps: 60.5,
      speed: 2,
      etaSeconds: 4,
      outTime: 2,
    })
  })

  it('parses clock out_time and clamps at 100%', () => {
    const parser = createExportProgressParser(4)
    parser.pushLine('frame=240')
    parser.pushLine('out_time=00:00:05.500000')
    expect(parser.pushLine('progress=end')).toMatchObject({
      pct: 100,
      frame: 240,
      outTime: 5.5,
    })
  })

  it('keeps prior values when a block omits fields and ignores N/A speed/fps', () => {
    const parser = createExportProgressParser(8)
    parser.pushLine('frame=48')
    parser.pushLine('fps=24')
    parser.pushLine('out_time_ms=1000000')
    parser.pushLine('speed=1.5x')
    parser.pushLine('progress=continue')
    parser.pushLine('out_time_ms=2000000')
    parser.pushLine('speed=N/A')
    parser.pushLine('progress=continue')
    expect(parser.current()).toMatchObject({
      pct: 25,
      frame: 48,
      fps: 24,
      speed: 1.5,
      outTime: 2,
    })
  })
})
