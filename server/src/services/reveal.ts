import { type ChildProcess, spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { dirname, win32 } from 'node:path'

export interface RevealInvocation {
  command: string
  args: string[]
  /** Windows: pass args verbatim so Explorer receives exactly `/select,"<path>"`. */
  verbatim: boolean
}

/** Linux needs a desktop session for xdg-open to do anything useful. */
export function platformCanReveal(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (platform === 'win32' || platform === 'darwin') return true
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY || env.XDG_CURRENT_DESKTOP)
}

/** Pure invocation builder so tests can lock the exact Explorer argument shape. */
export function revealInvocation(
  target: string,
  isDirectory: boolean,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): RevealInvocation {
  if (platform === 'win32') {
    const systemRoot = env.SystemRoot?.trim() || env.WINDIR?.trim() || 'C:\\Windows'
    const explorer = win32.join(systemRoot, 'explorer.exe')
    if (isDirectory) return { command: explorer, args: [target], verbatim: false }
    return { command: explorer, args: [`/select,"${target}"`], verbatim: true }
  }
  if (platform === 'darwin') {
    return { command: 'open', args: isDirectory ? [target] : ['-R', target], verbatim: false }
  }
  return { command: 'xdg-open', args: [isDirectory ? target : dirname(target)], verbatim: false }
}

/**
 * Opens Explorer / Finder / the Linux file manager with the target visible.
 * Resolves once the process spawned; rejects if it could not start, so routes can
 * report a real failure instead of silently claiming success.
 */
export function revealInFileManager(target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let isDirectory = false
    try {
      isDirectory = statSync(target).isDirectory()
    } catch {
      isDirectory = false
    }
    const invocation = revealInvocation(target, isDirectory)
    let child: ChildProcess
    try {
      child = spawn(invocation.command, invocation.args, {
        stdio: 'ignore',
        detached: true,
        windowsHide: false,
        windowsVerbatimArguments: invocation.verbatim,
      })
    } catch (error) {
      reject(error)
      return
    }
    let settled = false
    child.once('error', (error) => {
      if (settled) return
      settled = true
      reject(error)
    })
    child.once('spawn', () => {
      if (settled) return
      settled = true
      child.unref()
      resolve()
    })
  })
}
