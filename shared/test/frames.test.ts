import { describe, expect, it } from 'vitest'
import { frameSize, RATIO_IDS } from '../src/frames'

describe('frameSize', () => {
  it('matches 1080p frames for every ratio', () => {
    expect(frameSize('16:9', 1080)).toEqual({ width: 1920, height: 1080 })
    expect(frameSize('9:16', 1080)).toEqual({ width: 1080, height: 1920 })
    expect(frameSize('1:1', 1080)).toEqual({ width: 1080, height: 1080 })
    expect(frameSize('4:5', 1080)).toEqual({ width: 1080, height: 1350 })
  })

  it('matches 720p frames for every ratio', () => {
    expect(frameSize('16:9', 720)).toEqual({ width: 1280, height: 720 })
    expect(frameSize('9:16', 720)).toEqual({ width: 720, height: 1280 })
    expect(frameSize('1:1', 720)).toEqual({ width: 720, height: 720 })
    expect(frameSize('4:5', 720)).toEqual({ width: 720, height: 900 })
  })

  it('matches GIF frames at 480 short side and always keeps even dimensions', () => {
    expect(frameSize('16:9', 480)).toEqual({ width: 854, height: 480 })
    expect(frameSize('9:16', 480)).toEqual({ width: 480, height: 854 })
    expect(frameSize('1:1', 480)).toEqual({ width: 480, height: 480 })
    expect(frameSize('4:5', 480)).toEqual({ width: 480, height: 600 })
    for (const ratio of RATIO_IDS) {
      for (const side of [480, 720, 1080]) {
        const size = frameSize(ratio, side)
        expect(size.width % 2).toBe(0)
        expect(size.height % 2).toBe(0)
      }
    }
  })
})
