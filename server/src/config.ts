import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_VERSION } from '@roughcut/shared'

export { APP_VERSION }

export const DEV_HOST = '127.0.0.1'
export const DEV_PORT = 5178
export const DEV_TOKEN_FILE = fileURLToPath(new URL('../../.roughcut-dev-token', import.meta.url))
export const WEB_DIST_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url))
/** Bundled Onest SemiBold TTF copied into a job dir as font.ttf for drawtext. */
export const FONT_FILE =
  process.env.ROUGHTCUT_FONT_FILE?.trim() ||
  fileURLToPath(new URL('../assets/fonts/onest-semibold.ttf', import.meta.url))

/** App-level config folder, per OS convention (DESIGN/BUILD_PLAN §5.1). */
export function appDataDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string {
  if (platform === 'win32') {
    const appData = env.APPDATA?.trim()
    return join(appData || join(home, 'AppData', 'Roaming'), 'Roughcut')
  }
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Roughcut')
  const xdg = env.XDG_CONFIG_HOME?.trim()
  return join(xdg || join(home, '.config'), 'roughcut')
}

export function defaultSettingsFile(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string {
  return join(appDataDir(platform, env, home), 'config.json')
}

export function defaultProjectsDir(home = homedir()): string {
  return join(home, 'Roughcut')
}

export interface ProjectsDirOptions {
  /** Test/CLI override; wins over everything. */
  explicit?: string | undefined
  /** `projectsDir` from the settings file. */
  settings?: string | null | undefined
  /** Defaults to process.env.ROUGHCUT_PROJECTS_DIR. */
  env?: string | undefined
  home?: string
}

/** explicit > env > settings > ~/Roughcut */
export function resolveProjectsDir(opts: ProjectsDirOptions = {}): string {
  const explicit = opts.explicit?.trim()
  if (explicit) return explicit
  const envDir = (opts.env ?? process.env.ROUGHCUT_PROJECTS_DIR)?.trim()
  if (envDir) return envDir
  const settingsDir = opts.settings?.trim()
  if (settingsDir) return settingsDir
  return defaultProjectsDir(opts.home)
}
