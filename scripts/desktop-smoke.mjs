import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const rootRequire = createRequire(join(root, 'package.json'))
const { chromium, _electron: electron } = rootRequire(
  join(
    root,
    'node_modules',
    '.pnpm',
    readdirSync(join(root, 'node_modules', '.pnpm')).find((name) =>
      name.startsWith('playwright-core@'),
    ),
    'node_modules',
    'playwright-core',
  ),
)

const isWindows = process.platform === 'win32'
const portableMode = process.argv.includes('--portable')
const releaseDir = join(root, 'desktop', 'release')
const temp = mkdtempSync(join(tmpdir(), 'pincer-desktop-smoke-'))
const projectsDir = join(temp, 'projects')
const appDataDir = join(temp, 'appdata')
const userDataDir = join(temp, 'userdata')
const homeDir = join(temp, 'home')
const localAppDataDir = join(temp, 'localappdata')
const configHomeDir = join(temp, 'config-home')
for (const directory of [
  projectsDir,
  appDataDir,
  userDataDir,
  homeDir,
  localAppDataDir,
  configHomeDir,
]) {
  mkdirSync(directory, { recursive: true })
}

function newestPortableExe() {
  const candidates = readdirSync(releaseDir)
    .filter((name) => /^Pincer-Portable-.*\.exe$/.test(name))
    .map((name) => join(releaseDir, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return candidates[0] ?? null
}

const exeFlag = process.argv.indexOf('--exe')
let executablePath
let portableDir = ''
let dataRoot = projectsDir
if (portableMode) {
  assert.ok(isWindows, 'The portable smoke test is Windows-only.')
  const portableSource =
    exeFlag >= 0 && process.argv[exeFlag + 1] ? process.argv[exeFlag + 1] : newestPortableExe()
  assert.ok(
    portableSource && existsSync(portableSource),
    `Portable exe not found. Run "pnpm desktop:build" first (looked in ${releaseDir}).`,
  )
  // Copy the portable exe to a clean folder so PincerData/ is created there, just
  // like a user running it from any folder or USB stick.
  portableDir = join(temp, 'portable')
  mkdirSync(portableDir, { recursive: true })
  executablePath = join(portableDir, portableSource.split(/[\\/]/).pop())
  copyFileSync(portableSource, executablePath)
  dataRoot = join(portableDir, 'PincerData')
} else {
  const defaultExe = isWindows
    ? join(releaseDir, 'win-unpacked', 'Pincer.exe')
    : join(releaseDir, 'linux-unpacked', 'pincer')
  executablePath =
    exeFlag >= 0 && process.argv[exeFlag + 1] ? process.argv[exeFlag + 1] : defaultExe
  if (!existsSync(executablePath)) {
    throw new Error(
      `Packaged app not found at ${executablePath}. Run "pnpm desktop:build" (or desktop:build:dir) first.`,
    )
  }
}
const resourcesDir = portableMode ? null : join(executablePath, '..', 'resources')
const bundledFfmpeg = portableMode
  ? join(root, 'desktop', 'vendor', 'ffmpeg', 'ffmpeg.exe')
  : join(resourcesDir, 'bin', `ffmpeg${isWindows ? '.exe' : ''}`)
const bundledFfprobe = portableMode
  ? join(root, 'desktop', 'vendor', 'ffmpeg', 'ffprobe.exe')
  : join(resourcesDir, 'bin', `ffprobe${isWindows ? '.exe' : ''}`)
assert.ok(existsSync(bundledFfmpeg), `FFmpeg helper is missing at ${bundledFfmpeg}`)
assert.ok(existsSync(bundledFfprobe), `ffprobe helper is missing at ${bundledFfprobe}`)
const sample = join(temp, 'smoke.mp4')

function findFile(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = findFile(full, name)
      if (nested) return nested
    } else if (entry.name === name) {
      return full
    }
  }
  return null
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function waitForCdpPage(debugPort, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      if (response.ok) {
        const targets = await response.json()
        const page = targets.find(
          (target) =>
            target.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\//.test(String(target.url ?? '')),
        )
        if (page) return page
      }
    } catch {
      // The portable launcher is extracting the app; keep polling.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Portable app did not expose a window on debug port ${debugPort}.`)
}

async function waitForChildExit(child, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (child.exitCode === null && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return child.exitCode !== null
}

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port, timeout: 800 })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
    socket.once('timeout', () => {
      socket.destroy()
      resolve(false)
    })
  })
}

let app
let browser
let portableChild
let pageUrl = ''
try {
  const fixture = spawnSync(
    bundledFfmpeg,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=30:duration=2',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'ultrafast',
      '-c:a',
      'aac',
      '-shortest',
      sample,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(fixture.status, 0, `fixture generation failed: ${fixture.stderr}`)

  const env = {
    ...process.env,
    APPDATA: appDataDir,
    // Keep the app's server settings/config away from the real user profile.
    XDG_CONFIG_HOME: configHomeDir,
    HOME: homeDir,
    USERPROFILE: homeDir,
    LOCALAPPDATA: localAppDataDir,
    ...(isWindows ? { PATH: 'C:\\Windows\\System32;C:\\Windows' } : { PATH: '/usr/bin:/bin' }),
  }
  if (portableMode) {
    // Let PORTABLE_EXECUTABLE_DIR come from the portable launcher; prove the app
    // creates its own PincerData folder beside the exe instead of using overrides.
    delete env.PINCER_USER_DATA_DIR
    delete env.PINCER_PROJECTS_DIR
    delete env.PORTABLE_EXECUTABLE_DIR
  } else {
    env.PINCER_USER_DATA_DIR = userDataDir
    env.PINCER_PROJECTS_DIR = projectsDir
    delete env.PORTABLE_EXECUTABLE_DIR
  }

  let page
  if (portableMode) {
    const debugPort = await freePort()
    portableChild = spawn(
      executablePath,
      [`--remote-debugging-port=${debugPort}`, '--no-sandbox'],
      { env, stdio: 'ignore' },
    )
    await waitForCdpPage(debugPort, 150_000)
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
    const pages = browser.contexts().flatMap((context) => context.pages())
    page =
      pages.find((candidate) => /^http:\/\/127\.0\.0\.1:\d+\//.test(candidate.url())) ?? pages[0]
    if (!page) throw new Error('Portable app opened no renderer page.')
  } else {
    app = await electron.launch({
      executablePath,
      env,
      args: isWindows ? [] : ['--no-sandbox'],
      timeout: 60_000,
    })
    page = await app.firstWindow({ timeout: 60_000 })
  }
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => document.title.startsWith('Pincer'), null, { timeout: 30_000 })
  pageUrl = page.url()
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+\//.test(pageUrl), `Unexpected app URL: ${pageUrl}`)
  const port = Number(new URL(pageUrl).port)

  const mark = await page
    .locator('.brand-mark')
    .first()
    .evaluate((image) => ({
      src: image.getAttribute('src'),
      naturalWidth: image.naturalWidth,
      alt: image.getAttribute('alt'),
    }))
  assert.equal(mark.src, '/pincer-mark.png')
  assert.equal(mark.alt, 'Pincer')
  assert.ok(mark.naturalWidth > 0)
  await page.locator('.picker').waitFor({ state: 'visible', timeout: 30_000 })

  await page.getByLabel('New project name').fill('Desktop Smoke')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.locator('.app').waitFor({ state: 'visible', timeout: 30_000 })

  await page.locator('aside.library input[type=file][multiple]').setInputFiles(sample)
  await page.locator('.media-card').first().waitFor({ state: 'visible', timeout: 60_000 })
  await page.locator('.lib-uploading').waitFor({ state: 'detached', timeout: 60_000 })
  await page.getByRole('button', { name: 'Add smoke.mp4 to the cut' }).click({ timeout: 60_000 })
  await page.locator('.clip').first().waitFor({ state: 'visible', timeout: 30_000 })
  await page.getByRole('button', { name: /Add text/ }).click()
  await page.locator('.overlay-text').waitFor({ state: 'visible', timeout: 15_000 })
  await page.getByLabel('Text content').fill('Desktop smoke')
  await page.waitForTimeout(1000)
  await page.locator('.save-state.saved').waitFor({ state: 'visible', timeout: 15_000 })

  await page.locator('#export-trigger').click()
  await page.locator('.export-sheet.open').waitFor({ state: 'visible', timeout: 15_000 })
  await page.locator('.ex-foot .btn-primary').click()
  const startedAt = Date.now()
  let exportDone = false
  while (Date.now() - startedAt < 120_000) {
    if (
      await page
        .locator('.ex-done')
        .isVisible()
        .catch(() => false)
    ) {
      exportDone = true
      break
    }
    const sheetText = await page
      .locator('.export-sheet')
      .innerText()
      .catch(() => '')
    const toasts = await page
      .locator('.toast')
      .allInnerTexts()
      .catch(() => [])
    if (sheetText.includes('Export stopped')) {
      throw new Error(`Export failed in packaged app:\n${sheetText}\n${toasts.join('\n')}`)
    }
    await page.waitForTimeout(250)
  }
  if (!exportDone) {
    const sheetText = await page
      .locator('.export-sheet')
      .innerText()
      .catch(() => '')
    const toasts = await page
      .locator('.toast')
      .allInnerTexts()
      .catch(() => [])
    throw new Error(
      `Export timed out in packaged app:\n${sheetText}\ntoasts: ${toasts.join(' | ')}`,
    )
  }
  const fileName = (await page.locator('.ex-done h3').innerText()).trim()
  assert.match(fileName, /\.mp4$/i)
  const exported = findFile(dataRoot, fileName)
  assert.ok(exported, `Export file not found under ${dataRoot}: ${fileName}`)
  assert.ok(statSync(exported).size > 50_000, 'Export file is unexpectedly small')

  if (portableMode) {
    assert.ok(
      exported.startsWith(join(dataRoot, 'Projects')),
      `Portable export was not written under PincerData/Projects: ${exported}`,
    )
    assert.ok(
      existsSync(join(dataRoot, 'config.json')),
      'Portable mode did not write its settings into PincerData/config.json',
    )
    assert.ok(
      existsSync(join(dataRoot, 'AppData')),
      'Portable mode did not isolate Electron userData inside PincerData/AppData',
    )
  }

  const probe = spawnSync(
    bundledFfprobe,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', exported],
    { encoding: 'utf8' },
  )
  assert.equal(probe.status, 0, `ffprobe failed: ${probe.stderr}`)
  const info = JSON.parse(probe.stdout)
  const video = (info.streams ?? []).find((stream) => stream.codec_type === 'video')
  const audio = (info.streams ?? []).find((stream) => stream.codec_type === 'audio')
  assert.ok(video, 'Export has no video stream')
  assert.equal(video.codec_name, 'h264')
  assert.equal(Number(video.width), 1920)
  assert.equal(Number(video.height), 1080)
  assert.ok(audio, 'Export has no audio stream')
  assert.equal(audio.codec_name, 'aac')
  assert.ok(Number(info.format?.duration ?? 0) > 1.5, 'Export duration is too short')

  const record = {
    ok: true,
    mode: portableMode ? 'portable' : 'packaged',
    executable: executablePath,
    url: pageUrl,
    exportFile: exported,
    dataRoot: portableMode ? dataRoot : null,
    bytes: statSync(exported).size,
    video: `${video.width}x${video.height} ${video.codec_name}`,
    audio: audio ? audio.codec_name : null,
    duration: Number(info.format?.duration ?? 0),
  }
  writeFileSync(
    join(releaseDir, portableMode ? 'desktop-smoke-portable.json' : 'desktop-smoke.json'),
    JSON.stringify(record, null, 2),
  )

  if (portableMode) {
    // Closing the only window makes Electron quit (and the portable wrapper waits
    // for the extracted app to exit). Fall back to killing only this temp copy.
    await page.close().catch(() => undefined)
    await browser.close().catch(() => undefined)
    browser = undefined
    const exited = portableChild ? await waitForChildExit(portableChild, 15_000) : true
    if (portableChild && !exited && portableChild.exitCode === null) {
      spawnSync('taskkill', ['/PID', String(portableChild.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
      await waitForChildExit(portableChild, 5_000)
    }
    portableChild = undefined
  } else {
    await app.close()
    app = null
  }
  const stillListening = await canConnect(port)
  assert.equal(stillListening, false, 'Server port is still listening after the app closed')
  console.log(
    `[desktop-smoke] ${portableMode ? 'portable ' : ''}OK ${fileName} ${record.video} audio=${record.audio ?? 'none'} dur=${record.duration.toFixed(2)}s bytes=${record.bytes}`,
  )
  if (portableMode) console.log(`[desktop-smoke] portable data dir: ${dataRoot}`)
  else console.log(`[desktop-smoke] isolated project dir: ${projectsDir}`)
} finally {
  if (app) await app.close().catch(() => undefined)
  if (browser) await browser.close().catch(() => undefined)
  if (portableChild && portableChild.exitCode === null) {
    spawnSync('taskkill', ['/PID', String(portableChild.pid), '/T', '/F'], {
      stdio: 'ignore',
    })
  }
  const keep = process.env.PINCER_DESKTOP_SMOKE_KEEP === '1'
  if (!keep) {
    try {
      rmSync(temp, { recursive: true, force: true })
    } catch {
      // Electron may still be releasing SQLite/log handles; the temp dir is safe to leave behind.
    }
  }
}
