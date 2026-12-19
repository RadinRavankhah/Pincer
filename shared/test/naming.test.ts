import { expect, it } from 'vitest'
import { outputName, slugify } from '../src/naming'

it('slugifies a title', () => {
  expect(slugify('My Trip: Day 1!')).toBe('my-trip-day-1')
})

it('strips diacritics', () => {
  expect(slugify('Café — sunset')).toBe('cafe-sunset')
})

it('falls back when empty', () => {
  expect(slugify('   ')).toBe('untitled-cut')
})

it('caps length without a trailing dash', () => {
  const slug = slugify('a'.repeat(80))
  expect(slug.length).toBeLessThanOrEqual(40)
  expect(slug.endsWith('-')).toBe(false)
})

it('builds output file names from the project name and extension', () => {
  expect(outputName('My Trip', 'mp4')).toBe('my-trip.mp4')
})
