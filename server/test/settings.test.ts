import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  appDataDir,
  defaultProjectsDir,
  defaultSettingsFile,
  resolveProjectsDir,
} from '../src/config'
import { DEFAULT_SETTINGS, openSettingsStore, parseSettings } from '../src/services/settingsStore'

let dir = ''

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'pincer-settings-'))
  return dir
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe('app data paths', () => {
  it('follows the OS convention for the config folder', () => {
    expect(
      appDataDir('win32', { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'C:\\Users\\me'),
    ).toBe(join('C:\\Users\\me\\AppData\\Roaming', 'Pincer'))
    expect(appDataDir('darwin', {}, '/Users/me')).toBe(
      join('/Users/me', 'Library', 'Application Support', 'Pincer'),
    )
    expect(appDataDir('linux', { XDG_CONFIG_HOME: '/home/me/.cfg' }, '/home/me')).toBe(
      join('/home/me/.cfg', 'pincer'),
    )
    expect(appDataDir('linux', {}, '/home/me')).toBe(join('/home/me', '.config', 'pincer'))
  })

  it('builds the default settings file and projects folder', () => {
    expect(defaultSettingsFile('linux', {}, '/home/me')).toBe(
      join('/home/me', '.config', 'pincer', 'config.json'),
    )
    expect(defaultProjectsDir('/home/me')).toBe(join('/home/me', 'Pincer'))
  })

  it('resolves the projects dir with explicit > env > settings > default order', () => {
    const home = '/home/me'
    expect(
      resolveProjectsDir({ explicit: '/x/explicit', env: '/x/env', settings: '/x/settings', home }),
    ).toBe('/x/explicit')
    expect(resolveProjectsDir({ env: '/x/env', settings: '/x/settings', home })).toBe('/x/env')
    expect(resolveProjectsDir({ settings: '/x/settings', home })).toBe('/x/settings')
    expect(resolveProjectsDir({ settings: '/x/settings', fallback: '/x/fallback', home })).toBe(
      '/x/settings',
    )
    expect(resolveProjectsDir({ env: '/x/env', fallback: '/x/fallback', home })).toBe('/x/env')
    expect(resolveProjectsDir({ fallback: '/x/fallback', home })).toBe('/x/fallback')
    expect(resolveProjectsDir({ home })).toBe(join(home, 'Pincer'))
  })
})

describe('parseSettings', () => {
  it('returns defaults for missing or garbage input', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('nope')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ previewQuality: 'ultra' })).toEqual(DEFAULT_SETTINGS)
  })

  it('merges partial valid objects over defaults', () => {
    expect(parseSettings({ previewQuality: 'full' })).toEqual({
      ...DEFAULT_SETTINGS,
      previewQuality: 'full',
    })
    expect(parseSettings({ lastOpenedProjectId: 'p_abc', projectsDir: '/cuts' })).toEqual({
      ...DEFAULT_SETTINGS,
      lastOpenedProjectId: 'p_abc',
      projectsDir: '/cuts',
    })
  })
})

describe('openSettingsStore', () => {
  it('starts from defaults when the file does not exist and persists updates atomically', async () => {
    const file = join(tempDir(), 'nested', 'config.json')
    const store = await openSettingsStore(file)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)

    const updated = await store.update({ previewQuality: 'full', lastOpenedProjectId: 'p_abc' })
    expect(updated).toEqual({
      ...DEFAULT_SETTINGS,
      previewQuality: 'full',
      lastOpenedProjectId: 'p_abc',
    })
    expect(existsSync(file)).toBe(true)
    expect(existsSync(`${file}.tmp`)).toBe(false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(updated)

    const reopened = await openSettingsStore(file)
    expect(reopened.get()).toEqual(updated)
  })

  it('persists export calibration samples and restores them on reopen', async () => {
    const file = join(tempDir(), 'config.json')
    const store = await openSettingsStore(file)
    const sample = {
      baseSecondsPerSecond: 0.42,
      mbPerSecond: 3.5,
      fast: false,
      durationSec: 10,
      elapsedSeconds: 5.2,
      sizeBytes: 35_000_000,
      effort: 1.105,
      updatedAt: '2026-12-25T10:00:00.000Z',
    }
    await store.update({ exportCalibration: { 'mp4-1080': sample } })
    expect(store.get().exportCalibration).toEqual({ 'mp4-1080': sample })
    const reopened = await openSettingsStore(file)
    expect(reopened.get().exportCalibration).toEqual({ 'mp4-1080': sample })
    expect(JSON.parse(readFileSync(file, 'utf8')).exportCalibration).toEqual({
      'mp4-1080': sample,
    })
  })

  it('falls back to defaults for corrupt files and repairs them on the next update', async () => {
    const file = join(tempDir(), 'config.json')
    writeFileSync(file, '{not json', 'utf8')
    const store = await openSettingsStore(file)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)

    await store.update({ projectsDir: 'D:/Cuts' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      ...DEFAULT_SETTINGS,
      projectsDir: 'D:/Cuts',
    })
  })

  it('serialises overlapping updates so neither patch is lost', async () => {
    const file = join(tempDir(), 'config.json')
    const store = await openSettingsStore(file)
    await Promise.all([
      store.update({ previewQuality: 'full' }),
      store.update({ lastOpenedProjectId: 'p_xyz' }),
      store.update({ projectsDir: 'D:/Cuts' }),
    ])
    expect(store.get()).toEqual({
      ...DEFAULT_SETTINGS,
      previewQuality: 'full',
      lastOpenedProjectId: 'p_xyz',
      projectsDir: 'D:/Cuts',
    })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(store.get())
  })
})
