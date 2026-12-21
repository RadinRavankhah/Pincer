import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { dirname } from 'node:path'

/** Linux needs a desktop session for xdg-open to do anything useful. */
export function platformCanReveal(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (platform === 'win32' || platform === 'darwin') return true
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY || env.XDG_CURRENT_DESKTOP)
}

/** Opens Explorer / Finder / the Linux file manager with the target selected. Best-effort. */
export function revealInFileManager(target: string): void {
  let isDir = false
  try {
    isDir = statSync(target).isDirectory()
  } catch {
    isDir = false
  }

  let command = 'xdg-open'
  let args: string[] = [isDir ? target : dirname(target)]

  if (process.platform === 'win32') {
    command = 'explorer.exe'
    args = isDir ? [target] : [`/select,${target}`]
  } else if (process.platform === 'darwin') {
    command = 'open'
    args = isDir ? [target] : ['-R', target]
  }

  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true })
    child.on('error', () => undefined)
    child.unref()
  } catch {
    // Revealing is a convenience; failures never break the API call.
  }
}
