import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const tokenFile = fileURLToPath(new URL('../.roughcut-dev-token', import.meta.url))
const isWin = process.platform === 'win32'
const children = []

function run(command) {
  const child = spawn(command, {
    cwd: root,
    stdio: 'inherit',
    shell: true,
    detached: !isWin,
    env: process.env,
  })
  children.push(child)
  return child
}

function killTree(child) {
  if (!child.pid || child.exitCode !== null) return
  if (isWin) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
  }
}

let stopping = false
function shutdown(code) {
  if (stopping) return
  stopping = true
  for (const child of children) killTree(child)
  process.exit(code)
}

const server = run('pnpm exec tsx watch server/src/index.ts')

let ready = false
const startedAt = Date.now()
while (!ready && Date.now() - startedAt < 15000) {
  await new Promise((resolve) => setTimeout(resolve, 150))
  ready = existsSync(tokenFile) && /^[a-f0-9]{64}$/.test(readFileSync(tokenFile, 'utf8').trim())
}
if (!ready) {
  console.error('[dev] server did not write .roughcut-dev-token within 15 s')
  shutdown(1)
}

console.log('[dev] server ready — starting Vite on http://localhost:5173')
const vite = run('pnpm exec vite --config web/vite.config.ts')

server.on('exit', (code) => {
  if (!stopping) {
    console.error(`[dev] server exited (${code ?? 'signal'})`)
    shutdown(code ?? 1)
  }
})
vite.on('exit', (code) => {
  if (!stopping) {
    console.error(`[dev] vite exited (${code ?? 'signal'})`)
    shutdown(code ?? 1)
  }
})
process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
