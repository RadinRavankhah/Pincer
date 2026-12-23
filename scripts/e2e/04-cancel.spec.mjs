import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  createProjectUI,
  ensurePicker,
  importFixtures,
  openApp,
  projectByName,
  projectDoc,
  projectsDir,
  startExport,
  trackErrors,
  waitForAssetsSettled,
  waitForShotCount,
} from './helpers.mjs'

test('cancel while ffmpeg runs returns to options and writes nothing', async ({
  page,
  request,
}) => {
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Cancel')
  await importFixtures(page, ['sample-a.mp4'])
  await waitForAssetsSettled(request, page, 'E2E Cancel')
  const add = page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' })
  for (let count = 1; count <= 5; count += 1) {
    await add.click()
    await expect(page.locator('.clip')).toHaveCount(count)
  }
  await waitForShotCount(request, 'E2E Cancel', 5)

  // One look forces the full filter-graph encode of the 15 s cut.
  await page.locator('.clip').first().click()
  await page.getByRole('tab', { name: 'Look' }).click()
  await page.locator('.inspector .preset-strip .preset').filter({ hasText: 'Golden hour' }).click()
  const project = await projectByName(request, 'E2E Cancel')
  await expect
    .poll(async () => (await projectDoc(request, project.id)).shots[0]?.look.preset)
    .toBe('Golden hour')

  await startExport(page)
  await page.locator('.ex-foot .btn-primary').click()
  await expect(page.locator('.ex-progress')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel export' }).click()
  await expect(page.locator('.export-sheet .ex-head h2')).toHaveText('Export')
  await expect(page.locator('#toastRoot')).toContainText('Export canceled — nothing was written')
  await expect(page.locator('.ex-progress')).toHaveCount(0)
  const exports = readdirSync(join(projectsDir, project.folder, 'exports'))
  expect(exports).toEqual([])
  expect(errors).toEqual([])
})
