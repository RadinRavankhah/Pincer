import { describe, expect, it } from 'vitest'
import { clamp, fmtDur, fmtEst, fmtTC } from '../src/time'

describe('fmtTC', () => {
  it('formats zero', () => {
    expect(fmtTC(0)).toBe('00:00.00')
  })
  it('formats seconds with centiseconds', () => {
    expect(fmtTC(4.2)).toBe('00:04.20')
  })
  it('formats minutes', () => {
    expect(fmtTC(62.5)).toBe('01:02.50')
  })
  it('carries rounding into the next second', () => {
    expect(fmtTC(59.999)).toBe('01:00.00')
  })
  it('never goes negative', () => {
    expect(fmtTC(-3)).toBe('00:00.00')
  })
  it('handles longer than ten minutes', () => {
    expect(fmtTC(605.07)).toBe('10:05.07')
  })
})

describe('fmtDur', () => {
  it('uses one decimal under a minute', () => {
    expect(fmtDur(8.3)).toBe('8.3 s')
  })
  it('uses m:ss from a minute up', () => {
    expect(fmtDur(62)).toBe('1:02')
  })
  it('rounds up into m:ss', () => {
    expect(fmtDur(59.96)).toBe('1:00')
  })
})

describe('fmtEst', () => {
  it('shows seconds', () => {
    expect(fmtEst(45)).toBe('≈ 45 s')
  })
  it('never says zero', () => {
    expect(fmtEst(0.2)).toBe('≈ 1 s')
  })
  it('shows minutes and seconds', () => {
    expect(fmtEst(75)).toBe('≈ 1 min 15 s')
  })
})

describe('clamp', () => {
  it('clamps both ends and leaves the middle', () => {
    expect(clamp(5, 0, 1)).toBe(1)
    expect(clamp(-1, 0, 1)).toBe(0)
    expect(clamp(0.5, 0, 1)).toBe(0.5)
  })
})
