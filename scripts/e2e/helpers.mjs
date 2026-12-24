import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '@playwright/test'

export const token = process.env.E2E_TOKEN ?? ''
export const fixturesDir = process.env.E2E_FIXTURES_DIR ?? ''
export const projectsDir = process.env.E2E_PROJECTS_DIR ?? ''
export const ffmpegBin = process.env.E2E_FFMPEG ?? 'ffmpeg'
export const ffprobeBin = process.env.E2E_FFPROBE ?? 'ffprobe'

export function authHeaders() {
  return { 'x-pincer-token': token }
}

export function fixture(name) {
  return join(fixturesDir, name)
}

export function trackErrors(page) {
  const errors = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

export async function openApp(page, options = {}) {
  if (options.perf) {
    await page.addInitScript(() => {
      window.__pincerPerf = { editorRenders: 0, timelineRenders: 0, viewerRenders: 0 }
    })
  }
  await page.goto(`/?token=${encodeURIComponent(token)}`)
  await expect(page.locator('.picker, .app')).toBeVisible()
}

export async function apiJson(request, method, path, data) {
  const response = await request.fetch(path, {
    method,
    headers: {
      ...authHeaders(),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(data !== undefined ? { data } : {}),
  })
  if (!response.ok()) {
    throw new Error(`${method} ${path} failed: ${response.status()} ${await response.text()}`)
  }
  return response.json()
}

export async function listProjects(request) {
  const result = await apiJson(request, 'GET', '/api/projects')
  return result.projects
}

export async function projectByName(request, name) {
  const projects = await listProjects(request)
  const found = projects.find((project) => project.name === name)
  if (!found) throw new Error(`Project not found: ${name}`)
  return found
}

export async function projectDoc(request, id) {
  return apiJson(request, 'GET', `/api/projects/${id}`)
}

export async function clearProjects(request) {
  const projects = await listProjects(request)
  for (const project of projects) {
    await apiJson(request, 'DELETE', `/api/projects/${project.id}`)
  }
}

export async function ensurePicker(page) {
  await expect(page.locator('.picker, .app')).toBeVisible()
  if ((await page.locator('.app').count()) > 0) {
    await page.locator('.project-btn').click()
    await page.getByRole('button', { name: 'All projects' }).click()
  }
  await expect(page.locator('.picker')).toBeVisible()
}

export async function createProjectUI(page, name) {
  await expect(page.locator('.picker')).toBeVisible()
  await page.getByLabel('New project name').fill(name)
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.locator('.app')).toBeVisible()
}

export async function openProjectUI(page, name) {
  await ensurePicker(page)
  await page.getByRole('button', { name: `Open ${name}` }).click()
  await expect(page.locator('.app')).toBeVisible()
}

export async function importFixtures(page, names) {
  await page
    .locator('aside.library input[type=file][multiple]')
    .setInputFiles(names.map((name) => fixture(name)))
  await expect(page.locator('.lib-uploading')).toHaveCount(0, { timeout: 30_000 })
  await expect(page.locator('.media-card')).toHaveCount(names.length, { timeout: 30_000 })
}

export async function waitForAssetsSettled(request, page, projectName) {
  const project = await projectByName(request, projectName)
  await expect
    .poll(
      async () => {
        const doc = await projectDoc(request, project.id)
        return (
          doc.assets.length > 0 &&
          doc.assets.every((asset) => {
            if (asset.kind === 'video') {
              return (
                asset.proxy.state === 'ready' &&
                asset.sprite.state === 'ready' &&
                (!asset.hasAudio || asset.waveform.state === 'ready')
              )
            }
            if (asset.kind === 'audio') return asset.waveform.state === 'ready'
            return true
          })
        )
      },
      { timeout: 45_000, intervals: [150, 250, 400] },
    )
    .toBe(true)
  await expect
    .poll(async () => page.locator('aside.library').innerText(), { timeout: 15_000 })
    .not.toContain('preview')
  await expect(page.locator('.save-state')).toContainText('Saved')
  // Let the editor's 900 ms pending-media refresh adopt the final job revision before edits.
  await page.waitForTimeout(1100)
  return project
}

export async function waitForShotCount(request, name, count) {
  const project = await projectByName(request, name)
  await expect
    .poll(async () => (await projectDoc(request, project.id)).shots.length, {
      timeout: 15_000,
      intervals: [150, 300],
    })
    .toBe(count)
  return project
}

export function totalDuration(doc) {
  let total = 0
  for (const shot of doc.shots ?? []) {
    total = Math.max(total, (shot.start ?? 0) + (shot.srcOut - shot.srcIn) / shot.speed)
  }
  for (const clip of doc.audioClips ?? []) {
    total = Math.max(total, clip.start + (clip.srcOut - clip.srcIn) / clip.speed)
  }
  if (doc.text) total = Math.max(total, doc.text.end)
  for (const cue of doc.captions?.cues ?? []) total = Math.max(total, cue.end)
  return total
}

export function probe(file) {
  const result = spawnSync(
    ffprobeBin,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { encoding: 'utf8' },
  )
  if (result.status !== 0) throw new Error(`ffprobe failed: ${result.stderr}`)
  const data = JSON.parse(result.stdout)
  const video = (data.streams ?? []).find((stream) => stream.codec_type === 'video')
  const audio = (data.streams ?? []).find((stream) => stream.codec_type === 'audio')
  return {
    duration: Number(data.format?.duration ?? 0),
    size: Number(data.format?.size ?? 0),
    video,
    audio,
  }
}

export function exportPathFor(folder, fileName) {
  const filePath = join(projectsDir, folder, 'exports', fileName)
  if (!existsSync(filePath)) throw new Error(`Export missing on disk: ${filePath}`)
  return filePath
}

export async function startExport(page) {
  await page.locator('#export-trigger').click()
  await expect(page.locator('.export-sheet.open')).toBeVisible()
}

export async function waitForDone(page, timeout = 60_000) {
  await expect(page.locator('.ex-done')).toBeVisible({ timeout })
  const fileName = await page.locator('.ex-done h3').innerText()
  const meta = await page.locator('.ex-done .sec-note').innerText()
  return { fileName, meta }
}
