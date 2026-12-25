import { expect, test } from '@playwright/test'
import {
  createProjectUI,
  ensurePicker,
  fixture,
  importFixtures,
  openApp,
  projectByName,
  projectDoc,
  totalDuration,
  trackErrors,
  waitForAssetsSettled,
  waitForShotCount,
} from './helpers.mjs'

async function pps(page) {
  return Number(await page.locator('.timeline').getAttribute('data-pps'))
}

async function waitDoc(request, id, predicate, timeout = 12_000) {
  let last = null
  await expect
    .poll(
      async () => {
        last = await projectDoc(request, id)
        return predicate(last)
      },
      { timeout, intervals: [120, 200, 300, 450] },
    )
    .toBe(true)
  return last
}

function linkedAudio(doc, shotId) {
  return doc.audioClips.find((clip) => clip.linkedShotId === shotId)
}

async function trimEdge(page, locator, edge, deltaSeconds) {
  await locator.hover()
  const handle = locator.locator(edge === 'in' ? '.trim.left' : '.trim.right')
  const box = await handle.boundingBox()
  if (!box) throw new Error(`Missing ${edge} trim handle`)
  const p = await pps(page)
  const x = box.x + box.width / 2
  // Avoid the transition chip centered on touching seams; grab the handle near its top.
  const y = box.y + Math.min(6, box.height / 2)
  const dx = deltaSeconds * p
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx * 0.4, y, { steps: 3 })
  await page.mouse.move(x + dx, y, { steps: 6 })
  await page.mouse.up()
}

async function seekRuler(page, seconds) {
  const p = await pps(page)
  const box = await page.locator('.tl-lane.ruler-lane').boundingBox()
  if (!box) throw new Error('Missing ruler')
  await page.mouse.click(box.x + seconds * p, box.y + box.height / 2)
}

test('polish: caption Delete, Close gap, still Fit letterbox', async ({ page, request }) => {
  test.setTimeout(180_000)
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Polish')
  await importFixtures(page, ['sample-a.mp4', 'sample-b.mp4', 'still.png'])
  await waitForAssetsSettled(request, page, 'E2E Polish')
  const project = await projectByName(request, 'E2E Polish')
  const id = project.id

  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await page.getByRole('button', { name: 'Add sample-b.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(2)
  await waitForShotCount(request, 'E2E Polish', 2)
  await page
    .locator('aside.library input[type=file][accept*=".srt"]')
    .setInputFiles(fixture('captions.srt'))
  await expect(page.locator('.cap-block')).toHaveCount(2)
  await waitDoc(request, id, (d) => d.captions?.cues.length === 2)

  // ── Caption Delete targets only the selected cue and undoes in one step ──
  await page.locator('.cap-block').first().click()
  await expect(page.locator('.cap-block').first()).toHaveClass(/selected/)
  await expect(page.locator('.cap-block').nth(1)).not.toHaveClass(/selected/)
  await page.keyboard.press('Delete')
  await expect(page.locator('.cap-block')).toHaveCount(1)
  await waitDoc(
    request,
    id,
    (d) => d.captions?.cues.length === 1 && d.captions.cues[0].text === 'Second caption line',
  )
  await expect(page.locator('.cap-block')).toContainText('Second caption line')
  await page.keyboard.press('Control+z')
  await waitDoc(request, id, (d) => d.captions?.cues.length === 2)
  await expect(page.locator('.cap-block')).toHaveCount(2)

  // ── Trimming leaves a gap; Close gap pulls later shots/audio/captions in ──
  await trimEdge(page, page.locator('.clip').first(), 'out', -1)
  let doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots[0].srcOut - 2) < 0.12 &&
      Math.abs(d.shots[1].start - 3) < 0.01 &&
      d.shots[1].srcIn === 0,
  )
  const shotBId = doc.shots[1].id
  await expect(page.locator('.gap-close')).toHaveCount(1)
  await expect(page.locator('.gap-close')).toHaveAttribute(
    'aria-label',
    'Close 1.0 s gap before sample-b.mp4',
  )
  await page.locator('.gap-close').click()
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots[1].start - 2) < 0.03 &&
      Math.abs(linkedAudio(d, shotBId).start - 2) < 0.03 &&
      Math.abs(d.captions.cues[1].start - 2) < 0.03 &&
      Math.abs(d.captions.cues[1].end - 4) < 0.03,
  )
  expect(totalDuration(doc)).toBeCloseTo(4, 2)
  await expect(page.locator('.gap-close')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots[1].start - 3) < 0.03 &&
      Math.abs(linkedAudio(d, shotBId).start - 3) < 0.03 &&
      Math.abs(d.captions.cues[1].start - 3) < 0.03,
  )

  // ── Still Fit/letterbox: inspector toggle, timeline art and live preview ──
  await page.locator('.ratio-chip').click()
  await page.locator('.ratio-menu .menu-item').filter({ hasText: '9:16' }).click()
  await waitDoc(request, id, (d) => d.canvas.ratio === '9:16')
  await page.getByRole('button', { name: 'Add still.png as a still' }).click()
  await expect(page.locator('.clip.still')).toHaveCount(1)
  doc = await waitDoc(request, id, (d) => d.shots.length === 3)
  const still = doc.shots[2]
  expect(still.fit).toBe('cover')
  const stillClip = page.locator(`.clip[data-shot-id="${still.id}"]`)
  await stillClip.click()
  await seekRuler(page, still.start + 0.5)
  await expect
    .poll(async () =>
      page
        .locator('.player-image')
        .first()
        .evaluate((el) => el.style.objectFit),
    )
    .toBe('cover')
  await expect(page.locator('.inspector')).toContainText('Cover crop')
  await page.locator('.inspector').getByRole('button', { name: 'Fit · letterbox' }).click()
  await waitDoc(request, id, (d) => d.shots.find((s) => s.id === still.id)?.fit === 'contain')
  await expect(page.locator('.inspector')).toContainText('Letterbox')
  await expect
    .poll(async () => stillClip.evaluate((element) => element.style.backgroundSize))
    .toBe('contain')
  await expect
    .poll(async () =>
      page
        .locator('.player-image')
        .first()
        .evaluate((el) => el.style.objectFit),
    )
    .toBe('contain')
  expect(await stillClip.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    'rgb(0, 0, 0)',
  )
  await page.locator('.inspector').getByRole('button', { name: 'Fill · crop' }).click()
  await waitDoc(request, id, (d) => d.shots.find((s) => s.id === still.id)?.fit === 'cover')
  await expect
    .poll(async () =>
      page
        .locator('.player-image')
        .first()
        .evaluate((el) => el.style.objectFit),
    )
    .toBe('cover')

  expect(errors).toEqual([])
})
