import { expect, test } from '@playwright/test'
import {
  createProjectUI,
  ensurePicker,
  exportPathFor,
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

test('trim-only fast export keeps source resolution and labels it honestly', async ({
  page,
  request,
}) => {
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Fast')
  await importFixtures(page, ['sample-a.mp4'])
  await waitForAssetsSettled(request, page, 'E2E Fast')
  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Fast', 1)

  await startExport(page)
  await expect(page.locator('.fast-row.eligible')).toContainText(
    'Fast export — trims without re-encoding',
  )
  await expect(page.locator('.ex-summary')).toContainText('Source size · stream copy')
  await expect(page.locator('.ex-foot .btn-primary')).toContainText('Fast export')
  await page.locator('.ex-foot .btn-primary').click()
  const done = await waitForDone(page, 30_000)
  expect(done.fileName).toBe('e2e-fast.mp4')
  expect(done.meta).toContain('Source resolution')

  const project = await projectByName(request, 'E2E Fast')
  const doc = await projectDoc(request, project.id)
  const savedPath = exportPathFor(project.folder, done.fileName)
  const info = probe(savedPath)
  expect(info.video.width).toBe(640)
  expect(info.video.height).toBe(360)
  expect(info.audio).toBeTruthy()
  expect(Math.abs(info.duration - totalDuration(doc))).toBeLessThan(0.15)
  expect(errors).toEqual([])
})
