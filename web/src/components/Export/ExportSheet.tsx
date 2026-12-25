import { type ExportPresetId, layout } from '@pincer/shared'
import { useEffect, useRef, useState } from 'react'
import {
  cancelExportJob,
  type ExportProgressInfo,
  type ExportStatusResponse,
  type ExportStreamEvent,
  exportEventsUrl,
  getExportStatus,
  startExportJob,
} from '../../lib/api'
import { flushSave } from '../../lib/autosave'
import { exportEstimate, exportResolution } from '../../lib/exportMath'
import { messageOf, revealProjectFile } from '../../lib/projectActions'
import { useEditorStore } from '../../stores/editor'
import { useProjectStore } from '../../stores/project'
import { useSystemStore } from '../../stores/system'
import { pushToast } from '../../stores/ui'
import { ExportConfig } from './ExportConfig'
import { ExportDone, type ExportDoneData } from './ExportDone'
import { ExportProgress } from './ExportProgress'

type View = 'config' | 'progress' | 'done' | 'error'

interface ErrorData {
  message: string
  tail: string
}

interface RunInfo {
  presetId: ExportPresetId
  total: number
  fast: boolean
  resolution: string
}

const ZERO_PROGRESS: ExportProgressInfo = {
  pct: 0,
  frame: 0,
  fps: 0,
  speed: 0,
  etaSeconds: 0,
  outTime: 0,
}

export function ExportSheet() {
  const exportOpen = useEditorStore((s) => s.exportOpen)
  const project = useProjectStore((s) => s.project)
  const folder = useProjectStore((s) => s.folder)
  const calibration = useSystemStore((s) => s.config.exportCalibration)
  const [view, setView] = useState<View>('config')
  const [starting, setStarting] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [run, setRun] = useState<RunInfo | null>(null)
  const [progress, setProgress] = useState<ExportProgressInfo | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const [showLog, setShowLog] = useState(false)
  const [done, setDone] = useState<ExportDoneData | null>(null)
  const [error, setError] = useState<ErrorData | null>(null)

  const openRef = useRef(exportOpen)
  const projectRef = useRef(project)
  const viewRef = useRef(view)
  const jobIdRef = useRef<string | null>(null)
  const runRef = useRef(false)
  const esRef = useRef<EventSource | null>(null)
  const firstCardRef = useRef<HTMLButtonElement | null>(null)
  const wasOpenRef = useRef(false)
  openRef.current = exportOpen
  projectRef.current = project
  viewRef.current = view

  const total = project ? layout(project).total : 0

  function stopStream() {
    esRef.current?.close()
    esRef.current = null
  }

  function refreshCalibration() {
    void useSystemStore
      .getState()
      .refreshSystem()
      .catch(() => undefined)
  }

  function applyStatusSnapshot(status: ExportStatusResponse, pid: string, jid: string) {
    if (jobIdRef.current !== jid) return
    if (status.state === 'running') {
      if (status.progress) setProgress(status.progress)
      stopStream()
      window.setTimeout(() => {
        if (jobIdRef.current === jid && openRef.current && runRef.current) openStream(pid, jid)
      }, 600)
      return
    }
    if (status.state === 'done' && status.file && status.sizeBytes !== undefined) {
      stopStream()
      runRef.current = false
      setProgress((previous) => ({ ...(previous ?? ZERO_PROGRESS), pct: 100 }))
      setDone({
        file: status.file,
        sizeBytes: status.sizeBytes,
        duration: status.duration ?? 0,
      })
      setView('done')
      refreshCalibration()
      return
    }
    if (status.state === 'failed') {
      stopStream()
      runRef.current = false
      setError({ message: status.error ?? 'The export failed.', tail: status.tail ?? '' })
      setView('error')
    }
  }

  function handleStreamEvent(data: ExportStreamEvent, jid: string) {
    if (jobIdRef.current !== jid) return
    if (data.type === 'progress') {
      setProgress(data)
      return
    }
    if (data.type === 'log') {
      setLogs((previous) => [...previous, data.line].slice(-160))
      return
    }
    if (data.type === 'done') {
      stopStream()
      runRef.current = false
      setProgress((previous) => ({ ...(previous ?? ZERO_PROGRESS), pct: 100 }))
      setDone({ file: data.file, sizeBytes: data.sizeBytes, duration: data.duration })
      setView('done')
      refreshCalibration()
      return
    }
    if (data.type === 'error') {
      stopStream()
      runRef.current = false
      setError({ message: data.message, tail: data.tail })
      setView('error')
      return
    }
    if (data.type === 'cancelled') {
      stopStream()
      runRef.current = false
      jobIdRef.current = null
      setRun(null)
      setProgress(null)
      setLogs([])
      setShowLog(false)
      setView('config')
      pushToast('Export canceled — nothing was written')
    }
  }

  function openStream(pid: string, jid: string) {
    stopStream()
    const es = new EventSource(exportEventsUrl(pid, jid))
    esRef.current = es
    es.onmessage = (event) => {
      if (esRef.current !== es) return
      let data: ExportStreamEvent
      try {
        data = JSON.parse(String(event.data)) as ExportStreamEvent
      } catch {
        return
      }
      if (data && typeof data === 'object' && 'type' in data) handleStreamEvent(data, jid)
    }
    es.onerror = () => {
      if (esRef.current !== es) return
      if (es.readyState === EventSource.CLOSED) {
        void getExportStatus(pid, jid)
          .then((status) => applyStatusSnapshot(status, pid, jid))
          .catch(() => {
            if (jobIdRef.current !== jid || !runRef.current) return
            stopStream()
            runRef.current = false
            setError({
              message: 'Lost the connection to the export job.',
              tail: 'The export may still be running in the local server.',
            })
            setView('error')
          })
      }
    }
  }

  async function handleStart() {
    if (starting || runRef.current || !project) return
    if (layout(project).total <= 0) {
      pushToast('Add a clip, audio, text or caption before exporting')
      return
    }
    const pid = project.id
    setStarting(true)
    try {
      await flushSave()
      const afterSave = useProjectStore.getState()
      if (afterSave.dirty) {
        pushToast("Couldn't save your latest changes before exporting.", { durationMs: 5200 })
        return
      }
      const current = projectRef.current
      if (!current) return
      const estimate = exportEstimate(
        current,
        layout(current).total,
        current.export.presetId,
        useSystemStore.getState().config.exportCalibration,
      )
      const info: RunInfo = {
        presetId: current.export.presetId,
        total: layout(current).total,
        fast: estimate.fast,
        resolution: exportResolution(current.canvas.ratio, current.export.presetId),
      }
      const { jobId } = await startExportJob(pid, current.export.presetId)
      if (!openRef.current || !useEditorStore.getState().exportOpen) {
        await cancelExportJob(pid, jobId).catch(() => undefined)
        pushToast('Export canceled — nothing was written')
        return
      }
      jobIdRef.current = jobId
      runRef.current = true
      setRun(info)
      setProgress(null)
      setLogs([])
      setShowLog(false)
      setDone(null)
      setError(null)
      setView('progress')
      openStream(pid, jobId)
    } catch (caught) {
      pushToast(messageOf(caught), { durationMs: 5200 })
    } finally {
      setStarting(false)
    }
  }

  async function handleCancel() {
    if (canceling) return
    const pid = projectRef.current?.id
    const jid = jobIdRef.current
    if (!pid || !jid) return
    setCanceling(true)
    stopStream()
    jobIdRef.current = null
    runRef.current = false
    try {
      const result = await cancelExportJob(pid, jid)
      if (result.state === 'done') {
        const status = await getExportStatus(pid, jid).catch(() => null)
        if (status?.state === 'done' && status.file && status.sizeBytes !== undefined) {
          setDone({
            file: status.file,
            sizeBytes: status.sizeBytes,
            duration: status.duration ?? 0,
          })
          setView('done')
          setCanceling(false)
          return
        }
      }
      setRun(null)
      setProgress(null)
      setLogs([])
      setShowLog(false)
      setView('config')
      pushToast('Export canceled — nothing was written')
    } catch (caught) {
      pushToast(messageOf(caught), { durationMs: 5200 })
      setView('config')
    } finally {
      setCanceling(false)
    }
  }

  async function handleReveal(relativePath: string) {
    await revealProjectFile(relativePath)
  }

  useEffect(() => {
    if (exportOpen) {
      wasOpenRef.current = true
      if (viewRef.current !== 'config') return undefined
      const timer = window.setTimeout(() => {
        firstCardRef.current?.focus({ preventScroll: true })
      }, 80)
      return () => window.clearTimeout(timer)
    }
    const shouldReturnFocus = wasOpenRef.current
    wasOpenRef.current = false
    esRef.current?.close()
    esRef.current = null
    const pid = projectRef.current?.id
    const jid = jobIdRef.current
    const wasRunning = runRef.current
    jobIdRef.current = null
    runRef.current = false
    if (pid && jid && wasRunning) {
      void cancelExportJob(pid, jid)
        .then(() => pushToast('Export canceled — nothing was written'))
        .catch(() => undefined)
    }
    setView('config')
    setRun(null)
    setProgress(null)
    setLogs([])
    setShowLog(false)
    setDone(null)
    setError(null)
    setStarting(false)
    setCanceling(false)
    if (shouldReturnFocus) {
      window.setTimeout(() => {
        document.getElementById('export-trigger')?.focus({ preventScroll: true })
      }, 0)
    }
    return undefined
  }, [exportOpen])

  useEffect(() => {
    if (!exportOpen) return
    if (view !== 'done' && view !== 'error') return
    const timer = window.setTimeout(() => {
      const selector =
        view === 'done'
          ? '.export-sheet .ex-foot .btn-primary'
          : '.export-sheet .ex-foot .btn-secondary'
      document.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [exportOpen, view])

  useEffect(() => {
    return () => {
      esRef.current?.close()
      esRef.current = null
      const jid = jobIdRef.current
      const pid = projectRef.current?.id
      if (pid && jid && runRef.current) {
        void cancelExportJob(pid, jid).catch(() => undefined)
      }
    }
  }, [])

  if (!project) return null

  return (
    <aside
      id="export-sheet"
      className={`export-sheet${exportOpen ? ' open' : ''}`}
      aria-hidden={!exportOpen}
      aria-label="Export"
    >
      {view === 'progress' && run ? (
        <ExportProgress
          presetId={run.presetId}
          total={run.total}
          fast={run.fast}
          resolution={run.resolution}
          progress={progress}
          logs={logs}
          showLog={showLog}
          canceling={canceling}
          onToggleLog={() => setShowLog((value) => !value)}
          onCancel={() => void handleCancel()}
        />
      ) : view === 'done' && done ? (
        <ExportDone
          project={project}
          folder={folder}
          done={done}
          fast={run?.fast === true}
          resolution={run?.resolution ?? ''}
          onClose={() => useEditorStore.getState().setExportOpen(false)}
          onReveal={(relativePath) => void handleReveal(relativePath)}
        />
      ) : view === 'error' && error ? (
        <>
          <div className="ex-head">
            <div>
              <h2>Export stopped</h2>
              <p>The file was not written.</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close export"
              onClick={() => useEditorStore.getState().setExportOpen(false)}
            >
              ×
            </button>
          </div>
          <div className="ex-body" role="alert">
            <p className="sec-sentence">{error.message}</p>
            {error.tail ? <pre className="log">{error.tail}</pre> : null}
            <p className="sec-note">
              You can adjust the cut or format and try again. Nothing left the computer.
            </p>
          </div>
          <div className="ex-foot">
            <button
              type="button"
              className="btn-secondary"
              style={{ flex: 1 }}
              onClick={() => {
                setError(null)
                setView('config')
              }}
            >
              Back to options
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={starting}
              onClick={() => void handleStart()}
            >
              {starting ? 'Starting…' : 'Try again'}
            </button>
          </div>
        </>
      ) : (
        <ExportConfig
          project={project}
          total={total}
          calibration={calibration}
          starting={starting}
          firstCardRef={firstCardRef}
          onPick={(presetId) => useProjectStore.getState().setExportPreset(presetId)}
          onStart={() => void handleStart()}
          onClose={() => useEditorStore.getState().setExportOpen(false)}
        />
      )}
    </aside>
  )
}
