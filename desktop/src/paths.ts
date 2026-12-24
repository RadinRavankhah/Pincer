import { join } from 'node:path'

export interface DesktopPaths {
  /** Folder that holds web, bin, assets and licenses. */
  readonly root: string
  /** Built Vite app served by Fastify. */
  readonly web: string
  readonly ffmpeg: string
  readonly ffprobe: string
  readonly font: string
  readonly licenses: string
}

export interface DesktopPathOptions {
  isPackaged: boolean
  resourcesPath: string
  /** Folder containing the compiled main.cjs. */
  moduleDir: string
  platform?: NodeJS.Platform
}

/** Resources live in process.resourcesPath when installed; desktop/staging during local runs. */
export function resolveDesktopPaths(options: DesktopPathOptions): DesktopPaths {
  const platform = options.platform ?? process.platform
  const root = options.isPackaged ? options.resourcesPath : join(options.moduleDir, '..', 'staging')
  const executable = platform === 'win32' ? '.exe' : ''
  return {
    root,
    web: join(root, 'web'),
    ffmpeg: join(root, 'bin', `ffmpeg${executable}`),
    ffprobe: join(root, 'bin', `ffprobe${executable}`),
    font: join(root, 'assets', 'fonts', 'onest-semibold.ttf'),
    licenses: join(root, 'licenses'),
  }
}
