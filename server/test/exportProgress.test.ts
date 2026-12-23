import { describe, expect, it } from 'vitest'
import { createExportProgressParser } from '../src/services/exportProgress'

describe('createExportProgressParser', () => {
  it('uses frame ÷ output fps for video even when ffmpeg out_time jumps', () => {
    const parser = createExportProgressParser(3.9, 30)
    parser.pushLine('frame=9')
    parser.pushLine('fps=8.74')
    parser.pushLine('out_time_us=3852688')
    parser.pushLine('speed=3.74x')
    expect(parser.pushLine('progress=continue')).toMatchObject({
      pct: 7,
      frame: 9,
      speed: 3.74,
      outTime: 0.3,
    })
    parser.pushLine('frame=73')
    parser.pushLine('fps=46.98')
    parser.pushLine('out_time_us=N/A')
    parser.pushLine('out_time=N/A')
    parser.pushLine('speed=N/A')
    expect(parser.pushLine('progress=continue')).toMatchObject({
      pct: 62,
      frame: 73,
      outTime: 2.433,
      speed: 3.74,
    })
    parser.pushLine('frame=117')
    parser.pushLine('out_time_us=3900000')
    parser.pushLine('speed=2.17x')
    expect(parser.pushLine('progress=end')).toMatchObject({
      pct: 100,
      frame: 117,
      outTime: 3.9,
    })
  })

  it('uses ffmpeg out_time for audio exports (outputFps = 0)', () => {
    const parser = createExportProgressParser(10, 0)
    expect(parser.pushLine('frame=30')).toBeNull()
    parser.pushLine('fps=60.5')
    parser.pushLine('out_time_us=2000000')
    parser.pushLine('speed=2.0x')
    expect(parser.pushLine('progress=continue')).toEqual({
      pct: 20,
      frame: 30,
      fps: 60.5,
      speed: 2,
      etaSeconds: 4,
      outTime: 2,
    })
  })

  it('parses clock out_time and clamps at 100% for audio', () => {
    const parser = createExportProgressParser(4, 0)
    parser.pushLine('out_time=00:00:05.500000')
    expect(parser.pushLine('progress=end')).toMatchObject({
      pct: 100,
      outTime: 4,
    })
  })

  it('keeps prior values when a block omits fields and ignores N/A speed/fps', () => {
    const parser = createExportProgressParser(8, 0)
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
