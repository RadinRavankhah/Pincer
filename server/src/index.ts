import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { createApp } from './app'
import { APP_VERSION, DEV_HOST, DEV_PORT, DEV_TOKEN_FILE, WEB_DIST_DIR } from './config'

const PROD = process.argv.includes('--prod')
const NO_OPEN = process.argv.includes('--no-open')
const TOKEN_RE = /^[a-f0-9]{64}$/

/** Dev token is stable across restarts so a running Vite proxy never goes stale. */
function devToken(): string {
  if (existsSync(DEV_TOKEN_FILE)) {
    const existing = readFileSync(DEV_TOKEN_FILE, 'utf8').trim()
    if (TOKEN_RE.test(existing)) return existing
  }
  const token = randomBytes(32).toString('hex')
  writeFileSync(DEV_TOKEN_FILE, `${token}\n`, 'utf8')
  return token
}

function canListen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, host, () => {
      probe.close(() => resolve(true))
    })
  })
}

async function pickPort(host: string, preferred: number): Promise<number> {
  for (let port = preferred; port < preferred + 20; port += 1) {
    if (await canListen(host, port)) return port
  }
  throw new Error(`No free port in ${preferred}–${preferred + 19}`)
}

function openBrowser(url: string): void {
  try {
    const isWin = process.platform === 'win32'
    const command = isWin ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open'
    const args = isWin ? ['/c', 'start', '', url] : [url]
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true })
    child.on('error', () => undefined)
    child.unref()
  } catch {
    // Opening the browser is best-effort only.
  }
}

async function main(): Promise<void> {
  const envPort = Number(process.env.ROUGHCUT_PORT)
  const preferred = Number.isInteger(envPort) && envPort > 0 ? envPort : DEV_PORT
  const port = await pickPort(DEV_HOST, preferred)
  const token = PROD ? randomBytes(32).toString('hex') : devToken()
  const staticDir = PROD && existsSync(WEB_DIST_DIR) ? WEB_DIST_DIR : undefined
  if (PROD && !staticDir) {
    console.warn('[roughcut] web/dist missing — run `pnpm build` first (serving the API only).')
  }

  const app = await createApp({ token, port, ...(staticDir ? { staticDir } : {}) })
  await app.listen({ host: DEV_HOST, port })
  console.log(
    `[roughcut] server v${APP_VERSION} on http://${DEV_HOST}:${port} (${PROD ? 'prod' : 'dev'})`,
  )

  if (PROD) {
    const url = `http://${DEV_HOST}:${port}/?token=${token}`
    console.log(`[roughcut] open: ${url}`)
    if (!NO_OPEN) openBrowser(url)
  } else {
    console.log('[roughcut] dev token ready in .roughcut-dev-token (start Vite with `pnpm dev`)')
  }

  const shutdown = async () => {
    try {
      await app.close()
    } finally {
      process.exit(0)
    }
  }
  process.once('SIGINT', () => void shutdown())
  process.once('SIGTERM', () => void shutdown())
}

main().catch((error: unknown) => {
  console.error('[roughcut] failed to start:', error)
  process.exitCode = 1
})
