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

/** Data layout for the Windows portable build, kept beside the portable exe. */
export interface PortableLayout {
  readonly root: string
  readonly userData: string
  readonly settingsFile: string
  readonly projectsDir: string
}

/**
 * electron-builder's portable target sets PORTABLE_EXECUTABLE_DIR to the folder
 * containing the portable exe. Keep portable data self-contained there so it
 * never shares userData/settings/projects with an installed copy.
 */
export function resolvePortableLayout(portableDir: string): PortableLayout {
  const root = join(portableDir, 'PincerData')
  return {
    root,
    userData: join(root, 'AppData'),
    settingsFile: join(root, 'config.json'),
    projectsDir: join(root, 'Projects'),
  }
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
