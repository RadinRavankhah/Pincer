import { layout } from '@pincer/shared'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { getActivePlayer } from './player'

function totalSeconds(): number {
  const project = useProjectStore.getState().project
  return project ? layout(project).total : 0
}

/** Seek from any UI control: pause, move the store, tell the player and let DOM listeners repaint. */
export function seekPlayhead(seconds: number): void {
  const player = getActivePlayer()
  if (player?.isPlaying) player.pause()
  const clamped = Math.min(totalSeconds(), Math.max(0, Number.isFinite(seconds) ? seconds : 0))
  useEditorStore.getState().setPlayhead(clamped)
  player?.seek(clamped)
}

export function togglePlayback(): void {
  const project = useProjectStore.getState().project
  if (!project || layout(project).total <= 0) {
    pushToast('Add a clip, audio, text or caption first')
    return
  }
  const player = getActivePlayer()
  if (!player) return
  if (player.isPlaying) player.pause()
  else player.play()
}

export function startCompare(): void {
  useEditorStore.getState().setComparing(true)
  getActivePlayer()?.setComparing(true)
}

export function stopCompare(): void {
  if (!useEditorStore.getState().comparing) return
  useEditorStore.getState().setComparing(false)
  getActivePlayer()?.setComparing(false)
}

export function toggleFullscreen(): void {
  void getActivePlayer()?.toggleFullscreen()
}

export function playbackTime(): number {
  const player = getActivePlayer()
  return player ? player.currentTime : useEditorStore.getState().playheadSec
}
