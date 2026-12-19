import { describe, expect, it } from 'vitest'
import { LOOK_PRESETS, lookChanged, lookCssFilter, makeLook, presetMatches } from '../src/looks'

describe('look presets', () => {
  it('has the nine named presets starting with Original', () => {
    expect(LOOK_PRESETS.map((preset) => preset.name)).toEqual([
      'Original',
      'Warm film',
      'Golden hour',
      'Cool',
      'Faded',
      'B&W',
      'Vivid',
      'Night',
      'Soft',
    ])
  })

  it('makeLook returns a fresh copy each time', () => {
    const a = makeLook('Golden hour')
    const b = makeLook('Golden hour')
    expect(a).toEqual(b)
    expect(a).not.toBe(b)
    a.exposure = 0.3
    expect(b.exposure).toBe(0.08)
  })

  it('throws on an unknown preset', () => {
    expect(() => makeLook('Nope')).toThrow(/Unknown look/)
  })

  it('presetMatches recognises presets and returns Custom otherwise', () => {
    expect(presetMatches(makeLook('B&W'))).toBe('B&W')
    expect(presetMatches({ ...makeLook('B&W'), exposure: 0.2 })).toBe('Custom')
  })

  it('lookChanged is false only for Original values', () => {
    expect(lookChanged(makeLook('Original'))).toBe(false)
    expect(lookChanged(makeLook('Vivid'))).toBe(true)
  })
})

describe('lookCssFilter', () => {
  it('is none for Original', () => {
    expect(lookCssFilter(makeLook('Original'))).toBe('none')
  })

  it('matches the Golden hour preview parity spec', () => {
    expect(lookCssFilter(makeLook('Golden hour'))).toBe(
      'brightness(1.08) contrast(1.06) saturate(1.12) sepia(0.24) hue-rotate(-3.6deg)',
    )
  })

  it('desaturates B&W completely', () => {
    expect(lookCssFilter(makeLook('B&W'))).toBe('brightness(1.02) contrast(1.12) saturate(0)')
  })

  it('rotates hue the other way for cool looks', () => {
    expect(lookCssFilter(makeLook('Cool'))).toBe('contrast(1.04) saturate(1.02) hue-rotate(4.2deg)')
  })
})
