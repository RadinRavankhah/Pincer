import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  apiJson,
  ensurePicker,
  fixture,
  openApp,
  projectDoc,
  projectsDir,
  trackErrors,
} from './helpers.mjs'

async function seedHundredShotProject(request) {
  const created = await apiJson(request, 'POST', '/api/projects', { name: 'E2E Perf 100' })
  const projects = (await apiJson(request, 'GET', '/api/projects')).projects
  const folder = projects.find((project) => project.id === created.id).folder
  copyFileSync(fixture('sample-a.mp4'), join(projectsDir, folder, 'media', 'sample-a.mp4'))
  const shots = Array.from({ length: 100 }, (_, index) => ({
    id: `s_perf_${String(index).padStart(3, '0')}`,
    assetId: 'a_perf00001',
    start: index === 0 ? 0 : 53 + (index - 1) * 3,
    srcIn: 0,
    srcOut: 3,
    speed: 1,
    pitch: true,
    look: { preset: 'Original', exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 },
    transition: null,
  }))
  const doc = {
    ...created,
    assets: [
      {
        id: 'a_perf00001',
        kind: 'video',
        name: 'sample-a.mp4',
        file: 'media/sample-a.mp4',
        sizeBytes: 1000,
        duration: 3,
        width: 640,
        height: 360,
        fps: 30,
        hasAudio: true,
        proxy: { state: 'none' },
        sprite: { state: 'none', cols: 0, rows: 0 },
        waveform: { state: 'none' },
      },
    ],
    shots,
    export: { presetId: 'mp4-1080' },
  }
  await apiJson(request, 'PUT', `/api/projects/${created.id}`, { rev: created.rev, project: doc })
  return { id: created.id, folder }
}

test('100-clip timeline drags at 50+ fps, ticks cause zero React renders, budgets hold', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000)
  const errors = trackErrors(page)
  await openApp(page, { perf: true })
  const perfProject = await seedHundredShotProject(request)
  await ensurePicker(page)

  const openStarted = Date.now()
  await page.getByRole('button', { name: 'Open E2E Perf 100' }).click()
  await expect(page.locator('.app')).toBeVisible()
  const editorReadyMs = Date.now() - openStarted
  await expect(page.locator('.clip')).toHaveCount(100)
  expect(editorReadyMs).toBeLessThan(1500)

  const loadTimes = []
  for (let index = 0; index < 5; index += 1) {
    const started = performance.now()
    await projectDoc(request, perfProject.id)
    loadTimes.push(performance.now() - started)
  }
  loadTimes.sort((a, b) => a - b)
  expect(loadTimes[2]).toBeLessThan(300)

  const putTimes = []
  page.on('request', (req) => {
    if (req.method() === 'PUT' && req.url().endsWith(`/api/projects/${perfProject.id}`)) {
      putTimes.push(Date.now())
    }
  })

  // 100 clips at Fit are ~7 px wide (trim handles cover them); zoom in so the clip body is draggable.
  await page.locator('#tlZoom').evaluate((element) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(element, '2')
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(page.locator('#tlZoom')).toHaveValue('2')
  const clipBox = await page.locator('.clip').first().boundingBox()
  const laneBox = await page.locator('.tl-lane.video').first().boundingBox()
  if (!clipBox || !laneBox) throw new Error('Timeline is not laid out')
  const firstShotId = await page.locator('.clip').first().getAttribute('data-shot-id')
  const startX = clipBox.x + clipBox.width / 2
  const startY = clipBox.y + clipBox.height / 2
  // The first clip has 50 s of free space before the next one, so it can move to form a gap.
  const endX = startX + 60
  await page.mouse.move(startX, startY)
  const targetInfo = await page.evaluate(
    ({ x, y }) => {
      const element = document.elementFromPoint(x, y)
      return {
        tag: element?.tagName ?? '',
        className: String(element?.className ?? ''),
        parentClass: String(element?.parentElement?.className ?? ''),
      }
    },
    { x: startX, y: startY },
  )
  await page.mouse.down()
  await page.evaluate(() => {
    const perf = window.__pincerPerf
    perf.frames = 0
    perf.sampleStart = performance.now()
    perf.sampling = true
    const tick = () => {
      if (!window.__pincerPerf?.sampling) return
      window.__pincerPerf.frames += 1
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  for (let step = 1; step <= 42; step += 1) {
    const x = startX + ((endX - startX) * step) / 42
    await page.mouse.move(x, startY + (step % 2) * 2)
    await page.waitForTimeout(12)
  }
  const dragMetrics = await page.evaluate(() => {
    const perf = window.__pincerPerf
    perf.sampling = false
    const elapsed = (performance.now() - perf.sampleStart) / 1000
    return { frames: perf.frames, elapsed, fps: perf.frames / elapsed }
  })
  await page.mouse.up()
  const firstShotIdAfter = await page.locator('.clip').first().getAttribute('data-shot-id')
  expect(firstShotIdAfter, `drag target ${JSON.stringify(targetInfo)} (was ${firstShotId})`).toBe(
    firstShotId,
  )
  await expect
    .poll(async () => (await page.locator('.clip').first().boundingBox())?.x ?? 0)
    .toBeGreaterThan(clipBox.x + 30)
  expect(
    dragMetrics.fps,
    `100-clip drag measured ${dragMetrics.fps.toFixed(1)} fps over ${dragMetrics.frames} frames`,
  ).toBeGreaterThanOrEqual(50)
  await expect(page.locator('.clip')).toHaveCount(100)
  await page.waitForTimeout(1200)
  expect(putTimes.length).toBeGreaterThanOrEqual(1)
  expect(putTimes.length).toBeLessThanOrEqual(2)
  await expect(page.locator('.save-state')).toContainText('Saved')

  // Play back the first 3 s shot: only direct DOM writes should update the playhead/timecode.
  await page.locator('.play-btn').click()
  await expect(page.locator('.play-btn')).toHaveAttribute('aria-label', 'Pause')
  await page.waitForFunction(
    () => {
      const text = document.querySelector('.timecode')?.textContent?.trim() ?? ''
      return text !== '' && !text.startsWith('00:00.00')
    },
    undefined,
    { timeout: 15_000 },
  )
  await page.waitForTimeout(500)
  const before = await page.evaluate(() => ({ ...window.__pincerPerf }))
  await page.waitForTimeout(600)
  const after = await page.evaluate(() => ({ ...window.__pincerPerf }))
  expect(after.editorRenders, 'editor React renders during playhead ticks').toBe(
    before.editorRenders,
  )
  expect(after.timelineRenders, 'timeline React renders during playhead ticks').toBe(
    before.timelineRenders,
  )
  expect(after.viewerRenders, 'viewer React renders during playhead ticks').toBe(
    before.viewerRenders,
  )
  await page.locator('.play-btn').click()
  await expect(page.locator('.play-btn')).toHaveAttribute('aria-label', 'Play')

  console.log(
    `[perf] editor ready ${editorReadyMs}ms · project GET median ${loadTimes[2].toFixed(1)}ms · 100-clip drag ${dragMetrics.fps.toFixed(1)} fps (${dragMetrics.frames} frames) · autosave PUTs ${putTimes.length}`,
  )
  expect(errors).toEqual([])
})
