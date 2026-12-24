import { type Asset, DEFAULT_STILL_DURATION } from '@pincer/shared'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { mediaUrl } from './api'
import { fmtMinSec } from './format'

export const MEDIA_DRAG_EVENT = 'pincer:media-drag'

export interface MediaDragDetail {
  asset: Asset
  phase: 'move' | 'drop' | 'cancel'
  x?: number
  y?: number
}

const DRAG_THRESHOLD = 6

function plannedLabel(asset: Asset): string {
  if (asset.kind === 'image') return `${DEFAULT_STILL_DURATION.toFixed(1)} s still`
  return `${fmtMinSec(asset.duration)} · ${asset.kind === 'audio' ? 'audio' : 'video'}`
}

function makeChip(asset: Asset, projectId: string): HTMLElement {
  const chip = document.createElement('div')
  chip.className = `media-drag-chip kind-${asset.kind}`
  const thumb = document.createElement('span')
  thumb.className = `media-drag-thumb ${asset.kind}`
  if (asset.kind === 'image') {
    thumb.style.backgroundImage = `url("${mediaUrl(projectId, asset.id, 'file')}")`
  } else if (asset.kind === 'video' && asset.sprite.state === 'ready') {
    thumb.style.backgroundImage = `url("${mediaUrl(projectId, asset.id, 'sprite')}")`
    thumb.style.backgroundSize = '1000% 100%'
    thumb.style.backgroundPosition = '0% 0%'
  } else {
    thumb.textContent = asset.kind === 'audio' ? '♪' : '▶'
  }
  const words = document.createElement('span')
  words.className = 'media-drag-words'
  const name = document.createElement('span')
  name.className = 'media-drag-name'
  name.textContent = asset.name
  const plan = document.createElement('span')
  plan.className = 'media-drag-plan'
  plan.textContent = `${plannedLabel(asset)} — drop on the timeline`
  words.append(name, plan)
  chip.append(thumb, words)
  return chip
}

/**
 * Pointer-based media row drag. Call from a row's onPointerDown (buttons excluded by caller).
 * Emits window MEDIA_DRAG_EVENT move/drop/cancel details; the Timeline resolves lane + snapped time.
 */
export function startMediaDrag(
  event: ReactPointerEvent<HTMLElement>,
  asset: Asset,
  projectId: string,
): void {
  if (event.button !== 0) return
  const startX = event.clientX
  const startY = event.clientY
  let started = false
  let chip: HTMLElement | null = null
  const moveChip = (x: number, y: number) => {
    if (chip) chip.style.transform = `translate3d(${x + 14}px, ${y + 14}px, 0)`
  }
  const emit = (detail: MediaDragDetail) => {
    window.dispatchEvent(new CustomEvent<MediaDragDetail>(MEDIA_DRAG_EVENT, { detail }))
  }
  const cleanup = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onKey)
    document.body.classList.remove('dragging-media')
    chip?.remove()
    chip = null
  }
  const cancel = () => {
    if (started) emit({ asset, phase: 'cancel' })
    cleanup()
  }
  function begin(x: number, y: number) {
    started = true
    document.body.classList.add('dragging-media')
    chip = makeChip(asset, projectId)
    document.body.appendChild(chip)
    moveChip(x, y)
  }
  function onMove(pointerEvent: PointerEvent) {
    const dx = pointerEvent.clientX - startX
    const dy = pointerEvent.clientY - startY
    if (!started) {
      if (Math.hypot(dx, dy) <= DRAG_THRESHOLD) return
      begin(pointerEvent.clientX, pointerEvent.clientY)
    }
    pointerEvent.preventDefault()
    moveChip(pointerEvent.clientX, pointerEvent.clientY)
    emit({ asset, phase: 'move', x: pointerEvent.clientX, y: pointerEvent.clientY })
  }
  function onUp(pointerEvent: PointerEvent) {
    if (started) {
      emit({ asset, phase: 'drop', x: pointerEvent.clientX, y: pointerEvent.clientY })
    }
    cleanup()
  }
  function onCancel() {
    cancel()
  }
  function onKey(keyEvent: KeyboardEvent) {
    if (keyEvent.key !== 'Escape' || !started) return
    keyEvent.preventDefault()
    cancel()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('keydown', onKey)
}
