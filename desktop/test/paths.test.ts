import { createServer } from 'node:net'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findFreePort } from '../src/net'
import { resolveDesktopPaths, resolvePortableLayout } from '../src/paths'

describe('desktop paths', () => {
  it('resolves packaged resources from process.resourcesPath', () => {
    const paths = resolveDesktopPaths({
      isPackaged: true,
      resourcesPath: 'C:/App/Resources',
      moduleDir: 'C:/App/Resources/app.asar/dist',
      platform: 'win32',
    })
    expect(paths.root).toBe('C:/App/Resources')
    expect(paths.web).toBe(join('C:/App/Resources', 'web'))
    expect(paths.ffmpeg).toBe(join('C:/App/Resources', 'bin', 'ffmpeg.exe'))
    expect(paths.ffprobe).toBe(join('C:/App/Resources', 'bin', 'ffprobe.exe'))
    expect(paths.font).toBe(join('C:/App/Resources', 'assets', 'fonts', 'onest-semibold.ttf'))
  })

  it('resolves local builds from desktop/staging next to dist', () => {
    const paths = resolveDesktopPaths({
      isPackaged: false,
      resourcesPath: 'ignored',
      moduleDir: '/repo/desktop/dist',
      platform: 'win32',
    })
    expect(paths.root).toBe(join('/repo/desktop', 'staging'))
    expect(paths.web).toBe(join(paths.root, 'web'))
  })
})

describe('portable layout', () => {
  it('keeps app data, settings and projects beside the portable exe', () => {
    const layout = resolvePortableLayout('D:/Apps/Pincer')
    expect(layout.root).toBe(join('D:/Apps/Pincer', 'PincerData'))
    expect(layout.userData).toBe(join(layout.root, 'AppData'))
    expect(layout.settingsFile).toBe(join(layout.root, 'config.json'))
    expect(layout.projectsDir).toBe(join(layout.root, 'Projects'))
  })
})

describe('findFreePort', () => {
  it('returns a loopback port that can be bound immediately', async () => {
    const port = await findFreePort()
    expect(Number.isInteger(port)).toBe(true)
    expect(port).toBeGreaterThan(0)
    const probe = createServer()
    await new Promise<void>((resolve, reject) => {
      probe.once('error', reject)
      probe.listen(port, '127.0.0.1', () => resolve())
    })
    await new Promise<void>((resolve) => probe.close(() => resolve()))
  })
})
