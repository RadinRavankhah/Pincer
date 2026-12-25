import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const rootRequire = createRequire(join(root, 'package.json'))
const { _electron: electron } = rootRequire(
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

const exeFlag = process.argv.indexOf('--exe')
const executablePath =
  exeFlag >= 0 && process.argv[exeFlag + 1]
    ? process.argv[exeFlag + 1]
    : join(root, 'desktop', 'release', 'win-unpacked', 'Pincer.exe')
if (!existsSync(executablePath)) {
  throw new Error(
    `Packaged app not found at ${executablePath}. Run "pnpm desktop:build:dir" first.`,
  )
}
const resourcesDir = join(executablePath, '..', 'resources')
const bundledFfmpeg = join(resourcesDir, 'bin', 'ffmpeg.exe')
const bundledFfprobe = join(resourcesDir, 'bin', 'ffprobe.exe')
assert.ok(existsSync(bundledFfmpeg), 'Bundled ffmpeg.exe is missing')
assert.ok(existsSync(bundledFfprobe), 'Bundled ffprobe.exe is missing')

const temp = mkdtempSync(join(tmpdir(), 'pincer-desktop-smoke-'))
const projectsDir = join(temp, 'projects')
const appDataDir = join(temp, 'appdata')
const userDataDir = join(temp, 'userdata')
mkdirSync(projectsDir, { recursive: true })
mkdirSync(appDataDir, { recursive: true })
mkdirSync(userDataDir, { recursive: true })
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
    PINCER_USER_DATA_DIR: userDataDir,
    PINCER_PROJECTS_DIR: projectsDir,
    // No system ffmpeg/ffprobe on PATH: the packaged app must use resources/bin.
    PATH: 'C:\\Windows\\System32;C:\\Windows',
  }
  app = await electron.launch({ executablePath, env, timeout: 60_000 })
  const page = await app.firstWindow({ timeout: 60_000 })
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
  const exported = findFile(join(projectsDir), fileName)
  assert.ok(exported, `Export file not found under ${projectsDir}: ${fileName}`)
  assert.ok(statSync(exported).size > 50_000, 'Export file is unexpectedly small')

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
    executable: executablePath,
    url: pageUrl,
    exportFile: exported,
    bytes: statSync(exported).size,
    video: `${video.width}x${video.height} ${video.codec_name}`,
    audio: audio ? audio.codec_name : null,
    duration: Number(info.format?.duration ?? 0),
  }
  writeFileSync(
    join(root, 'desktop', 'release', 'desktop-smoke.json'),
    JSON.stringify(record, null, 2),
  )

  await app.close()
  app = null
  const stillListening = await canConnect(port)
  assert.equal(stillListening, false, 'Server port is still listening after the app closed')
  console.log(
    `[desktop-smoke] OK ${fileName} ${record.video} audio=${record.audio ?? 'none'} dur=${record.duration.toFixed(2)}s bytes=${record.bytes}`,
  )
  console.log(`[desktop-smoke] isolated project dir: ${projectsDir}`)
} finally {
  if (app) await app.close().catch(() => undefined)
  const keep = process.env.PINCER_DESKTOP_SMOKE_KEEP === '1'
  if (!keep) {
    try {
      rmSync(temp, { recursive: true, force: true })
    } catch {
      // Electron may still be releasing SQLite/log handles; the temp dir is safe to leave behind.
    }
  }
}
