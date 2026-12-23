import { layout } from '@roughcut/shared'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { fitCuesToCut, parseCaptionFile } from './captions'

export function addTextAtPlayhead(): boolean {
  const project = useProjectStore.getState().project
  if (!project || project.shots.length === 0) {
    pushToast('Add a shot to the cut first')
    return false
  }
  const time = useEditorStore.getState().playheadSec
  const added = useProjectStore.getState().addText(time)
  if (!added) {
    pushToast('That text would start outside the cut')
    return false
  }
  useEditorStore.getState().select({ kind: 'text' })
  pushToast('Text added — drag it on the frame to place it')
  return true
}

export async function importCaptionFile(file: File): Promise<boolean> {
  const project = useProjectStore.getState().project
  if (!project || project.shots.length === 0) {
    pushToast('Add a shot before importing captions')
    return false
  }
  let text: string
  try {
    text = await file.text()
  } catch {
    pushToast("Couldn't read that caption file.")
    return false
  }
  const parsed = parseCaptionFile(text)
  const total = layout(project).total
  const cues = fitCuesToCut(parsed, total)
  if (cues.length === 0) {
    pushToast('No caption lines fit inside this cut.')
    return false
  }
  const imported = useProjectStore.getState().importCaptions(cues)
  if (!imported) {
    pushToast('Those captions match what is already here.')
    return false
  }
  useEditorStore.getState().select({ kind: 'caption' })
  pushToast(`Imported ${cues.length} caption line${cues.length === 1 ? '' : 's'}`)
  return true
}
