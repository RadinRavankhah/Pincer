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

async function seekRuler(page, seconds) {
  const pps = Number(await page.locator('.timeline').getAttribute('data-pps'))
  const lane = page.locator('.tl-lane.ruler-lane')
  const box = await lane.boundingBox()
  if (!box) throw new Error('Ruler is not laid out')
  const x = Math.min(box.width - 2, Math.max(2, seconds * pps))
  await page.mouse.click(box.x + x, box.y + box.height / 2)
}

test('timeline v2: stills, gaps, linked audio, audio-only and text-only exports', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const errors = trackErrors(page)
  await page.addInitScript(() => {
    window.__pincerVoices = []
    const create = document.createElement.bind(document)
    document.createElement = (tag, options) => {
      const element = create(tag, options)
      if (String(tag).toLowerCase() === 'audio') window.__pincerVoices.push(element)
      return element
    }
  })
  await openApp(page)
  await ensurePicker(page)

  // ── Mixed project: videos + still, linked source audio, gap, unlink/remove, music ──
  await createProjectUI(page, 'E2E V2')
  await importFixtures(page, ['sample-a.mp4', 'sample-b.mp4', 'music.m4a', 'still.png'])
  await waitForAssetsSettled(request, page, 'E2E V2')
  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await page.getByRole('button', { name: 'Add sample-b.mp4 to the cut' }).click()
  await page.getByRole('button', { name: 'Add still.png as a still' }).click()
  await expect(page.locator('.clip')).toHaveCount(3)
  await expect(page.locator('.clip.still')).toHaveCount(1)
  await expect(page.locator('.music.source')).toHaveCount(2)
  await expect(page.locator('.sb-info')).toContainText('3 shots · 00:09.00')
  await waitForShotCount(request, 'E2E V2', 3)

  const mixed = await projectByName(request, 'E2E V2')
  await expect
    .poll(async () => {
      const doc = await projectDoc(request, mixed.id)
      return (
        doc.version === 2 &&
        doc.shots.length === 3 &&
        doc.shots[0]?.start === 0 &&
        doc.shots[1]?.start === 3 &&
        doc.shots[2]?.start === 5 &&
        doc.shots[2]?.srcOut === 4 &&
        doc.audioClips.length === 2 &&
        doc.audioClips[0]?.linkedShotId === doc.shots[0]?.id &&
        doc.audioClips[1]?.linkedShotId === doc.shots[1]?.id
      )
    })
    .toBe(true)

  // Preview playback drives a separate audio voice for the linked source clip.
  await page.locator('.play-btn').click()
  await page.waitForTimeout(700)
  const voices = await page.evaluate(() =>
    (window.__pincerVoices ?? []).map((voice) => ({
      src: voice.currentSrc,
      paused: voice.paused,
      time: voice.currentTime,
      volume: voice.volume,
    })),
  )
  await page.locator('.play-btn').click()
  expect(voices.some((voice) => voice.src.includes('/api/projects/'))).toBe(true)
  expect(voices.some((voice) => !voice.paused && voice.time > 0.05 && voice.volume > 0.9)).toBe(
    true,
  )

  // The still previews from its image, not a video slot.
  await seekRuler(page, 6.5)
  await expect(page.locator('.frame')).toHaveAttribute('data-active-shot', /.+/)
  await expect
    .poll(async () =>
      page
        .locator('.player-image')
        .evaluateAll((elements) =>
          elements.some((element) => getComputedStyle(element).opacity === '1'),
        ),
    )
    .toBe(true)

  // Unlink and mute the first source clip, then delete its shot: the audio stays.
  await page.locator('.music.source').first().click()
  await expect(page.locator('.insp-eyebrow')).toHaveText('Source audio')
  await page.getByRole('button', { name: 'Unlink audio' }).click()
  await expect(page.locator('.inspector')).toContainText('Unlinked')
  await page.getByRole('checkbox', { name: /Mute this clip/ }).check()
  await expect(page.locator('.music.source.muted')).toHaveCount(1)

  await page.locator('.clip').first().click()
  await page.getByRole('button', { name: 'Remove shot' }).click()
  await expect(page.locator('.clip')).toHaveCount(2)
  await expect(page.locator('.music.source')).toHaveCount(2)

  // Deleting the second video without unlinking also deletes its linked audio.
  await page.locator('.clip').first().click()
  await page.getByRole('button', { name: 'Remove shot' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await expect(page.locator('.clip.still')).toHaveCount(1)
  await expect(page.locator('.music.source')).toHaveCount(1)
  await expect(page.locator('.music.source.muted')).toHaveCount(1)

  // The gap between 0 and the still at 5 s previews black.
  await seekRuler(page, 4.2)
  await expect(page.locator('.frame')).toHaveAttribute('data-active-shot', '')
  await expect(page.locator('.synthetic-note')).toContainText('Gap')

  // Add text at the playhead and a music clip from the library.
  await page.getByRole('button', { name: /Add text/ }).click()
  await expect(page.locator('.overlay-text')).toBeVisible()
  await page.getByRole('button', { name: 'Use music.m4a as the music bed' }).click()
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  await expect
    .poll(async () => {
      const doc = await projectDoc(request, mixed.id)
      return (
        doc.shots.length === 1 &&
        doc.audioClips.length === 2 &&
        doc.audioClips.some(
          (clip) => clip.role === 'source' && clip.linkedShotId === null && clip.muted,
        ) &&
        doc.audioClips.some((clip) => clip.role === 'music') &&
        doc.text !== null
      )
    })
    .toBe(true)

  const mixedDoc = await projectDoc(request, mixed.id)
  const mixedTotal = totalDuration(mixedDoc)
  await startExport(page)
  await page.locator('#ex-card-mp4-720').click()
  await page.locator('.ex-foot .btn-primary').click()
  const mixedDone = await waitForDone(page, 120_000)
  const mixedInfo = probe(exportPathFor(mixed.folder, mixedDone.fileName))
  expect(mixedInfo.video).toBeTruthy()
  expect(mixedInfo.audio).toBeTruthy()
  expect(mixedInfo.video.width).toBe(1280)
  expect(mixedInfo.video.height).toBe(720)
  expect(Math.abs(mixedInfo.duration - mixedTotal)).toBeLessThan(0.25)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.export-sheet')).not.toHaveClass(/open/)

  // ── Audio-only project exports MP3 ──
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Audio Only')
  await importFixtures(page, ['music.m4a'])
  await waitForAssetsSettled(request, page, 'E2E Audio Only')
  await page.getByRole('button', { name: 'Use music.m4a as the music bed' }).click()
  await expect(page.locator('.clip')).toHaveCount(0)
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  await expect(page.locator('#export-trigger')).toBeEnabled()
  await expect(page.locator('.sb-info')).toContainText('00:04.00')
  const audioProject = await projectByName(request, 'E2E Audio Only')
  await startExport(page)
  await page.locator('#ex-card-mp3').click()
  await page.locator('.ex-foot .btn-primary').click()
  const audioDone = await waitForDone(page, 60_000)
  const audioInfo = probe(exportPathFor(audioProject.folder, audioDone.fileName))
  expect(audioInfo.audio).toBeTruthy()
  expect(audioInfo.video).toBeFalsy()
  expect(Math.abs(audioInfo.duration - 4)).toBeLessThan(0.25)
  await page.getByRole('button', { name: 'Done' }).click()

  // ── Text-only project previews on black and exports MP4 ──
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Text Only')
  await expect(page.locator('.clip')).toHaveCount(0)
  await page.getByRole('button', { name: /Add text/ }).click()
  await expect(page.locator('.overlay-text')).toBeVisible()
  await expect(page.locator('#export-trigger')).toBeEnabled()
  await expect(page.locator('.frame')).toHaveClass(/video-ready/)
  await expect(page.locator('.sb-info')).toContainText('00:05.00')
  const textProject = await projectByName(request, 'E2E Text Only')
  await startExport(page)
  await page.locator('#ex-card-mp4-720').click()
  await page.locator('.ex-foot .btn-primary').click()
  const textDone = await waitForDone(page, 60_000)
  const textInfo = probe(exportPathFor(textProject.folder, textDone.fileName))
  expect(textInfo.video).toBeTruthy()
  expect(textInfo.video.width).toBe(1280)
  expect(textInfo.video.height).toBe(720)
  expect(Math.abs(textInfo.duration - 5)).toBeLessThan(0.25)
  expect(errors).toEqual([])
})
