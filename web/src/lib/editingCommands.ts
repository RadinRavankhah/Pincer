import { layout } from '@pincer/shared'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { seekPlayhead } from './playback'
import { jumpCut } from './timelineMath'

export function splitAtPlayhead(): string | null {
  const time = useEditorStore.getState().playheadSec
  const rightId = useProjectStore.getState().splitAt(time)
  if (!rightId) {
    pushToast('Park the playhead inside a shot, leaving at least 0.3 s on both sides.')
    return null
  }
  useEditorStore.getState().select({ kind: 'shot', id: rightId })
  pushToast('Shot split — both halves trim independently')
  return rightId
}

export function trimSelectedAt(edge: 'in' | 'out'): boolean {
  const selection = useEditorStore.getState().selection
  if (selection?.kind !== 'shot') {
    pushToast('Select a shot on the timeline first.')
    return false
  }
  const changed = useProjectStore
    .getState()
    .trimAt(selection.id, edge, useEditorStore.getState().playheadSec)
  if (!changed) {
    pushToast('Park the playhead over this shot, leaving at least 0.3 s of source.')
  }
  return changed
}

export function removeSelectedShot(): boolean {
  const selection = useEditorStore.getState().selection
  if (selection?.kind !== 'shot') return false
  useProjectStore.getState().removeShot(selection.id)
  useEditorStore.getState().select(null)
  pushToast('Shot removed', {
    actionLabel: 'Undo',
    onAction: () => useProjectStore.getState().undo(),
  })
  return true
}

export function stepFrame(direction: -1 | 1): void {
  const project = useProjectStore.getState().project
  if (!project) return
  const total = layout(project).total
  const current = useEditorStore.getState().playheadSec
  seekPlayhead(Math.min(total, Math.max(0, current + direction / 30)))
}

export function jumpToCut(direction: -1 | 1): void {
  const project = useProjectStore.getState().project
  if (!project) return
  const editor = useEditorStore.getState()
  seekPlayhead(jumpCut(layout(project), editor.playheadSec, direction))
}

export function deleteSelected(): boolean {
  const selection = useEditorStore.getState().selection
  if (!selection) return false
  if (selection.kind === 'shot') return removeSelectedShot()
  const store = useProjectStore.getState()
  const project = store.project
  if (!project) return false
  if (selection.kind === 'audio') {
    const clip = project.audioClips.find((candidate) => candidate.id === selection.id)
    if (!clip) return false
    if (clip.linkedShotId !== null) {
      pushToast('Unlink this audio first to remove it without deleting the video.')
      return true
    }
    if (!store.removeAudioClip(clip.id)) return false
    useEditorStore.getState().select(null)
    pushToast(clip.role === 'music' ? 'Music clip removed' : 'Audio clip removed', {
      actionLabel: 'Undo',
      onAction: () => useProjectStore.getState().undo(),
    })
    return true
  }
  if (selection.kind === 'text') {
    if (!project.text || !store.removeText()) return false
    useEditorStore.getState().select(null)
    pushToast('Text overlay removed', {
      actionLabel: 'Undo',
      onAction: () => useProjectStore.getState().undo(),
    })
    return true
  }
  if (selection.kind === 'caption') {
    if (!project.captions?.cues[selection.cueIndex]) return false
    if (!store.removeCaptionCue(selection.cueIndex)) return false
    useEditorStore.getState().select(null)
    pushToast(`Caption line ${selection.cueIndex + 1} removed`, {
      actionLabel: 'Undo',
      onAction: () => useProjectStore.getState().undo(),
    })
    return true
  }
  return false
}
