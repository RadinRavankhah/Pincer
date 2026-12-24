import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const isWin = process.platform === 'win32'
const ffmpeg = process.env.FFMPEG_PATH?.trim() || 'ffmpeg'
const ffprobe = process.env.FFPROBE_PATH?.trim() || 'ffprobe'
const tempRoot = mkdtempSync(join(tmpdir(), 'pincer-e2e-'))
const fixturesDir = join(tempRoot, 'fixtures')
const projectsDir = join(tempRoot, 'projects')
const appdataDir = join(tempRoot, 'appdata')
const configDir = join(tempRoot, 'config')
const keepTemp = process.env.E2E_KEEP_TMP === '1'

function browserPath() {
  const candidates = [
    process.env.E2E_BROWSER_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  return candidates.find((candidate) => existsSync(candidate)) ?? ''
}

function generateFixtures() {
  mkdirSync(fixturesDir, { recursive: true })
  const run = (args, label) => {
    const result = spawnSync(ffmpeg, args, { encoding: 'utf8' })
    if (result.status !== 0) {
      console.error(result.stderr?.slice(-1200))
      throw new Error(`Could not generate fixture ${label}`)
    }
  }
  const video = (name, pattern, frequency, duration) =>
    run(
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `${pattern}=size=640x360:rate=30:duration=${duration}`,
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${frequency}:sample_rate=48000:duration=${duration}`,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-g',
        '30',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-shortest',
        join(fixturesDir, name),
      ],
      name,
    )
  video('sample-a.mp4', 'testsrc2', 440, 3)
  video('sample-b.mp4', 'testsrc', 660, 2)
  writeFileSync(
    join(fixturesDir, 'captions.srt'),
    '1\n00:00:00,000 --> 00:00:02,000\nFirst caption line\n\n2\n00:00:03,000 --> 00:00:05,000\nSecond caption line\n',
    'utf8',
  )
  run(
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x4f8a8b:s=640x360:rate=30',
      '-frames:v',
      '1',
      join(fixturesDir, 'still.png'),
    ],
    'still.png',
  )
  run(
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:sample_rate=48000:duration=4',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      join(fixturesDir, 'music.m4a'),
    ],
    'music.m4a',
  )
}

function killTree(child) {
  if (!child.pid) return
  if (isWin) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    try {
      child.kill('SIGTERM')
    } catch {
      // already gone
    }
  }
}

async function waitForServer(child) {
  let output = ''
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Server did not print its token URL in 25 s.\n${output}`))
    }, 25_000)
    const onChunk = (chunk) => {
      output += chunk.toString()
      const match = /\[pincer\] open: (http:\/\/127\.0\.0\.1:(\d+)\/\?token=([a-f0-9]{64}))/.exec(
        output,
      )
      if (!match) return
      clearTimeout(timer)
      resolve({ url: match[1], port: match[2], token: match[3] })
    }
    child.stdout?.on('data', onChunk)
    child.stderr?.on('data', onChunk)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Server exited before it was ready (${code ?? 'signal'}).\n${output}`))
    })
  })
}

async function main() {
  const browser = browserPath()
  if (!browser) {
    throw new Error('No Chrome/Edge browser found. Set E2E_BROWSER_PATH to a Chromium executable.')
  }
  console.log('[e2e] building production web app…')
  const build = spawnSync('pnpm', ['build'], { cwd: root, stdio: 'inherit', shell: isWin })
  if (build.status !== 0) throw new Error('Production build failed.')

  console.log('[e2e] generating fixtures with ffmpeg…')
  generateFixtures()
  mkdirSync(projectsDir, { recursive: true })
  mkdirSync(appdataDir, { recursive: true })
  mkdirSync(configDir, { recursive: true })

  console.log('[e2e] starting isolated production server…')
  const server = spawn('pnpm', ['exec', 'tsx', 'server/src/index.ts', '--prod', '--no-open'], {
    cwd: root,
    shell: isWin,
    detached: !isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PINCER_PROJECTS_DIR: projectsDir,
      PINCER_PORT: '5191',
      APPDATA: appdataDir,
      XDG_CONFIG_HOME: configDir,
      FFMPEG_PATH: ffmpeg,
      FFPROBE_PATH: ffprobe,
    },
  })

  let exitCode = 1
  try {
    const serverInfo = await waitForServer(server)
    console.log(`[e2e] server ready on 127.0.0.1:${serverInfo.port} (isolated projects dir)`)
    const grep = process.env.E2E_GREP?.trim()
    const args = ['exec', 'playwright', 'test', '--config', 'scripts/playwright.config.mjs']
    if (grep) args.push('--grep', grep)
    const result = spawnSync('pnpm', args, {
      cwd: root,
      stdio: 'inherit',
      shell: isWin,
      env: {
        ...process.env,
        E2E_BASE_URL: `http://127.0.0.1:${serverInfo.port}`,
        E2E_TOKEN: serverInfo.token,
        E2E_PROJECTS_DIR: projectsDir,
        E2E_FIXTURES_DIR: fixturesDir,
        E2E_BROWSER_PATH: browser,
        E2E_FFMPEG: ffmpeg,
        E2E_FFPROBE: ffprobe,
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
      },
    })
    exitCode = result.status ?? 1
  } finally {
    killTree(server)
    if (keepTemp) console.log(`[e2e] kept temp dir: ${tempRoot}`)
    else rmSync(tempRoot, { recursive: true, force: true })
    if (exitCode === 0 && keepTemp) console.log(`[e2e] temp dir: ${tempRoot}`)
  }
  process.exit(exitCode)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  if (keepTemp) console.error(`[e2e] temp dir kept: ${tempRoot}`)
  else rmSync(tempRoot, { recursive: true, force: true })
  process.exit(1)
})
