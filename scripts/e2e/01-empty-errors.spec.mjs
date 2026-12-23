import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  clearProjects,
  createProjectUI,
  ensurePicker,
  importFixtures,
  openApp,
  projectByName,
  projectsDir,
  trackErrors,
  waitForAssetsSettled,
  waitForShotCount,
} from './helpers.mjs'

test('empty states, missing-media start error, and corrupt-source export error', async ({
  page,
  request,
}) => {
  const errors = trackErrors(page)
  await clearProjects(request)
  await openApp(page)
  await expect(page.locator('.picker')).toBeVisible()
  await expect(page.locator('.picker-hero h1')).toHaveText('Start your first cut.')
  await expect(page.locator('.picker-empty')).toContainText('No cuts yet')

  await createProjectUI(page, 'E2E Empty')
  await expect(page.locator('#export-trigger')).toBeDisabled()
  await expect(page.locator('.hood-btn')).toBeDisabled()
  await expect(page.locator('.frame-empty')).toBeVisible()

  await ensurePicker(page)
  await createProjectUI(page, 'E2E Missing')
  await importFixtures(page, ['sample-a.mp4'])
  await waitForAssetsSettled(request, page, 'E2E Missing')
  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Missing', 1)
  const missingProject = await projectByName(request, 'E2E Missing')
  rmSync(join(projectsDir, missingProject.folder, 'media', 'sample-a.mp4'))

  await page.locator('#export-trigger').click()
  await expect(page.locator('.export-sheet.open')).toBeVisible()
  await page.locator('.ex-foot .btn-primary').click()
  await expect(page.locator('#toastRoot')).toContainText(
    'sample-a.mp4 is missing from the project folder.',
  )
  await expect(page.locator('.export-sheet .ex-head h2')).toHaveText('Export')
  await expect(page.locator('.ex-progress')).toHaveCount(0)

  // A readable-but-corrupt source passes start validation and fails inside ffmpeg.
  await page.keyboard.press('Escape')
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Corrupt')
  await importFixtures(page, ['sample-b.mp4'])
  await waitForAssetsSettled(request, page, 'E2E Corrupt')
  await page.getByRole('button', { name: 'Add sample-b.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Corrupt', 1)
  const corruptProject = await projectByName(request, 'E2E Corrupt')
  const corruptPath = join(projectsDir, corruptProject.folder, 'media', 'sample-b.mp4')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(corruptPath, 'this is not a video file')

  await page.locator('#export-trigger').click()
  await expect(page.locator('.export-sheet.open')).toBeVisible()
  await page.locator('.ex-foot .btn-primary').click()
  await expect(page.locator('.export-sheet .ex-head h2')).toHaveText('Export stopped', {
    timeout: 25_000,
  })
  await expect(page.locator('.export-sheet .ex-body[role="alert"]')).toBeVisible()
  await expect(page.locator('.export-sheet .ex-body')).toContainText('ffmpeg')
  await expect(page.locator('.export-sheet .log')).not.toBeEmpty()
  await expect(page.getByRole('button', { name: 'Back to options' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to options' }).click()
  await expect(page.locator('.export-sheet .ex-head h2')).toHaveText('Export')
  await page.keyboard.press('Escape')
  await expect(page.locator('.export-sheet')).not.toHaveClass(/open/)

  const unexpected = errors.filter((message) => !/status of 400/.test(message))
  expect(unexpected).toEqual([])
})
