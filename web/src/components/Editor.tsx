import { useEffect } from 'react'
import { flushSave, scheduleSave } from '../lib/autosave'
import { refreshProjectFromServer } from '../lib/projectActions'
import { hasPendingMedia } from '../lib/sync'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { Inspector } from './Inspector'
import { Library } from './Library'
import { StatusBar } from './StatusBar'
import { Timeline } from './Timeline'
import { TopBar } from './TopBar'
import { Viewer } from './Viewer'

export function Editor() {
  const project = useProjectStore((s) => s.project)
  const dirty = useProjectStore((s) => s.dirty)
  const selection = useEditorStore((s) => s.selection)
  const projectId = project?.id ?? null
  const pending = project ? hasPendingMedia(project) : false

  // 500 ms debounced autosave; every doc edit creates a new object and resets the timer.
  useEffect(() => {
    if (dirty && project) scheduleSave(500)
  }, [dirty, project])

  // While proxies / sprites / waveforms are building, refresh the doc from the server.
  useEffect(() => {
    if (!pending || !projectId) return
    const timer = window.setInterval(() => {
      void refreshProjectFromServer(projectId, { notify: true })
    }, 900)
    return () => window.clearInterval(timer)
  }, [pending, projectId])

  // Drop selections that point at something removed from the doc.
  useEffect(() => {
    if (!project || !selection) return
    const exists =
      selection.kind === 'shot'
        ? project.shots.some((shot) => shot.id === selection.id)
        : selection.kind === 'asset'
          ? project.assets.some((asset) => asset.id === selection.id)
          : selection.kind === 'music'
            ? Boolean(project.music)
            : selection.kind === 'text'
              ? Boolean(project.text)
              : Boolean(project.captions)
    if (!exists) useEditorStore.getState().select(null)
  }, [project, selection])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') useEditorStore.getState().select(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    function onBeforeUnload() {
      void flushSave()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  if (!project) return null

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <Library />
        <div className="stage-wrap">
          <Viewer />
          <Timeline />
        </div>
        <Inspector />
      </div>
      <StatusBar />
    </div>
  )
}
