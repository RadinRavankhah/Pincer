import {
  type Asset,
  clamp,
  DEFAULT_STILL_DURATION,
  fmtDur,
  fmtTC,
  layout,
  lookChanged,
  MAX_STILL_DURATION,
  MAX_TIMELINE_TIME,
  MIN_AUDIO_SOURCE,
  MIN_SHOT_SOURCE,
  shotAtTime,
  transitionDef,
  trimAudioClip as trimAudioClipOperation,
  trimCaptionCue as trimCaptionCueOperation,
  trimShot as trimShotOperation,
  trimText as trimTextOperation,
} from '@pincer/shared'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../lib/api'
import { splitAtPlayhead } from '../lib/editingCommands'
import { MEDIA_DRAG_EVENT, type MediaDragDetail } from '../lib/mediaDrag'
import { countRender } from '../lib/perf'
import { seekPlayhead } from '../lib/playback'
import { subscribePlayerTime } from '../lib/player'
import { mediaTrackGeometry, snapTimelineTime, timeAtClientX } from '../lib/timelineMath'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { ScissorsIcon, TextIcon } from './icons'
import { TransitionPicker } from './TransitionPicker'
import { Waveform } from './Waveform'

const RAIL_WIDTH = 54
const FIT_PAD = 80
const DEFAULT_PX_PER_SEC = 24
const MOVE_THRESHOLD = 5
const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
const TOUCH_EPSILON = 1e-3

function tickLabel(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds - mins * 60
  if (Math.abs(secs - Math.round(secs)) > 0.01) return `${seconds.toFixed(1)}s`
  return `${mins}:${String(Math.round(secs)).padStart(2, '0')}`
}

interface MediaGhost {
  asset: Asset
  lane: 'video' | 'audio'
  time: number
  duration: number
  valid: boolean
}

type RealProject = NonNullable<ReturnType<typeof useProjectStore.getState>['project']>

interface MoveSpec {
  key: string
  lane: 'video' | 'audio' | 'text'
  start: number
  duration: number
  candidates: number[]
  selectFirst: () => void
  commit: (target: number) => void
}

export function Timeline() {
  countRender('timelineRenders')
  const project = useProjectStore((s) => s.project)
  const selection = useEditorStore((s) => s.selection)
  const select = useEditorStore((s) => s.select)
  const zoom = useEditorStore((s) => s.zoom)
  const setZoom = useEditorStore((s) => s.setZoom)
  const playheadSec = useEditorStore((s) => s.playheadSec)
  const playheadRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const dragTipRef = useRef<HTMLDivElement>(null)
  const timingRef = useRef({ pxPerSec: 1, total: 0 })
  const scrollRef = useRef<HTMLDivElement>(null)
  const videoLaneRef = useRef<HTMLDivElement>(null)
  const audioLaneRef = useRef<HTMLDivElement>(null)
  const [scrollWidth, setScrollWidth] = useState(0)
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const [mediaGhost, setMediaGhost] = useState<MediaGhost | null>(null)
  const [transitionAnchor, setTransitionAnchor] = useState<{
    shotId: string
    element: HTMLElement
  } | null>(null)
  const dropRef = useRef<{
    project: RealProject
    layout: ReturnType<typeof layout>
    total: number
    pxPerSec: number
    playhead: number
  } | null>(null)

  const projectId = project?.id ?? null
  const previousProjectId = useRef(projectId)

  // Switching projects returns to the stable default zoom.
  useEffect(() => {
    if (previousProjectId.current === projectId) return
    previousProjectId.current = projectId
    setZoom(null)
  }, [projectId, setZoom])

  useEffect(
    () =>
      subscribePlayerTime((time) => {
        const element = playheadRef.current
        const timing = timingRef.current
        if (!element) return
        element.style.left = `${(RAIL_WIDTH + Math.min(time, timing.total) * timing.pxPerSec).toFixed(1)}px`
      }),
    [],
  )

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const update = () => setScrollWidth(element.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const captions = project?.captions ?? null
  const hasCaptionRow = Boolean(captions && captions.cues.length > 0)
  useEffect(() => {
    document.documentElement.style.setProperty('--tl-h', hasCaptionRow ? '272px' : '232px')
    return () => {
      document.documentElement.style.setProperty('--tl-h', '232px')
    }
  }, [hasCaptionRow])

  // Media-library pointer drags → lane resolution, snapped ghost, drop commit.
  useEffect(() => {
    const inRect = (rect: DOMRect | undefined, x: number, y: number): rect is DOMRect =>
      Boolean(rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)

    const scrollTimelineAt = (clientX: number) => {
      const scroll = scrollRef.current
      if (!scroll) return
      const rect = scroll.getBoundingClientRect()
      const edge = 40
      if (clientX < rect.left + RAIL_WIDTH + edge) scroll.scrollLeft -= 18
      else if (clientX > rect.right - edge) scroll.scrollLeft += 18
    }

    const resolveDrop = (asset: Asset, x: number, y: number): MediaGhost | null => {
      const state = dropRef.current
      if (!state) return null
      const videoRect = videoLaneRef.current?.getBoundingClientRect()
      const audioRect = audioLaneRef.current?.getBoundingClientRect()
      const wantsVideo = asset.kind === 'video' || asset.kind === 'image'
      const wantsAudio = asset.kind === 'audio' || (asset.kind === 'video' && asset.hasAudio)
      let lane: 'video' | 'audio' | null = null
      if (wantsVideo && inRect(videoRect, x, y)) lane = 'video'
      else if (wantsAudio && inRect(audioRect, x, y)) lane = 'audio'
      if (!lane) return null

      const rect = lane === 'video' ? videoRect : audioRect
      if (!rect) return null
      const candidates: number[] = [0, state.playhead]
      for (const placed of state.layout.shots) candidates.push(placed.start, placed.end)
      for (const placed of state.layout.audio) candidates.push(placed.start, placed.end)
      if (state.project.text) candidates.push(state.project.text.start, state.project.text.end)
      for (const cue of state.project.captions?.cues ?? []) candidates.push(cue.start, cue.end)
      const raw = Math.max(0, (x - rect.left) / state.pxPerSec)
      const time = snapTimelineTime(raw, candidates, state.pxPerSec)
      const duration =
        lane === 'video' && asset.kind === 'image' ? DEFAULT_STILL_DURATION : asset.duration
      let valid = duration > 0 && time + duration <= MAX_TIMELINE_TIME
      if (lane === 'video') {
        valid =
          valid &&
          duration >= MIN_SHOT_SOURCE &&
          state.layout.shots.every(
            (placed) =>
              time >= placed.end - TOUCH_EPSILON || time + duration <= placed.start + TOUCH_EPSILON,
          )
      } else {
        valid = valid && duration >= MIN_AUDIO_SOURCE
      }
      return { asset, lane, time, duration, valid }
    }

    const onDrag = (event: Event) => {
      const detail = (event as CustomEvent<MediaDragDetail>).detail
      if (!detail?.asset) return
      if (detail.phase === 'cancel') {
        setMediaGhost(null)
        return
      }
      const x = detail.x ?? 0
      const y = detail.y ?? 0
      if (detail.phase === 'move') {
        scrollTimelineAt(x)
        const next = resolveDrop(detail.asset, x, y)
        setMediaGhost((previous) => {
          if (!next) return previous === null ? previous : null
          if (
            previous &&
            previous.asset.id === next.asset.id &&
            previous.lane === next.lane &&
            previous.valid === next.valid &&
            Math.abs(previous.time - next.time) < 1e-3 &&
            Math.abs(previous.duration - next.duration) < 1e-3
          ) {
            return previous
          }
          return next
        })
        return
      }
      // drop
      const resolved = resolveDrop(detail.asset, x, y)
      setMediaGhost(null)
      if (!resolved?.valid) return
      const store = useProjectStore.getState()
      if (resolved.lane === 'video') {
        const added = store.addShotAt(detail.asset, resolved.time)
        if (added) pushToast(`${detail.asset.name} added at ${fmtTC(resolved.time)}`)
      } else {
        const added = store.addAudioAt(detail.asset, resolved.time)
        if (added) pushToast(`${detail.asset.name} added at ${fmtTC(resolved.time)}`)
      }
    }
    window.addEventListener(MEDIA_DRAG_EVENT, onDrag as EventListener)
    return () => window.removeEventListener(MEDIA_DRAG_EVENT, onDrag as EventListener)
  }, [])

  if (!project) return null

  const layoutResult = layout(project)
  const total = layoutResult.total
  const viewWidth = Math.max(300, scrollWidth - RAIL_WIDTH)
  const fitPps = total > 0 ? (viewWidth - 24) / total : DEFAULT_PX_PER_SEC
  // Stable 24 px/s default: editing never rescales the timeline mid-gesture. Fit and the
  // zoom controls are explicit; long cuts simply scroll horizontally.
  const pxPerSec = zoom ?? DEFAULT_PX_PER_SEC
  const laneWidth = Math.max(total * pxPerSec + FIT_PAD, viewWidth)
  const contentWidth = RAIL_WIDTH + laneWidth
  const playhead = Math.min(playheadSec, total)
  timingRef.current = { pxPerSec, total }
  dropRef.current = { project, layout: layoutResult, total, pxPerSec, playhead }
  const padTime = FIT_PAD / pxPerSec

  const step = RULER_STEPS.find((candidate) => candidate * pxPerSec >= 62) ?? 300
  const ticks: Array<{ key: number; major: boolean; left: number; label: string | null }> = []
  for (let t = 0; t <= total + padTime + 0.0001; t += step / 2) {
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6
    ticks.push({
      key: ticks.length,
      major,
      left: t * pxPerSec,
      label: major ? tickLabel(t) : null,
    })
  }

  const doc = project
  const projectIdForUrl = project.id
  const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]))
  const textOverlay = project.text
  const textLeft = textOverlay ? clamp(textOverlay.start, 0, total) * pxPerSec : 0
  const textWidth = textOverlay
    ? Math.max(
        28,
        (Math.min(textOverlay.end, total) - clamp(textOverlay.start, 0, total)) * pxPerSec,
      )
    : 0
  const splitTarget = shotAtTime(project, playhead)
  const canSplit = Boolean(
    splitTarget &&
      playhead - splitTarget.placed.start >= MIN_SHOT_SOURCE / splitTarget.shot.speed - 1e-6 &&
      splitTarget.placed.end - playhead >= MIN_SHOT_SOURCE / splitTarget.shot.speed - 1e-6,
  )

  const gapClosers = layoutResult.shots.flatMap((placed, index) => {
    const shot = project.shots[placed.index]
    if (!shot) return []
    const previousEnd = index === 0 ? 0 : (layoutResult.shots[index - 1]?.end ?? 0)
    const gap = Math.round((placed.start - previousEnd) * 1e6) / 1e6
    if (gap <= TOUCH_EPSILON) return []
    return [{ shot, gap, left: previousEnd * pxPerSec, width: gap * pxPerSec }]
  })

  function shotBackground(shot: {
    assetId: string
    srcIn: number
    srcOut: number
    speed: number
    fit?: 'cover' | 'contain'
  }): CSSProperties {
    const asset = assetsById.get(shot.assetId)
    if (!asset) return {}
    if (asset.kind === 'image') {
      const contain = shot.fit === 'contain'
      return {
        backgroundImage: `url("${mediaUrl(projectIdForUrl, asset.id, 'file')}")`,
        backgroundSize: contain ? 'contain' : 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        ...(contain ? { backgroundColor: '#000' } : {}),
      }
    }
    if (asset.sprite.state === 'ready') {
      const url = mediaUrl(projectIdForUrl, asset.id, 'sprite')
      const track = mediaTrackGeometry({
        assetDuration: asset.duration,
        srcIn: shot.srcIn,
        srcOut: shot.srcOut,
        speed: shot.speed,
        pxPerSec,
      })
      const left = track.trackOffset === 0 ? 0 : -track.trackOffset
      return {
        backgroundImage: `url("${url}")`,
        backgroundSize: `${track.trackWidth.toFixed(2)}px 100%`,
        backgroundPosition: `${left.toFixed(2)}px 50%`,
        backgroundRepeat: 'no-repeat',
      }
    }
    return {}
  }

  function autoScrollTimeline(clientX: number): void {
    const scroll = scrollRef.current
    if (!scroll) return
    const rect = scroll.getBoundingClientRect()
    const edge = 40
    if (clientX < rect.left + RAIL_WIDTH + edge) scroll.scrollLeft -= 120
    else if (clientX > rect.right - edge) scroll.scrollLeft += 120
  }

  function snapCandidates(exclude: {
    shotId?: string
    audioId?: string
    cueIndex?: number
    text?: boolean
  }): number[] {
    const points: number[] = [0, playhead]
    for (const placed of layoutResult.shots) {
      const shot = doc.shots[placed.index]
      if (shot && shot.id === exclude.shotId) continue
      points.push(placed.start, placed.end)
    }
    for (const placed of layoutResult.audio) {
      const clip = doc.audioClips[placed.index]
      if (!clip) continue
      if (clip.id === exclude.audioId) continue
      if (exclude.shotId && clip.linkedShotId === exclude.shotId) continue
      points.push(placed.start, placed.end)
    }
    if (doc.text && !exclude.text) points.push(doc.text.start, doc.text.end)
    doc.captions?.cues.forEach((cue, index) => {
      if (exclude.cueIndex === index) return
      points.push(cue.start, cue.end)
    })
    return points
  }

  function showGhost(laneEl: HTMLElement, start: number, duration: number): void {
    const ghost = ghostRef.current
    const tip = dragTipRef.current
    const content = contentRef.current
    if (!ghost || !tip || !content) return
    const laneRect = laneEl.getBoundingClientRect()
    const contentRect = content.getBoundingClientRect()
    ghost.hidden = false
    ghost.style.left = `${(laneRect.left - contentRect.left + start * pxPerSec).toFixed(1)}px`
    ghost.style.top = `${(laneRect.top - contentRect.top + 6).toFixed(1)}px`
    ghost.style.width = `${Math.max(8, duration * pxPerSec).toFixed(1)}px`
    ghost.style.height = `${Math.max(16, laneRect.height - 12).toFixed(1)}px`
    tip.hidden = false
    tip.textContent = fmtTC(start)
    tip.style.left = `${(RAIL_WIDTH + start * pxPerSec).toFixed(1)}px`
    tip.style.top = `${Math.max(0, laneRect.top - contentRect.top - 21).toFixed(1)}px`
  }

  function hideGhost(): void {
    if (ghostRef.current) ghostRef.current.hidden = true
    if (dragTipRef.current) dragTipRef.current.hidden = true
  }

  function startScrub(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    const setFromX = (clientX: number) => {
      seekPlayhead(timeAtClientX(clientX, rect.left, pxPerSec, total))
    }
    setFromX(event.clientX)
    function move(pointerEvent: PointerEvent) {
      setFromX(pointerEvent.clientX)
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startShotTrim(
    event: ReactPointerEvent<HTMLSpanElement>,
    shotId: string,
    edge: 'in' | 'out',
  ) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const shot = doc.shots.find((candidate) => candidate.id === shotId)
    const asset = shot ? assetsById.get(shot.assetId) : undefined
    const placed = layoutResult.shots.find((_candidate, index) => doc.shots[index]?.id === shotId)
    if (!shot || !asset || !placed) return
    select({ kind: 'shot', id: shotId })
    const startX = event.clientX
    const initialIn = shot.srcIn
    const initialOut = shot.srcOut
    const initialStart = shot.start
    const initialEnd = placed.end
    const initialDuration = placed.duration
    const speed = shot.speed
    const assetDuration = asset.duration
    const image = asset.kind === 'image'
    const candidates = snapCandidates({ shotId })
    const store = useProjectStore.getState()
    store.beginGesture('Trimmed a shot')

    function move(pointerEvent: PointerEvent) {
      const dxSeconds = (pointerEvent.clientX - startX) / pxPerSec
      const rawEdge = edge === 'in' ? initialStart + dxSeconds : initialEnd + dxSeconds
      const snapped = snapTimelineTime(rawEdge, candidates, pxPerSec)
      useProjectStore.getState().gestureEdit((draft) => {
        const current = draft.shots.find((candidate) => candidate.id === shotId)
        if (!current) return
        if (edge === 'in') {
          if (image) {
            const delta = snapped - current.start
            if (Math.abs(delta) > 1e-6) trimShotOperation(draft, shotId, 'in', delta)
          } else {
            const desired = clamp(
              initialIn + (snapped - initialStart) * speed,
              0,
              initialOut - MIN_SHOT_SOURCE,
            )
            trimShotOperation(draft, shotId, 'in', desired - current.srcIn)
          }
          return
        }
        if (image) {
          const currentDuration = (current.srcOut - current.srcIn) / current.speed
          const desired = clamp(
            initialDuration + (snapped - initialEnd),
            MIN_SHOT_SOURCE,
            MAX_STILL_DURATION,
          )
          const delta = desired - currentDuration
          if (Math.abs(delta) > 1e-6) trimShotOperation(draft, shotId, 'out', delta)
        } else {
          const desired = clamp(
            initialOut + (snapped - initialEnd) * speed,
            initialIn + MIN_SHOT_SOURCE,
            assetDuration,
          )
          trimShotOperation(draft, shotId, 'out', desired - current.srcOut)
        }
      })
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      useProjectStore.getState().endGesture()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startAudioTrim(
    event: ReactPointerEvent<HTMLSpanElement>,
    audioClipId: string,
    edge: 'in' | 'out',
  ) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const clip = doc.audioClips.find((candidate) => candidate.id === audioClipId)
    const index = doc.audioClips.findIndex((candidate) => candidate.id === audioClipId)
    const placed = layoutResult.audio[index]
    if (!clip || !placed || clip.linkedShotId !== null) return
    select({ kind: 'audio', id: audioClipId })
    const startX = event.clientX
    const initialStart = clip.start
    const initialEnd = placed.end
    const candidates = snapCandidates({ audioId: audioClipId })
    const store = useProjectStore.getState()
    store.beginGesture('Trimmed audio clip')

    function move(pointerEvent: PointerEvent) {
      const dxSeconds = (pointerEvent.clientX - startX) / pxPerSec
      const rawEdge = edge === 'in' ? initialStart + dxSeconds : initialEnd + dxSeconds
      const snapped = snapTimelineTime(rawEdge, candidates, pxPerSec)
      useProjectStore.getState().gestureEdit((draft) => {
        const current = draft.audioClips.find((candidate) => candidate.id === audioClipId)
        if (!current) return
        if (edge === 'in') {
          const delta = snapped - current.start
          if (Math.abs(delta) > 1e-6) trimAudioClipOperation(draft, audioClipId, 'in', delta)
        } else {
          const currentEnd = current.start + (current.srcOut - current.srcIn) / current.speed
          const delta = snapped - currentEnd
          if (Math.abs(delta) > 1e-6) trimAudioClipOperation(draft, audioClipId, 'out', delta)
        }
      })
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      useProjectStore.getState().endGesture()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startTextTrim(event: ReactPointerEvent<HTMLSpanElement>, edge: 'in' | 'out') {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const text = doc.text
    if (!text) return
    select({ kind: 'text' })
    const startX = event.clientX
    const initialEdge = edge === 'in' ? text.start : text.end
    const candidates = snapCandidates({ text: true })
    const store = useProjectStore.getState()
    store.beginGesture('Trimmed text overlay')

    function move(pointerEvent: PointerEvent) {
      const target = snapTimelineTime(
        initialEdge + (pointerEvent.clientX - startX) / pxPerSec,
        candidates,
        pxPerSec,
      )
      useProjectStore.getState().gestureEdit((draft) => {
        trimTextOperation(draft, edge, target)
      })
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      useProjectStore.getState().endGesture()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startCaptionTrim(
    event: ReactPointerEvent<HTMLSpanElement>,
    cueIndex: number,
    edge: 'in' | 'out',
  ) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const cue = doc.captions?.cues[cueIndex]
    if (!cue) return
    select({ kind: 'caption', cueIndex })
    const startX = event.clientX
    const initialEdge = edge === 'in' ? cue.start : cue.end
    const candidates = snapCandidates({ cueIndex })
    const store = useProjectStore.getState()
    store.beginGesture('Trimmed caption')

    function move(pointerEvent: PointerEvent) {
      const target = snapTimelineTime(
        initialEdge + (pointerEvent.clientX - startX) / pxPerSec,
        candidates,
        pxPerSec,
      )
      useProjectStore.getState().gestureEdit((draft) => {
        trimCaptionCueOperation(draft, cueIndex, edge, target)
      })
    }
    function up() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      useProjectStore.getState().endGesture()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function startBodyMove(event: ReactPointerEvent<HTMLElement>, spec: MoveSpec) {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.trim')) return
    const foundLane = (event.currentTarget as HTMLElement).closest('.tl-lane') as HTMLElement | null
    if (!foundLane) return
    const laneEl = foundLane
    event.preventDefault()
    spec.selectFirst()
    const startX = event.clientX
    const laneLeft = laneEl.getBoundingClientRect().left
    const pointerTime = (startX - laneLeft) / pxPerSec
    const grabOffset = pointerTime - spec.start
    let dragging = false
    let lastTarget = spec.start

    function move(pointerEvent: PointerEvent) {
      if (!dragging && Math.abs(pointerEvent.clientX - startX) <= MOVE_THRESHOLD) return
      if (!dragging) {
        dragging = true
        setDraggingKey(spec.key)
        document.body.classList.add('dragging-timeline')
      }
      autoScrollTimeline(pointerEvent.clientX)
      const rect = laneEl.getBoundingClientRect()
      const raw = Math.max(0, (pointerEvent.clientX - rect.left) / pxPerSec - grabOffset)
      const snapped = snapTimelineTime(raw, spec.candidates, pxPerSec)
      lastTarget = snapped
      showGhost(laneEl, snapped, spec.duration)
    }
    function finish(commitMove: boolean) {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      hideGhost()
      document.body.classList.remove('dragging-timeline')
      setDraggingKey(null)
      if (commitMove && dragging && Math.abs(lastTarget - spec.start) > TOUCH_EPSILON) {
        spec.commit(lastTarget)
      }
    }
    function up(pointerEvent: PointerEvent) {
      if (dragging) {
        const rect = laneEl.getBoundingClientRect()
        const raw = Math.max(0, (pointerEvent.clientX - rect.left) / pxPerSec - grabOffset)
        lastTarget = snapTimelineTime(raw, spec.candidates, pxPerSec)
      }
      finish(true)
    }
    function onCancel() {
      finish(false)
    }
    function onKey(keyEvent: KeyboardEvent) {
      if (keyEvent.key !== 'Escape' || !dragging) return
      keyEvent.preventDefault()
      finish(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
  }

  function zoomBy(factor: number) {
    setZoom(clamp(Math.round(pxPerSec * factor), 1, 240))
  }

  return (
    <section
      className="timeline"
      aria-label="Timeline"
      data-pps={pxPerSec.toFixed(3)}
      data-total={total.toFixed(3)}
    >
      <div className="tl-bar">
        <button
          type="button"
          className="tl-btn"
          disabled={!canSplit}
          title={
            canSplit
              ? 'Split the shot at the playhead (S)'
              : 'Park the playhead inside a shot to split it'
          }
          onClick={splitAtPlayhead}
          aria-keyshortcuts="S"
        >
          <ScissorsIcon />
          <span>Split</span>
          <kbd>S</kbd>
        </button>
        <span className="tl-hint">
          Drag clips to move · drag edges to trim · Shift+←/→ nudges 0.1 s · gaps stay black (Close
          gap pulls later clips in)
        </span>
        <div className="tl-zoom">
          <button
            type="button"
            className="tl-btn quiet"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => zoomBy(1 / 1.3)}
          >
            −
          </button>
          <label htmlFor="tlZoom">Zoom</label>
          <input
            id="tlZoom"
            type="range"
            min={4}
            max={240}
            step={1}
            value={Math.min(240, Math.max(4, Math.round(pxPerSec)))}
            onChange={(event) => setZoom(Number(event.target.value))}
            aria-label="Timeline zoom"
          />
          <button
            type="button"
            className="tl-btn quiet"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => zoomBy(1.3)}
          >
            +
          </button>
          <button
            type="button"
            className="tl-btn quiet"
            onClick={() => setZoom(Math.max(1, Math.min(240, fitPps)))}
            title="Fit the whole timeline in view"
          >
            Fit
          </button>
        </div>
      </div>

      <div className="tl-scroll" ref={scrollRef}>
        <div
          className="tl-content"
          ref={contentRef}
          style={{ width: `${contentWidth.toFixed(1)}px` }}
        >
          <div className="tl-row ruler">
            <div className="tl-head">TIME</div>
            <div
              className="tl-lane ruler-lane"
              style={{ width: `${laneWidth.toFixed(1)}px` }}
              role="slider"
              tabIndex={0}
              aria-label="Playhead"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={Number(playhead.toFixed(3))}
              aria-valuetext={fmtTC(playhead)}
              onPointerDown={startScrub}
            >
              {ticks.map((tick) => (
                <span key={tick.key}>
                  <span
                    className={`tick${tick.major ? ' major' : ''}`}
                    style={{ left: `${tick.left.toFixed(1)}px` }}
                  />
                  {tick.label ? (
                    <span className="tick-label" style={{ left: `${tick.left.toFixed(1)}px` }}>
                      {tick.label}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>

          <div className="tl-row video">
            <div className="tl-head">V1</div>
            <div
              className={`tl-lane video${mediaGhost?.lane === 'video' ? (mediaGhost.valid ? ' drop-target' : ' drop-invalid') : ''}`}
              style={{ width: `${laneWidth.toFixed(1)}px` }}
              ref={videoLaneRef}
            >
              {layoutResult.shots.length === 0 ? (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Your cut appears here — add a clip or a still from the media shelf.
                </span>
              ) : (
                layoutResult.shots.map((placed) => {
                  const shot = project.shots[placed.index]
                  if (!shot) return null
                  const asset = assetsById.get(shot.assetId)
                  const selected = selection?.kind === 'shot' && selection.id === shot.id
                  const x = placed.start * pxPerSec
                  const width = Math.max(2, placed.duration * pxPerSec)
                  const compact = width < 92
                  const isImage = asset?.kind === 'image'
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      className={`clip${selected ? ' selected' : ''}${draggingKey === `shot:${shot.id}` ? ' dragging' : ''}${isImage ? ' still' : ''}`}
                      data-shot-id={shot.id}
                      style={
                        {
                          left: `${x.toFixed(1)}px`,
                          width: `${Math.max(6, width - 2).toFixed(1)}px`,
                          ...shotBackground(shot),
                        } as CSSProperties
                      }
                      onPointerDown={(event) =>
                        startBodyMove(event, {
                          key: `shot:${shot.id}`,
                          lane: 'video',
                          start: shot.start,
                          duration: placed.duration,
                          candidates: snapCandidates({ shotId: shot.id }),
                          selectFirst: () => select({ kind: 'shot', id: shot.id }),
                          commit: (target) => {
                            useProjectStore.getState().moveShot(shot.id, target)
                          },
                        })
                      }
                      onClick={() => select({ kind: 'shot', id: shot.id })}
                      aria-label={`${asset?.name ?? 'Clip'}, ${fmtDur(placed.duration)}${selected ? ', selected' : ''}`}
                    >
                      <span className="clip-shade" />
                      {compact ? null : (
                        <span className="clip-meta">
                          <span className="clip-name">{asset?.name ?? 'Clip'}</span>
                          <span className="clip-dur">{fmtDur(placed.duration)}</span>
                          <span className="clip-badges">
                            {isImage ? (
                              <span className="badge">Still</span>
                            ) : shot.speed !== 1 ? (
                              <span className="badge tape">{shot.speed}×</span>
                            ) : null}
                          </span>
                        </span>
                      )}
                      {lookChanged(shot.look) ? (
                        <span className="look-dot" title={`Look: ${shot.look.preset}`} />
                      ) : null}
                      <span
                        className="trim left"
                        data-trim="left"
                        title="Drag to trim the start"
                        onPointerDown={(event) => startShotTrim(event, shot.id, 'in')}
                      />
                      <span
                        className="trim right"
                        data-trim="right"
                        title="Drag to trim the end"
                        onPointerDown={(event) => startShotTrim(event, shot.id, 'out')}
                      />
                    </button>
                  )
                })
              )}
              {gapClosers.map(({ shot, gap, left, width }) => {
                const name = assetsById.get(shot.assetId)?.name ?? 'shot'
                return (
                  <button
                    key={`close-gap-${shot.id}`}
                    type="button"
                    className="gap-close"
                    data-gap-close={shot.id}
                    style={{
                      left: `${(left + 2).toFixed(1)}px`,
                      width: `${Math.max(8, width - 4).toFixed(1)}px`,
                    }}
                    title={`Close ${fmtDur(gap)} gap before ${name}`}
                    aria-label={`Close ${fmtDur(gap)} gap before ${name}`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      const result = useProjectStore.getState().closeGapBeforeShot(shot.id)
                      if (result.closed) {
                        pushToast(`Closed ${fmtDur(result.gap)} gap`, {
                          actionLabel: 'Undo',
                          onAction: () => useProjectStore.getState().undo(),
                        })
                      } else if (result.blockedBy === 'caption') {
                        pushToast(
                          'A caption line crosses this gap — trim or move it before closing.',
                        )
                      } else if (result.blockedBy === 'invalid') {
                        pushToast("Couldn't close that gap with the current clips.")
                      }
                    }}
                  >
                    <span>{width >= 64 ? 'Close gap' : '←'}</span>
                  </button>
                )
              })}
              {mediaGhost?.lane === 'video' ? (
                <span
                  className={`media-drop-ghost${mediaGhost.valid ? '' : ' invalid'}`}
                  style={{
                    left: `${(mediaGhost.time * pxPerSec).toFixed(1)}px`,
                    width: `${Math.max(10, mediaGhost.duration * pxPerSec).toFixed(1)}px`,
                  }}
                >
                  {mediaGhost.asset.name}
                </span>
              ) : null}
              {layoutResult.shots.map((placed) => {
                const shot = project.shots[placed.index]
                if (!shot || placed.index === 0) return null
                const prev = layoutResult.shots[placed.index - 1]
                if (!prev || Math.abs(prev.end - placed.start) > TOUCH_EPSILON) return null
                const label = shot.transition ? transitionDef(shot.transition).label : null
                const gapSize = Math.min(
                  22,
                  Math.max(
                    6,
                    Math.min(prev.duration * pxPerSec, placed.duration * pxPerSec - 2) * 0.55,
                  ),
                )
                return (
                  <button
                    key={`gap-${shot.id}`}
                    type="button"
                    className={`gap-chip${shot.transition ? ' on' : ''}${transitionAnchor?.shotId === shot.id ? ' open' : ''}`}
                    style={{
                      left: `${(placed.start * pxPerSec).toFixed(1)}px`,
                      width: `${gapSize.toFixed(1)}px`,
                      height: `${gapSize.toFixed(1)}px`,
                      fontSize: `${Math.max(8, gapSize * 0.62).toFixed(1)}px`,
                    }}
                    title={label ? `${label} — click to change` : 'Add a transition here'}
                    aria-label={
                      label
                        ? `Transition: ${label}`
                        : `Add a transition before ${assetsById.get(shot.assetId)?.name ?? 'shot'}`
                    }
                    onClick={(event) =>
                      setTransitionAnchor({ shotId: shot.id, element: event.currentTarget })
                    }
                  >
                    {shot.transition ? <span className="gap-dot" /> : '+'}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="tl-row audio">
            <div className="tl-head">A1</div>
            <div
              className={`tl-lane audio${mediaGhost?.lane === 'audio' ? (mediaGhost.valid ? ' drop-target' : ' drop-invalid') : ''}`}
              style={{ width: `${laneWidth.toFixed(1)}px` }}
              ref={audioLaneRef}
            >
              {project.audioClips.length === 0 ? (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Source audio and music live here — drop an audio clip from the media shelf.
                </span>
              ) : (
                project.audioClips.map((clip, index) => {
                  const placed = layoutResult.audio[index]
                  const asset = assetsById.get(clip.assetId)
                  if (!placed || !asset) return null
                  const selected = selection?.kind === 'audio' && selection.id === clip.id
                  const isMusic = clip.role === 'music'
                  const linked = clip.linkedShotId !== null
                  const compact = placed.duration * pxPerSec < 92
                  const track = mediaTrackGeometry({
                    assetDuration: asset.duration,
                    srcIn: clip.srcIn,
                    srcOut: clip.srcOut,
                    speed: clip.speed,
                    pxPerSec,
                  })
                  const trackLeft = track.trackOffset === 0 ? 0 : -track.trackOffset
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      className={`music${isMusic ? '' : ' source'}${linked ? ' linked' : ''}${clip.muted ? ' muted' : ''}${selected ? ' selected' : ''}${draggingKey === `audio:${clip.id}` ? ' dragging' : ''}`}
                      data-audio-id={clip.id}
                      style={{
                        left: `${(placed.start * pxPerSec).toFixed(1)}px`,
                        width: `${Math.max(18, placed.duration * pxPerSec).toFixed(1)}px`,
                      }}
                      onPointerDown={(event) =>
                        startBodyMove(event, {
                          key: `audio:${clip.id}`,
                          lane: 'audio',
                          start: clip.start,
                          duration: placed.duration,
                          candidates: snapCandidates({
                            audioId: clip.id,
                            ...(clip.linkedShotId ? { shotId: clip.linkedShotId } : {}),
                          }),
                          selectFirst: () => select({ kind: 'audio', id: clip.id }),
                          commit: (target) => {
                            useProjectStore.getState().moveAudioClip(clip.id, target)
                          },
                        })
                      }
                      onClick={() => select({ kind: 'audio', id: clip.id })}
                      aria-label={`${isMusic ? 'Music' : 'Audio'}: ${asset.name}${clip.muted ? ', muted' : ''}, volume ${Math.round(clip.volume * 100)}%`}
                    >
                      <span className="music-wave-window" aria-hidden="true">
                        <span
                          className="music-wave-track"
                          style={{
                            left: `${trackLeft.toFixed(2)}px`,
                            width: `${Math.max(1, track.trackWidth).toFixed(2)}px`,
                          }}
                        >
                          <Waveform
                            projectId={project.id}
                            assetId={clip.assetId}
                            className="music-wave"
                          />
                        </span>
                      </span>
                      {compact ? null : (
                        <span className="music-meta">
                          <span className="clip-name">{asset.name}</span>
                          <span className="badge">{isMusic ? 'Music' : 'Source'}</span>
                          <span className="badge">
                            {clip.muted ? 'Muted' : `${Math.round(clip.volume * 100)}%`}
                          </span>
                        </span>
                      )}
                      {linked ? null : (
                        <>
                          <span
                            className="trim left"
                            data-trim="left"
                            title="Drag to trim the audio start"
                            onPointerDown={(event) => startAudioTrim(event, clip.id, 'in')}
                          />
                          <span
                            className="trim right"
                            data-trim="right"
                            title="Drag to trim the audio end"
                            onPointerDown={(event) => startAudioTrim(event, clip.id, 'out')}
                          />
                        </>
                      )}
                    </button>
                  )
                })
              )}
              {mediaGhost?.lane === 'audio' ? (
                <span
                  className={`media-drop-ghost audio${mediaGhost.valid ? '' : ' invalid'}`}
                  style={{
                    left: `${(mediaGhost.time * pxPerSec).toFixed(1)}px`,
                    width: `${Math.max(10, mediaGhost.duration * pxPerSec).toFixed(1)}px`,
                  }}
                >
                  {mediaGhost.asset.name}
                </span>
              ) : null}
            </div>
          </div>

          <div className="tl-row text">
            <div className="tl-head">T1</div>
            <div className="tl-lane text" style={{ width: `${laneWidth.toFixed(1)}px` }}>
              {textOverlay ? (
                <button
                  type="button"
                  className={`txt-block${selection?.kind === 'text' ? ' selected' : ''}${draggingKey === 'text' ? ' dragging' : ''}`}
                  style={{ left: `${textLeft.toFixed(1)}px`, width: `${textWidth.toFixed(1)}px` }}
                  onPointerDown={(event) =>
                    startBodyMove(event, {
                      key: 'text',
                      lane: 'text',
                      start: textOverlay.start,
                      duration: Math.max(0.1, textOverlay.end - textOverlay.start),
                      candidates: snapCandidates({ text: true }),
                      selectFirst: () => select({ kind: 'text' }),
                      commit: (target) => {
                        useProjectStore.getState().moveText(target)
                      },
                    })
                  }
                  onClick={() => select({ kind: 'text' })}
                  title="Text overlay — drag to move, drag edges to trim"
                  aria-label={`Text overlay: ${textOverlay.text}`}
                >
                  <span
                    className="trim left"
                    data-trim="left"
                    title="Drag to trim the text start"
                    onPointerDown={(event) => startTextTrim(event, 'in')}
                  />
                  <TextIcon />
                  <span className="txt-ellipsis">{textOverlay.text}</span>
                  <span
                    className="trim right"
                    data-trim="right"
                    title="Drag to trim the text end"
                    onPointerDown={(event) => startTextTrim(event, 'out')}
                  />
                </button>
              ) : (
                <span className="lane-ghost" style={{ left: 14 }}>
                  Text overlays and captions live here.
                </span>
              )}
            </div>
          </div>

          {hasCaptionRow && captions ? (
            <div className="tl-row text">
              <div className="tl-head">C1</div>
              <div className="tl-lane text" style={{ width: `${laneWidth.toFixed(1)}px` }}>
                {captions.cues.map((item, index) => (
                  <button
                    key={`${item.start}:${item.end}:${item.text}`}
                    type="button"
                    className={`cap-block${selection?.kind === 'caption' && selection.cueIndex === index ? ' on selected' : ''}${draggingKey === `caption:${index}` ? ' dragging' : ''}`}
                    style={{
                      left: `${(item.start * pxPerSec).toFixed(1)}px`,
                      width: `${Math.max(18, (item.end - item.start) * pxPerSec).toFixed(1)}px`,
                    }}
                    onPointerDown={(event) =>
                      startBodyMove(event, {
                        key: `caption:${index}`,
                        lane: 'text',
                        start: item.start,
                        duration: Math.max(0.1, item.end - item.start),
                        candidates: snapCandidates({ cueIndex: index }),
                        selectFirst: () => select({ kind: 'caption', cueIndex: index }),
                        commit: (target) => {
                          useProjectStore.getState().moveCaptionCue(index, target)
                        },
                      })
                    }
                    onClick={() => select({ kind: 'caption', cueIndex: index })}
                    title={`${item.text} — drag to move, drag edges to trim`}
                  >
                    <span
                      className="trim left"
                      data-trim="left"
                      title="Drag to trim the caption start"
                      onPointerDown={(event) => startCaptionTrim(event, index, 'in')}
                    />
                    {item.text}
                    <span
                      className="trim right"
                      data-trim="right"
                      title="Drag to trim the caption end"
                      onPointerDown={(event) => startCaptionTrim(event, index, 'out')}
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="tl-move-ghost" ref={ghostRef} hidden aria-hidden="true" />
          <div className="tl-drag-tip" ref={dragTipRef} hidden aria-hidden="true" />
          <div
            className="playhead"
            ref={playheadRef}
            style={{ left: `${(RAIL_WIDTH + playhead * pxPerSec).toFixed(1)}px` }}
          />
        </div>
      </div>
      {transitionAnchor ? (
        <TransitionPicker
          shotId={transitionAnchor.shotId}
          anchor={transitionAnchor.element}
          onClose={() => setTransitionAnchor(null)}
        />
      ) : null}
    </section>
  )
}
