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

async function dragMediaTo(page, assetName, laneSelector, timeSec, options = {}) {
  const row = page.locator('aside.library .media-card').filter({ hasText: assetName }).first()
  await row.scrollIntoViewIfNeeded()
  const handle = row.locator('.media-main')
  const handleBox = await handle.boundingBox()
  const laneBox = await page.locator(laneSelector).boundingBox()
  if (!handleBox || !laneBox) throw new Error(`Missing drag geometry for ${assetName}`)
  const p = await pps(page)
  const targetX = laneBox.x + timeSec * p
  const targetY = laneBox.y + laneBox.height / 2
  if (targetX > laneBox.x + laneBox.width - 2) {
    throw new Error(`Drop target ${timeSec}s falls outside the visible lane`)
  }
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 14, handleBox.y + 10, { steps: 3 })
  await page.mouse.move((handleBox.x + targetX) / 2, (handleBox.y + targetY) / 2, { steps: 6 })
  await page.mouse.move(targetX, targetY, { steps: 8 })
  await expect(page.locator('.media-drag-chip')).toBeVisible()
  await expect(page.locator('.media-drop-ghost')).toBeVisible()
  if (options.invalid) {
    await expect(page.locator('.media-drop-ghost.invalid')).toBeVisible()
  }
  if (options.cancelWithEscape) {
    await page.keyboard.press('Escape')
    await expect(page.locator('.media-drag-chip')).toHaveCount(0)
    await expect(page.locator('.media-drop-ghost')).toHaveCount(0)
    await page.mouse.up()
    return
  }
  await page.mouse.up()
  await expect(page.locator('.media-drag-chip')).toHaveCount(0)
  await expect(page.locator('.media-drop-ghost')).toHaveCount(0)
}

async function dragElementToTime(page, locator, laneLocator, targetTime, options = {}) {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  const laneBox = await laneLocator.boundingBox()
  if (!box || !laneBox) throw new Error('Missing element/lane geometry for timeline drag')
  const p = await pps(page)
  const start = Number.parseFloat(await locator.evaluate((element) => element.style.left)) / p
  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2
  const grabOffset = (startX - laneBox.x) / p - start
  const targetX = laneBox.x + (targetTime + grabOffset) * p
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 8, startY, { steps: 2 })
  await page.mouse.move((startX + targetX) / 2, startY, { steps: 5 })
  await page.mouse.move(targetX, startY, { steps: 8 })
  await expect(page.locator('.tl-move-ghost')).toBeVisible()
  await expect(page.locator('.tl-drag-tip')).toBeVisible()
  const tip = (await page.locator('.tl-drag-tip').innerText()).trim()
  expect(tip).toMatch(/^\d{2}:\d{2}\.\d{2}$/)
  if (options.cancelWithEscape) {
    await page.keyboard.press('Escape')
    await expect(page.locator('.tl-move-ghost')).toBeHidden()
    await expect(page.locator('.tl-drag-tip')).toBeHidden()
    await page.mouse.up()
    return
  }
  await page.mouse.up()
  await expect(page.locator('.tl-move-ghost')).toBeHidden()
  await expect(page.locator('.tl-drag-tip')).toBeHidden()
}

async function trimEdge(page, locator, edge, deltaSeconds) {
  await locator.hover()
  const handle = locator.locator(edge === 'in' ? '.trim.left' : '.trim.right')
  const box = await handle.boundingBox()
  if (!box) throw new Error(`Missing ${edge} trim handle`)
  const p = await pps(page)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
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

const expectClose = (actual, expected, tolerance = 0.08) => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance)
}

test('wave c: media drag-drop, unified timeline drag/trim/snap, Esc cancel, undo, zoom/scroll', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000)
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Wave C')
  await importFixtures(page, ['sample-a.mp4', 'sample-b.mp4', 'music.m4a', 'still.png'])
  await waitForAssetsSettled(request, page, 'E2E Wave C')
  const project = await projectByName(request, 'E2E Wave C')
  const id = project.id

  // Default zoom is the stable 24 px/s and the empty timeline explains itself.
  await expect(page.locator('.timeline')).toHaveAttribute('data-pps', '24.000')
  await expect(page.locator('.tl-lane.video .lane-ghost')).toContainText(
    'add a clip or a still from the media shelf',
  )
  await expect(page.locator('.tl-lane.audio .lane-ghost')).toContainText(
    'drop an audio clip from the media shelf',
  )

  // Drag sample-a from the library to the video lane at 2 s.
  await dragMediaTo(page, 'sample-a.mp4', '.tl-lane.video', 2)
  await expect(page.locator('.clip')).toHaveCount(1)
  await expect(page.locator('.music.source')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Wave C', 1)
  let doc = await waitDoc(request, id, (d) => d.shots.length === 1 && d.audioClips.length === 1)
  const shotA = doc.shots[0]
  const aStart = shotA.start
  expectClose(aStart, 2, 0.12)
  expect(shotA.srcOut - shotA.srcIn).toBe(3)
  expect(doc.audioClips[0]).toMatchObject({ assetId: shotA.assetId, linkedShotId: shotA.id })
  expectClose(doc.audioClips[0].start, aStart, 0.01)

  // Invalid collision drop: red ghost while held, nothing changes on release.
  await dragMediaTo(page, 'sample-b.mp4', '.tl-lane.video', 3, { invalid: true })
  await expect(page.locator('.clip')).toHaveCount(1)
  await page.waitForTimeout(800)
  expect((await projectDoc(request, id)).shots.length).toBe(1)

  // Esc cancels a library drag exactly (music never reaches the audio lane).
  await dragMediaTo(page, 'music.m4a', '.tl-lane.audio', 3, { cancelWithEscape: true })
  await expect(page.locator('.music:not(.source)')).toHaveCount(0)
  await page.waitForTimeout(600)
  expect((await projectDoc(request, id)).audioClips.length).toBe(1)

  // Valid drops: sample-b at 7 s (gap stays black), music at 3 s, still at 12 s.
  await dragMediaTo(page, 'sample-b.mp4', '.tl-lane.video', 7)
  await expect(page.locator('.clip')).toHaveCount(2)
  await waitForShotCount(request, 'E2E Wave C', 2)
  doc = await waitDoc(request, id, (d) => d.shots.length === 2 && d.audioClips.length === 2)
  const shotB = doc.shots[1]
  expectClose(shotB.start, 7, 0.12)
  expect(shotB.srcOut - shotB.srcIn).toBe(2)
  expect(shotB.start - (shotA.start + 3)).toBeGreaterThan(1)

  await dragMediaTo(page, 'music.m4a', '.tl-lane.audio', 3)
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  doc = await waitDoc(request, id, (d) => d.audioClips.some((clip) => clip.role === 'music'))
  const music = doc.audioClips.find((clip) => clip.role === 'music')
  expectClose(music.start, 3, 0.12)
  expect(music.linkedShotId).toBeNull()
  expect(music.role).toBe('music')

  await dragMediaTo(page, 'still.png', '.tl-lane.video', 12)
  await expect(page.locator('.clip.still')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Wave C', 3)
  doc = await waitDoc(request, id, (d) => d.shots.length === 3)
  const still = doc.shots[2]
  expectClose(still.start, 12, 0.12)
  expect(still.srcOut).toBe(4)
  expectClose(totalDuration(doc), 16, 0.12)

  // Move the first video to 0 s (linked audio follows), then undo in one step.
  const clipA = page.locator(`.clip[data-shot-id="${shotA.id}"]`)
  await dragElementToTime(page, clipA, page.locator('.tl-lane.video'), 0)
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots.find((s) => s.id === shotA.id).start) < 0.03 &&
      Math.abs(linkedAudio(d, shotA.id).start) < 0.03,
  )
  expect(linkedAudio(doc, shotA.id).linkedShotId).toBe(shotA.id)
  await page.keyboard.press('Control+z')
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots.find((s) => s.id === shotA.id).start - aStart) < 0.05 &&
      Math.abs(linkedAudio(d, shotA.id).start - aStart) < 0.05,
  )

  // Snap shot B's start to shot A's end (5 s) — a touching boundary.
  const clipB = page.locator(`.clip[data-shot-id="${shotB.id}"]`)
  await dragElementToTime(page, clipB, page.locator('.tl-lane.video'), 5.12)
  doc = await waitDoc(
    request,
    id,
    (d) => Math.abs(d.shots.find((s) => s.id === shotB.id).start - 5) < 0.001,
  )
  expectClose(linkedAudio(doc, shotB.id).start, 5, 0.01)
  await expect(page.locator('.gap-chip').first()).toBeVisible()

  // Music snaps to the 0.1 s grid, then trims from its right edge.
  const musicBlock = page.locator('.music:not(.source)')
  await dragElementToTime(page, musicBlock, page.locator('.tl-lane.audio'), 6.06)
  doc = await waitDoc(
    request,
    id,
    (d) => Math.abs(d.audioClips.find((c) => c.role === 'music').start - 6.1) < 0.011,
  )
  await trimEdge(page, musicBlock, 'out', -1)
  doc = await waitDoc(request, id, (d) => {
    const clip = d.audioClips.find((c) => c.role === 'music')
    return clip && clip.srcOut < 3.2 && clip.srcOut > 2.8
  })
  const trimmedMusic = doc.audioClips.find((clip) => clip.role === 'music')
  expectClose(trimmedMusic.start, 6.1, 0.02)
  expectClose(trimmedMusic.srcOut, 3, 0.15)

  // Text: add at the playhead, drag, and trim both edges.
  await page.getByRole('button', { name: /Add text/ }).click()
  await expect(page.locator('.txt-block')).toBeVisible()
  await expect(page.locator('.overlay-text')).toBeVisible()
  const textBlock = page.locator('.txt-block')
  const textLane = page.locator('.tl-row.text .tl-lane.text').first()
  await dragElementToTime(page, textBlock, textLane, 4)
  doc = await waitDoc(
    request,
    id,
    (d) => d.text && Math.abs(d.text.start - 4) < 0.06 && Math.abs(d.text.end - 9) < 0.06,
  )
  await seekRuler(page, 4.5)
  await expect(page.locator('.overlay-text')).toBeVisible()
  await trimEdge(page, textBlock, 'out', -1)
  doc = await waitDoc(request, id, (d) => d.text && Math.abs(d.text.end - 8) < 0.15)
  await trimEdge(page, textBlock, 'in', 1)
  doc = await waitDoc(
    request,
    id,
    (d) => d.text && Math.abs(d.text.start - 5) < 0.12 && Math.abs(d.text.end - 8) < 0.15,
  )
  await seekRuler(page, 5.5)
  await expect(page.locator('.overlay-text')).toBeVisible()

  // Captions: import SRT, drag cue 2, trim cue 1's right edge.
  await page
    .locator('aside.library input[type=file][accept*=".srt"]')
    .setInputFiles(fixture('captions.srt'))
  await expect(page.locator('.cap-block')).toHaveCount(2)
  await waitDoc(request, id, (d) => d.captions?.cues.length === 2)
  const captionLane = page.locator('.tl-row.text .tl-lane.text').last()
  await dragElementToTime(page, page.locator('.cap-block').nth(1), captionLane, 13)
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.captions.cues[1].start - 13) < 0.06 &&
      Math.abs(d.captions.cues[1].end - 15) < 0.06,
  )
  await trimEdge(page, page.locator('.cap-block').first(), 'out', 1)
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.captions.cues[0].end - 3) < 0.12 && Math.abs(d.captions.cues[1].start - 13) < 0.06,
  )

  // Move still with both edges: extend out by 1 s, then trim in by 1 s.
  const stillBlock = page.locator('.clip.still')
  await trimEdge(page, stillBlock, 'out', 1)
  doc = await waitDoc(
    request,
    id,
    (d) => Math.abs(d.shots.find((s) => s.id === still.id).srcOut - 5) < 0.15,
  )
  await trimEdge(page, stillBlock, 'in', 1)
  doc = await waitDoc(request, id, (d) => {
    const s = d.shots.find((shot) => shot.id === still.id)
    return Math.abs(s.start - 13) < 0.12 && Math.abs(s.srcOut - s.srcIn - 4) < 0.25
  })

  // Linked audio moves with its shot; after unlink the shot moves alone.
  const audioA = linkedAudio(doc, shotA.id)
  await dragElementToTime(page, clipA, page.locator('.tl-lane.video'), 8)
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots.find((s) => s.id === shotA.id).start - 8) < 0.06 &&
      Math.abs(linkedAudio(d, shotA.id).start - 8) < 0.06,
  )
  await page.locator(`[data-audio-id="${audioA.id}"]`).click()
  await page.getByRole('button', { name: 'Unlink audio' }).click()
  doc = await waitDoc(request, id, (d) => {
    const clip = d.audioClips.find((c) => c.id === audioA.id)
    return clip && clip.linkedShotId === null
  })
  await dragElementToTime(page, clipA, page.locator('.tl-lane.video'), 17)
  doc = await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.shots.find((s) => s.id === shotA.id).start - 17) < 0.06 &&
      Math.abs(d.audioClips.find((c) => c.id === audioA.id).start - 8) < 0.06,
  )

  // Move the unlinked audio on its own, then undo that one edit.
  const audioABlock = page.locator(`[data-audio-id="${audioA.id}"]`)
  await dragElementToTime(page, audioABlock, page.locator('.tl-lane.audio'), 2)
  doc = await waitDoc(
    request,
    id,
    (d) => Math.abs(d.audioClips.find((c) => c.id === audioA.id).start - 2) < 0.06,
  )
  await page.keyboard.press('Control+z')
  doc = await waitDoc(
    request,
    id,
    (d) => Math.abs(d.audioClips.find((c) => c.id === audioA.id).start - 8) < 0.06,
  )

  // Esc cancels an in-flight timeline drag and changes nothing.
  await dragElementToTime(page, stillBlock, page.locator('.tl-lane.video'), 15.3, {
    cancelWithEscape: true,
  })
  await page.waitForTimeout(850)
  doc = await projectDoc(request, id)
  expectClose(doc.shots.find((s) => s.id === still.id).start, 13, 0.05)

  // Zoom in creates horizontal overflow; wheel scrolls; Fit resets to the whole cut.
  const defaultPps = await pps(page)
  expect(defaultPps).toBe(24)
  const zoomIn = page.getByRole('button', { name: 'Zoom in' })
  await zoomIn.click()
  await zoomIn.click()
  await zoomIn.click()
  await zoomIn.click()
  const zoomedPps = await pps(page)
  expect(zoomedPps).toBeGreaterThan(defaultPps * 2.4)
  const metrics = await page.locator('.tl-scroll').evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }))
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth + 100)
  await page.locator('.tl-scroll').hover()
  await page.mouse.wheel(320, 0)
  await expect
    .poll(() => page.locator('.tl-scroll').evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Fit', exact: true }).click()
  const fitPps = await pps(page)
  expect(fitPps).toBeLessThan(zoomedPps)
  expect(fitPps).toBeGreaterThanOrEqual(defaultPps)
  await expect(page.locator('.timeline')).toHaveAttribute('data-pps', fitPps.toFixed(3))
  const lastClip = page.locator('.clip').last()
  const visible = await lastClip.evaluate((element) => {
    const scroll = element.closest('.tl-scroll').getBoundingClientRect()
    const box = element.getBoundingClientRect()
    return box.left >= scroll.left && box.right <= scroll.right + 1
  })
  expect(visible).toBe(true)

  expect(errors).toEqual([])
})

test('wave c follow-ups: delete semantics and zoom/trim media scaling', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const errors = trackErrors(page)
  await openApp(page)
  await ensurePicker(page)
  await createProjectUI(page, 'E2E Fixes')
  await importFixtures(page, ['sample-a.mp4', 'music.m4a'])
  await waitForAssetsSettled(request, page, 'E2E Fixes')
  const project = await projectByName(request, 'E2E Fixes')
  const id = project.id

  await page.getByRole('button', { name: 'Add sample-a.mp4 to the cut' }).click()
  await expect(page.locator('.clip')).toHaveCount(1)
  await expect(page.locator('.music.source')).toHaveCount(1)
  await waitForShotCount(request, 'E2E Fixes', 1)
  let doc = await waitDoc(request, id, (d) => d.shots.length === 1 && d.audioClips.length === 1)
  const audioId = doc.audioClips[0].id
  const sourceBlock = page.locator(`[data-audio-id="${audioId}"]`)
  await expect(sourceBlock.locator('.trim')).toHaveCount(0)

  // Linked audio: Delete is blocked, Inspector only offers Unlink (no Remove).
  await sourceBlock.click()
  await expect(page.locator('.inspector')).toContainText('Unlink audio')
  await expect(page.getByRole('button', { name: 'Remove audio clip' })).toHaveCount(0)
  await page.keyboard.press('Delete')
  await expect(page.locator('#toastRoot')).toContainText('Unlink this audio first')
  await expect(page.locator('.clip')).toHaveCount(1)
  await expect(page.locator('.music.source')).toHaveCount(1)
  await page.waitForTimeout(700)
  doc = await projectDoc(request, id)
  expect(doc.shots).toHaveLength(1)
  expect(doc.audioClips).toHaveLength(1)
  expect(doc.audioClips[0].linkedShotId).toBe(doc.shots[0].id)

  // Deleting the shot cascades its linked audio; one Undo restores both.
  await page.locator('.clip').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.clip')).toHaveCount(0)
  await expect(page.locator('.music')).toHaveCount(0)
  await waitDoc(request, id, (d) => d.shots.length === 0 && d.audioClips.length === 0)
  await page.keyboard.press('Control+z')
  await waitDoc(request, id, (d) => d.shots.length === 1 && d.audioClips.length === 1)
  await expect(page.locator('.clip')).toHaveCount(1)
  await expect(page.locator('.music.source')).toHaveCount(1)

  // Unlink → Remove button appears → Delete removes only the audio clip.
  await sourceBlock.click()
  await page.getByRole('button', { name: 'Unlink audio' }).click()
  await waitDoc(request, id, (d) => d.audioClips[0]?.linkedShotId === null)
  await expect(page.getByRole('button', { name: 'Remove audio clip' })).toHaveCount(1)
  await sourceBlock.click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.music.source')).toHaveCount(0)
  await expect(page.locator('.clip')).toHaveCount(1)
  await waitDoc(request, id, (d) => d.audioClips.length === 0 && d.shots.length === 1)

  // Text overlay Delete.
  await page.getByRole('button', { name: /Add text/ }).click()
  await expect(page.locator('.txt-block')).toHaveCount(1)
  await expect(page.locator('.overlay-text')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(page.locator('.txt-block')).toHaveCount(0)
  await waitDoc(request, id, (d) => d.text === null)

  // Music clip Delete.
  const addMusic = page.getByRole('button', { name: 'Use music.m4a as the music bed' })
  await addMusic.click()
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  await page.locator('.music:not(.source)').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.music:not(.source)')).toHaveCount(0)
  await waitDoc(request, id, (d) => d.audioClips.length === 0)

  // ── Zoom + trim scaling: video sprite and audio waveform share source geometry ──
  await dragMediaTo(page, 'music.m4a', '.tl-lane.audio', 0.02)
  await expect(page.locator('.music:not(.source)')).toHaveCount(1)
  await waitDoc(
    request,
    id,
    (d) =>
      Math.abs((d.audioClips.find((clip) => clip.role === 'music')?.srcOut ?? 0) - 4) < 0.01 &&
      Math.abs(d.audioClips.find((clip) => clip.role === 'music')?.start ?? 0) < 0.01,
  )
  const videoClip = page.locator('.clip').first()
  const musicClip = page.locator('.music:not(.source)').first()
  const videoBg = async () => ({
    size: await videoClip.evaluate((element) => element.style.backgroundSize),
    pos: await videoClip.evaluate((element) => element.style.backgroundPosition),
    width: Number.parseFloat(await videoClip.evaluate((element) => element.style.width)),
  })
  const musicGeom = async () => ({
    trackWidth: Number.parseFloat(
      await musicClip.locator('.music-wave-track').evaluate((element) => element.style.width),
    ),
    trackLeft: Number.parseFloat(
      await musicClip.locator('.music-wave-track').evaluate((element) => element.style.left),
    ),
    clipWidth: Number.parseFloat(await musicClip.evaluate((element) => element.style.width)),
  })

  await expect(page.locator('.timeline')).toHaveAttribute('data-pps', '24.000')
  let bg = await videoBg()
  expect(Number.parseFloat(bg.size)).toBeCloseTo(72, 1)
  expect(Number.parseFloat(bg.pos)).toBeCloseTo(0, 1)
  expect(bg.width).toBeCloseTo(70, 1)
  let ag = await musicGeom()
  expect(ag.trackWidth).toBeCloseTo(96, 1)
  expect(ag.trackLeft).toBeCloseTo(0, 1)
  expect(ag.clipWidth).toBeCloseTo(96, 1)
  await expect(page.locator('.music:not(.source) .music-meta')).toHaveCount(1)

  // Zoom in: both the video filmstrip and the audio track grow with pxPerSec.
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(page.locator('.timeline')).toHaveAttribute('data-pps', '31.000')
  bg = await videoBg()
  expect(Number.parseFloat(bg.size)).toBeCloseTo(93, 1)
  ag = await musicGeom()
  expect(ag.trackWidth).toBeCloseTo(124, 1)
  expect(ag.clipWidth).toBeCloseTo(124, 1)
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await expect(page.locator('.timeline')).toHaveAttribute('data-pps', '24.000')
  bg = await videoBg()
  expect(Number.parseFloat(bg.size)).toBeCloseTo(72, 1)

  // Video right trim crops the end: clip width shrinks, background stays fixed.
  await trimEdge(page, videoClip, 'out', -0.5)
  await waitDoc(
    request,
    id,
    (d) => Math.abs(d.shots[0].srcOut - 2.5) < 0.11 && d.shots[0].srcIn === 0,
  )
  bg = await videoBg()
  expect(Number.parseFloat(bg.size)).toBeCloseTo(72, 1)
  expect(Number.parseFloat(bg.pos)).toBeCloseTo(0, 1)
  expect(bg.width).toBeCloseTo(58, 1)

  // Video left trim crops the start: offset shifts, background width stays fixed.
  await trimEdge(page, videoClip, 'in', 0.5)
  await waitDoc(
    request,
    id,
    (d) => Math.abs(d.shots[0].srcIn - 0.5) < 0.11 && Math.abs(d.shots[0].srcOut - 2.5) < 0.11,
  )
  bg = await videoBg()
  expect(Number.parseFloat(bg.size)).toBeCloseTo(72, 1)
  expect(Number.parseFloat(bg.pos)).toBeCloseTo(-12, 1)
  expect(bg.width).toBeCloseTo(46, 1)

  // Audio right trim crops the end: clip narrows, fixed track width/offset unchanged.
  await trimEdge(page, musicClip, 'out', -0.5)
  await waitDoc(
    request,
    id,
    (d) =>
      Math.abs(d.audioClips.find((clip) => clip.role === 'music').srcOut - 3.5) < 0.11 &&
      d.audioClips.find((clip) => clip.role === 'music').srcIn === 0,
  )
  ag = await musicGeom()
  expect(ag.trackWidth).toBeCloseTo(96, 1)
  expect(ag.trackLeft).toBeCloseTo(0, 1)
  expect(ag.clipWidth).toBeCloseTo(84, 1)
  await expect(page.locator('.music:not(.source) .music-meta')).toHaveCount(0)

  // Audio left trim crops the start: track offset shifts, width stays fixed.
  await trimEdge(page, musicClip, 'in', 0.5)
  const musicDoc = await waitDoc(
    request,
    id,
    (d) => Math.abs(d.audioClips.find((clip) => clip.role === 'music').srcIn - 0.5) < 0.11,
  )
  ag = await musicGeom()
  expect(ag.trackWidth).toBeCloseTo(96, 1)
  expect(ag.trackLeft).toBeCloseTo(-12, 1)
  expect(ag.clipWidth).toBeCloseTo(72, 1)
  const finalMusic = musicDoc.audioClips.find((clip) => clip.role === 'music')
  expectClose(finalMusic.start, 0.5, 0.11)
  expectClose(finalMusic.srcOut, 3.5, 0.11)

  expect(errors).toEqual([])
})
