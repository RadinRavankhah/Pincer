import { hasTimelineContent, layout } from '@pincer/shared'
import { useEffect } from 'react'
import { flushSave, scheduleSave } from '../lib/autosave'
import {
  deleteSelected,
  jumpToCut,
  splitAtPlayhead,
  stepFrame,
  trimSelectedAt,
} from '../lib/editingCommands'
import { countRender } from '../lib/perf'
import {
  seekPlayhead,
  startCompare,
  stopCompare,
  toggleFullscreen,
  togglePlayback,
} from '../lib/playback'
import { getActivePlayer } from '../lib/player'
import { refreshProjectFromServer } from '../lib/projectActions'
import { hasPendingMedia } from '../lib/sync'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useUiStore } from '../stores/ui'
import { ExportSheet } from './Export/ExportSheet'
import { Inspector } from './Inspector'
import { Library } from './Library'
import { ShortcutsModal } from './ShortcutsModal'
import { StatusBar } from './StatusBar'
import { Timeline } from './Timeline'
import { TopBar } from './TopBar'
import { Viewer } from './Viewer'

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

function nudgeSelected(deltaSeconds: number): boolean {
  const selection = useEditorStore.getState().selection
  const store = useProjectStore.getState()
  const project = store.project
  if (!project || !selection) return false
  if (selection.kind === 'shot') {
    const shot = project.shots.find((candidate) => candidate.id === selection.id)
    return shot ? store.moveShot(shot.id, Math.max(0, shot.start + deltaSeconds)) : false
  }
  if (selection.kind === 'audio') {
    const clip = project.audioClips.find((candidate) => candidate.id === selection.id)
    return clip ? store.moveAudioClip(clip.id, Math.max(0, clip.start + deltaSeconds)) : false
  }
  if (selection.kind === 'text' && project.text) {
    return store.moveText(Math.max(0, project.text.start + deltaSeconds))
  }
  return false
}

export function Editor() {
  countRender('editorRenders')
  const project = useProjectStore((s) => s.project)
  const dirty = useProjectStore((s) => s.dirty)
  const selection = useEditorStore((s) => s.selection)
  const playheadSec = useEditorStore((s) => s.playheadSec)
  const shortcutsOpen = useUiStore((s) => s.shortcutsOpen)
  const projectId = project?.id ?? null
  const pending = project ? hasPendingMedia(project) : false
  const total = project ? layout(project).total : 0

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
          : selection.kind === 'audio'
            ? project.audioClips.some((clip) => clip.id === selection.id)
            : selection.kind === 'text'
              ? Boolean(project.text)
              : Boolean(project.captions?.cues[selection.cueIndex])
    if (!exists) useEditorStore.getState().select(null)
  }, [project, selection])

  useEffect(() => {
    if (playheadSec > total) seekPlayhead(total)
  }, [playheadSec, total])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const ui = useUiStore.getState()
      if (event.key === 'Escape') {
        if (ui.shortcutsOpen) ui.setShortcutsOpen(false)
        else if (useEditorStore.getState().exportOpen) {
          useEditorStore.getState().setExportOpen(false)
        } else useEditorStore.getState().select(null)
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e') {
        event.preventDefault()
        const state = useEditorStore.getState()
        const stateProject = useProjectStore.getState().project
        if (!state.exportOpen && stateProject && hasTimelineContent(stateProject)) {
          const player = getActivePlayer()
          if (player?.isPlaying) player.pause()
          state.setExportOpen(true)
        }
        return
      }
      if (useEditorStore.getState().exportOpen) return
      if (isTypingTarget(event.target)) return

      const projectStore = useProjectStore.getState()
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) projectStore.redo()
        else projectStore.undo()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        projectStore.redo()
        return
      }
      if (
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        event.preventDefault()
        const step = (event.altKey ? 1 : 0.1) * (event.key === 'ArrowLeft' ? -1 : 1)
        nudgeSelected(step)
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return

      switch (event.key) {
        case ' ':
        case 'Spacebar':
          if (
            event.target instanceof HTMLElement &&
            event.target.closest('button, a, input, textarea, select, [role="button"]')
          ) {
            break
          }
          event.preventDefault()
          togglePlayback()
          break
        case 'f':
        case 'F':
          event.preventDefault()
          toggleFullscreen()
          break
        case '\\':
          event.preventDefault()
          if (!event.repeat) startCompare()
          break
        case '?':
          event.preventDefault()
          ui.setShortcutsOpen(!ui.shortcutsOpen)
          break
        case 's':
        case 'S':
          event.preventDefault()
          splitAtPlayhead()
          break
        case 'i':
        case 'I':
          event.preventDefault()
          trimSelectedAt('in')
          break
        case 'o':
        case 'O':
          event.preventDefault()
          trimSelectedAt('out')
          break
        case 'Delete':
          if (deleteSelected()) event.preventDefault()
          break
        case '[':
          event.preventDefault()
          jumpToCut(-1)
          break
        case ']':
          event.preventDefault()
          jumpToCut(1)
          break
        case 'ArrowLeft':
          event.preventDefault()
          stepFrame(-1)
          break
        case 'ArrowRight':
          event.preventDefault()
          stepFrame(1)
          break
        default:
          break
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.key === '\\') stopCompare()
    }
    function onBlur() {
      stopCompare()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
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
      <main className="workspace">
        <Library />
        <div className="stage-wrap">
          <Viewer />
          <Timeline />
        </div>
        <Inspector />
      </main>
      <StatusBar />
      <ExportSheet />
      {shortcutsOpen ? <ShortcutsModal /> : null}
    </div>
  )
}
