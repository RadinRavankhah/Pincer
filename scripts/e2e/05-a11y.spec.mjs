import { expect, test } from '@playwright/test'
import {
  createProjectUI,
  ensurePicker,
  importFixtures,
  openApp,
  projectByName,
  startExport,
  trackErrors,
  waitForAssetsSettled,
  waitForShotCount,
} from './helpers.mjs'

test('keyboard focus, radiogroup, focus return, landmarks and named controls', async ({
  page,
  request,
}) => {
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E A11y')
  await importFixtures(page, ['sample-a.mp4'])
  await waitForAssetsSettled(request, page, 'E2E A11y')
  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await waitForShotCount(request, 'E2E A11y', 1)

  await startExport(page)
  await expect
    .poll(async () => page.evaluate(() => document.activeElement?.id))
    .toBe('ex-card-mp4-1080')
  await page.keyboard.press('ArrowDown')
  await expect
    .poll(async () => page.evaluate(() => document.activeElement?.id))
    .toBe('ex-card-mp4-720')
  await expect(page.locator('#ex-card-mp4-720')).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.ex-card.on')).toContainText('720p')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('#ex-card-mp3')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#ex-card-mp4-720')).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('.export-sheet')).not.toHaveClass(/open/)
  await expect
    .poll(async () => page.evaluate(() => document.activeElement?.id))
    .toBe('export-trigger')

  await page.locator('.hood-btn').click()
  await expect(page.locator('.popover.hood')).toBeVisible()
  await expect
    .poll(async () =>
      page.evaluate(() => document.activeElement?.closest('.popover.hood') !== null),
    )
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.locator('.popover.hood')).toHaveCount(0)
  await expect
    .poll(async () =>
      page.evaluate(() => document.activeElement?.classList.contains('hood-btn') === true),
    )
    .toBe(true)

  const audit = await page.evaluate(() => {
    const visible = (element) => !element.closest('[aria-hidden="true"]')
    const nameOf = (element) => {
      const aria = element.getAttribute('aria-label')?.trim()
      if (aria) return aria
      const labelledBy = element.getAttribute('aria-labelledby')
      if (labelledBy) {
        const text = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
          .trim()
        if (text) return text
      }
      const text = (element.textContent ?? '').trim()
      if (text) return text
      const title = element.getAttribute('title')?.trim()
      if (title) return title
      return ''
    }
    const controls = [
      ...document.querySelectorAll(
        'button,[role="button"],input:not([type="hidden"]),select,textarea,a[href]',
      ),
    ].filter(visible)
    const unnamed = controls
      .filter((element) => {
        if (nameOf(element)) return false
        const id = element.id
        if (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) return false
        if (element.closest('label')) return false
        return true
      })
      .map((element) => element.outerHTML.slice(0, 120))
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
    const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))]
    const imagesWithoutAlt = [...document.querySelectorAll('img')]
      .filter((image) => !image.hasAttribute('alt'))
      .map((image) => image.outerHTML.slice(0, 100))
    return {
      unnamed,
      duplicateIds,
      imagesWithoutAlt,
      main: document.querySelectorAll('main').length,
      h1: document.querySelector('h1')?.textContent?.trim() ?? '',
      sheetLabel: document.querySelector('.export-sheet')?.getAttribute('aria-label'),
    }
  })
  expect(audit.unnamed).toEqual([])
  expect(audit.duplicateIds).toEqual([])
  expect(audit.imagesWithoutAlt).toEqual([])
  expect(audit.main).toBe(1)
  expect(audit.sheetLabel).toBe('Export')
  expect(errors).toEqual([])
  expect((await projectByName(request, 'E2E A11y')).name).toBe('E2E A11y')
})
