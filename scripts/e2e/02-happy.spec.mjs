import { expect, test } from '@playwright/test'
import {
  apiJson,
  createProjectUI,
  ensurePicker,
  exportPathFor,
  fixture,
  importFixtures,
  openApp,
  probe,
  projectByName,
  projectDoc,
  startExport,
  totalDuration,
  trackErrors,
  waitForAssetsSettled,
  waitForDone,
  waitForShotCount,
} from './helpers.mjs'

test('create, import, trim, look, text, export 1080p, reopen and verify persisted', async ({
  page,
  request,
}) => {
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Smoke')
  await importFixtures(page, ['sample-a.mp4', 'sample-b.mp4', 'music.m4a'])
  await waitForAssetsSettled(request, page, 'E2E Smoke')

  // Library v2: grouped compact rows, type filter, search and reset.
  await expect(page.locator('aside.library .media-card')).toHaveCount(3)
  await expect(page.locator('aside.library .lib-group')).toHaveCount(2)
  await page.getByRole('button', { name: /^Audio/ }).click()
  await expect(page.locator('aside.library .media-card')).toHaveCount(1)
  await expect(page.locator('aside.library')).toContainText('music.m4a')
  await page.getByRole('button', { name: /^All/ }).click()
  await expect(page.locator('aside.library .media-card')).toHaveCount(3)
  await page.getByLabel('Search media').fill('sample-a')
  await expect(page.locator('aside.library .media-card')).toHaveCount(1)
  await expect(page.locator('aside.library')).toContainText('sample-a.mp4')
  await page.getByLabel('Search media').fill('')
  await expect(page.locator('aside.library .media-card')).toHaveCount(3)

  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await page.getByRole('button', { name: 'Add sample-b.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(2)
  await expect(page.locator('.music.source')).toHaveCount(2)
  await page.getByRole('button', { name: 'Use music.m4a as the music bed' }).click()
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Smoke', 2)
  await expect(page.locator('.sb-info')).toContainText('00:05.00')

  // Look on the first shot.
  await page.locator('.clip').first().click()
  await page.getByRole('tab', { name: 'Look' }).click()
  await page.locator('.inspector .preset-strip .preset').filter({ hasText: 'Warm film' }).click()
  await expect
    .poll(async () =>
      page
        .locator('.player-video')
        .first()
        .evaluate((element) => element.style.filter),
    )
    .toContain('brightness')

  // Drag the selected clip's right trim handle left. Trimming leaves a gap; it does not ripple.
  const beforeClip = await page.locator('.clip.selected').boundingBox()
  if (!beforeClip) throw new Error('Selected clip has no box')
  const trim = await page.locator('.clip.selected .trim.right').boundingBox()
  if (!trim) throw new Error('Trim handle has no box')
  const trimX = trim.x + trim.width / 2
  const trimY = trim.y + 6
  await page.mouse.move(trimX, trimY)
  await page.mouse.down()
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(trimX - step * 5, trimY)
  }
  await page.mouse.up()
  await expect
    .poll(async () => (await page.locator('.clip.selected').boundingBox())?.width ?? 0)
    .toBeLessThan(beforeClip.width - 8)
  await expect(page.locator('.clip.selected')).toHaveCount(1)
  await expect(page.locator('.sb-info')).toContainText('00:05.00')

  // Text overlay with Tape style.
  await page.getByRole('button', { name: /Add text/ }).click()
  await expect(page.locator('.overlay-text')).toBeVisible()
  await page.getByLabel('Text content').fill('E2E title')
  await page.locator('[aria-label="Text style"] button').filter({ hasText: 'Tape' }).click()
  await expect(page.locator('.overlay-text')).toContainText('E2E title')
  await expect(page.locator('.overlay-text')).toHaveAttribute('data-style', 'Tape')

  const project = await projectByName(request, 'E2E Smoke')
  await expect
    .poll(async () => {
      const doc = await projectDoc(request, project.id)
      const first = doc.shots[0]
      return (
        doc.shots.length === 2 &&
        doc.audioClips.some((clip) => clip.role === 'music') &&
        first?.look.preset === 'Warm film' &&
        first.srcOut < 3 &&
        doc.text?.text === 'E2E title' &&
        doc.text.style === 'Tape'
      )
    })
    .toBe(true)

  await startExport(page)
  await expect(page.locator('.ex-card.on')).toContainText('MP4')
  await expect(page.locator('.ex-card.on')).toContainText('1080p')
  await page.locator('.ex-foot .btn-primary').click()
  const done = await waitForDone(page, 60_000)
  expect(done.fileName).toBe('e2e-smoke.mp4')
  const savedPath = exportPathFor(project.folder, done.fileName)
  await expect
    .poll(async () => {
      const system = await apiJson(request, 'GET', '/api/system')
      return system.config.exportCalibration?.['mp4-1080']?.fast
    })
    .toBe(false)
  const system = await apiJson(request, 'GET', '/api/system')
  expect(system.config.exportCalibration['mp4-1080'].baseSecondsPerSecond).toBeGreaterThan(0)
  expect(system.config.exportCalibration['mp4-1080'].mbPerSecond).toBeGreaterThan(0)
  const doc = await projectDoc(request, project.id)
  const expectedDuration = totalDuration(doc)
  const info = probe(savedPath)
  expect(info.video).toBeTruthy()
  expect(info.audio).toBeTruthy()
  expect(info.video.width).toBe(1920)
  expect(info.video.height).toBe(1080)
  expect(Math.abs(info.duration - expectedDuration)).toBeLessThan(0.15)
  expect(info.size).toBeGreaterThan(100_000)

  // Close and reopen through the picker; the doc and UI persist.
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.export-sheet')).not.toHaveClass(/open/)
  await ensurePicker(page)
  await page.getByRole('button', { name: 'Open E2E Smoke' }).click()
  await expect(page.locator('.app')).toBeVisible()
  await expect(page.locator('.clip')).toHaveCount(2)
  await expect(page.locator('.music.source')).toHaveCount(2)
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  await expect(page.locator('.overlay-text')).toContainText('E2E title')
  await expect(page.locator('.clip .look-dot')).toHaveCount(1)
  await expect(page.locator('.save-state')).toContainText('Saved')
  const reopened = await projectDoc(request, project.id)
  expect(reopened.text?.text).toBe('E2E title')
  expect(reopened.audioClips.some((clip) => clip.role === 'music')).toBe(true)
  expect(reopened.shots).toHaveLength(2)

  // Source fixture exists and is untouched by the export.
  expect(fixture('sample-a.mp4')).toBeTruthy()
  expect(errors).toEqual([])
})
