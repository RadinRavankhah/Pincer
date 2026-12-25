import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_VERSION } from '@pincer/shared'

export { APP_VERSION }

// Works both as native ESM (__dirname is absent) and as esbuild's CJS bundle (import.meta.url is empty).
const moduleDir =
  typeof __dirname === 'string' ? __dirname : dirname(fileURLToPath(import.meta.url))

export const DEV_HOST = '127.0.0.1'
export const DEV_PORT = 5178
export const DEV_TOKEN_FILE = join(moduleDir, '..', '..', '.pincer-dev-token')
export const WEB_DIST_DIR = join(moduleDir, '..', '..', 'web', 'dist')
/** Bundled Onest SemiBold TTF copied into a job dir as font.ttf for drawtext. */
export const FONT_FILE =
  process.env.PINCER_FONT_FILE?.trim() ||
  join(moduleDir, '..', 'assets', 'fonts', 'onest-semibold.ttf')

/** App-level config folder, per OS convention (DESIGN/BUILD_PLAN §5.1). */
export function appDataDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string {
  if (platform === 'win32') {
    const appData = env.APPDATA?.trim()
    return join(appData || join(home, 'AppData', 'Roaming'), 'Pincer')
  }
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Pincer')
  const xdg = env.XDG_CONFIG_HOME?.trim()
  return join(xdg || join(home, '.config'), 'pincer')
}

export function defaultSettingsFile(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string {
  return join(appDataDir(platform, env, home), 'config.json')
}

export function defaultProjectsDir(home = homedir()): string {
  return join(home, 'Pincer')
}

export interface ProjectsDirOptions {
  /** Test/CLI override; wins over everything. */
  explicit?: string | undefined
  /** `projectsDir` from the settings file. */
  settings?: string | null | undefined
  /** Defaults to process.env.PINCER_PROJECTS_DIR. */
  env?: string | undefined
  /** Lowest-priority platform default (e.g. portable PincerData/Projects). */
  fallback?: string | undefined
  home?: string
}

/** explicit > env > settings > fallback > ~/Pincer */
export function resolveProjectsDir(opts: ProjectsDirOptions = {}): string {
  const explicit = opts.explicit?.trim()
  if (explicit) return explicit
  const envDir = (opts.env ?? process.env.PINCER_PROJECTS_DIR)?.trim()
  if (envDir) return envDir
  const settingsDir = opts.settings?.trim()
  if (settingsDir) return settingsDir
  const fallbackDir = opts.fallback?.trim()
  if (fallbackDir) return fallbackDir
  return defaultProjectsDir(opts.home)
}
