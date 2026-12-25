import { type Asset, clamp, layout, lookCssFilter, type Project } from '@pincer/shared'
import { mediaUrl } from './api'
import {
  type ActiveShot,
  activeAudioClipsAt,
  audioClipPreviewVolume,
  type MediaKind,
  type PlaybackFrame,
  pickMediaKind,
  playbackFrameAt,
  transitionVisual,
} from './playerMath'

export interface PlayerStatus {
  state: 'idle' | 'ready' | 'preparing' | 'unsupported'
  message: string
}

type TimeListener = (time: number, total: number, playing: boolean) => void
const timeListeners = new Set<TimeListener>()

/** DOM readers (playhead, timecode, caption) subscribe here instead of triggering React renders. */
export function subscribePlayerTime(listener: TimeListener): () => void {
  timeListeners.add(listener)
  return () => {
    timeListeners.delete(listener)
  }
}

function emitPlayerTime(time: number, total: number, playing: boolean): void {
  for (const listener of timeListeners) listener(time, total, playing)
}

let activePlayer: PlayerController | null = null

export function getActivePlayer(): PlayerController | null {
  return activePlayer
}

export function setActivePlayer(player: PlayerController | null): void {
  activePlayer = player
}

interface SlotState {
  video: HTMLVideoElement
  image: HTMLImageElement
  key: string | null
  asset: Asset | null
  kind: MediaKind | null
  ready: boolean
  failed: boolean
}

interface AudioVoice {
  element: HTMLAudioElement
  key: string
  failed: boolean
}

interface PlayerOptions {
  videos: [HTMLVideoElement, HTMLVideoElement]
  images: [HTMLImageElement, HTMLImageElement]
  frame: HTMLElement
  onPlaying?: (playing: boolean) => void
  onStatus?: (status: PlayerStatus) => void
  onReady?: (ready: boolean) => void
}

const TOLERANCE_PLAYING = 0.18
const TOLERANCE_PAUSED = 0.03
const EPSILON = 1e-4

function mediaExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export class PlayerController {
  readonly frame: HTMLElement
  private readonly videos: [HTMLVideoElement, HTMLVideoElement]
  private readonly images: [HTMLImageElement, HTMLImageElement]
  private readonly slots: [SlotState, SlotState]
  private readonly options: PlayerOptions
  private readonly cleanups: Array<() => void> = []
  private readonly forcedProxy = new Set<string>()
  private readonly probeVideo: HTMLVideoElement
  private readonly voices = new Map<string, AudioVoice>()

  private project: Project | null = null
  private quality: 'draft' | 'full' = 'draft'
  private comparing = false
  private total = 0
  private time = 0
  private playing = false
  private rafId = 0
  private lastTs = 0
  private lastStatusKey = ''
  private lastReady = false
  private lastProjectId: string | null = null

  constructor(options: PlayerOptions) {
    this.options = options
    this.frame = options.frame
    this.videos = options.videos
    this.images = options.images
    this.probeVideo = document.createElement('video')
    this.slots = [
      {
        video: options.videos[0],
        image: options.images[0],
        key: null,
        asset: null,
        kind: null,
        ready: false,
        failed: false,
      },
      {
        video: options.videos[1],
        image: options.images[1],
        key: null,
        asset: null,
        kind: null,
        ready: false,
        failed: false,
      },
    ]

    this.videos.forEach((video, index) => {
      video.preload = 'auto'
      video.playsInline = true
      video.muted = true
      video.setAttribute('playsinline', '')
      video.style.opacity = '0'
      const slot = this.slots[index]
      if (!slot) return
      const onMeta = () => {
        if (!slot.key || slot.asset?.kind === 'image') return
        slot.ready = true
        slot.failed = false
        this.reconcile(true)
      }
      const onError = () => {
        if (!slot.key || slot.asset?.kind === 'image') return
        slot.failed = true
        slot.ready = false
        const asset = slot.asset
        if (asset && asset.kind === 'video' && slot.kind === 'file') {
          const key = `${this.project?.id ?? ''}:${asset.id}`
          this.forcedProxy.add(key)
        }
        this.reconcile(true)
      }
      const onEnded = () => {
        // Playback is driven by the master clock; a trailing media end event is ignored.
      }
      video.addEventListener('loadedmetadata', onMeta)
      video.addEventListener('error', onError)
      video.addEventListener('ended', onEnded)
      this.cleanups.push(() => {
        video.removeEventListener('loadedmetadata', onMeta)
        video.removeEventListener('error', onError)
        video.removeEventListener('ended', onEnded)
      })
    })

    this.images.forEach((image, index) => {
      image.style.opacity = '0'
      const slot = this.slots[index]
      if (!slot) return
      const onLoad = () => {
        if (!slot.key || slot.asset?.kind !== 'image') return
        slot.ready = true
        slot.failed = false
        this.reconcile(true)
      }
      const onError = () => {
        if (!slot.key || slot.asset?.kind !== 'image') return
        slot.failed = true
        slot.ready = false
        this.reconcile(true)
      }
      image.addEventListener('load', onLoad)
      image.addEventListener('error', onError)
      this.cleanups.push(() => {
        image.removeEventListener('load', onLoad)
        image.removeEventListener('error', onError)
      })
    })
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get currentTime(): number {
    return this.time
  }

  setProject(project: Project | null): void {
    const projectChanged = (project?.id ?? null) !== this.lastProjectId
    if (projectChanged) {
      this.forcedProxy.clear()
      this.lastProjectId = project?.id ?? null
      this.clearVoices()
    }
    this.project = project
    this.total = project ? layout(project).total : 0
    this.time = clamp(this.time, 0, this.total)
    if (!project || this.total <= 0) this.pause()
    this.reconcile(projectChanged)
    this.emit()
  }

  setQuality(quality: 'draft' | 'full'): void {
    if (quality === this.quality) return
    this.quality = quality
    this.reconcile(true)
  }

  setComparing(comparing: boolean): void {
    if (comparing === this.comparing) return
    this.comparing = comparing
    this.reconcile(false)
  }

  play(): boolean {
    if (!this.project || this.total <= 0) return false
    if (this.playing) return true
    if (this.time >= this.total - 0.02) {
      this.time = 0
      this.reconcile(true)
    }
    this.playing = true
    this.lastTs = 0
    this.options.onPlaying?.(true)
    this.reconcile(true)
    this.emit()
    this.rafId = requestAnimationFrame(this.tick)
    return true
  }

  pause(): void {
    if (!this.playing) return
    this.stopClock()
    this.reconcile(true)
    this.options.onPlaying?.(false)
    this.emit()
  }

  private stopClock(): void {
    this.playing = false
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.lastTs = 0
    for (const video of this.videos) video.pause()
    for (const voice of this.voices.values()) voice.element.pause()
  }

  private clearVoices(): void {
    for (const voice of this.voices.values()) {
      voice.element.pause()
      voice.element.removeAttribute('src')
      voice.element.load()
    }
    this.voices.clear()
  }

  seek(seconds: number): void {
    if (!this.project) return
    this.time = clamp(Number.isFinite(seconds) ? seconds : 0, 0, this.total)
    this.lastTs = 0
    this.reconcile(true)
    this.emit()
  }

  async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await this.frame.requestFullscreen()
      }
    } catch {
      // Fullscreen can be denied by the browser or unavailable in headless runs.
    }
  }

  destroy(): void {
    this.stopClock()
    for (const cleanup of this.cleanups) cleanup()
    this.cleanups.length = 0
    this.clearVoices()
    for (const slot of this.slots) {
      slot.video.pause()
      slot.video.removeAttribute('src')
      slot.video.load()
      slot.image.removeAttribute('src')
      slot.key = null
    }
    if (activePlayer === this) activePlayer = null
  }

  private emit(): void {
    emitPlayerTime(this.time, this.total, this.playing)
  }

  private tick = (ts: number): void => {
    if (!this.playing) return
    if (!this.lastTs) this.lastTs = ts
    const dt = Math.min(0.1, Math.max(0, (ts - this.lastTs) / 1000))
    this.lastTs = ts
    this.time = Math.min(this.total, this.time + dt)
    this.reconcile(false)
    this.emit()
    if (this.time >= this.total - EPSILON) {
      this.time = this.total
      this.stopClock()
      this.options.onPlaying?.(false)
      this.reconcile(true)
      this.emit()
      return
    }
    this.rafId = requestAnimationFrame(this.tick)
  }

  private canPlayOriginal(asset: Asset): boolean {
    if (asset.kind !== 'video') return true
    switch (mediaExtension(asset.name)) {
      case 'mp4':
      case 'm4v':
      case 'mov':
        return this.probeVideo.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') !== ''
      case 'webm':
        return this.probeVideo.canPlayType('video/webm; codecs="vp9, opus"') !== ''
      default:
        return false
    }
  }

  private visual(slot: SlotState): HTMLVideoElement | HTMLImageElement {
    return slot.asset?.kind === 'image' ? slot.image : slot.video
  }

  private ensureSlot(slotIndex: number, key: string, asset: Asset, kind: MediaKind): SlotState {
    const slot = this.slots[slotIndex]
    if (!slot) throw new Error(`Unknown player slot ${slotIndex}`)
    if (slot.key === key) return slot
    slot.video.pause()
    slot.video.style.opacity = '0'
    slot.image.style.opacity = '0'
    slot.key = key
    slot.asset = asset
    slot.kind = kind
    slot.ready = false
    slot.failed = false
    if (this.project) {
      if (asset.kind === 'image') {
        slot.video.removeAttribute('src')
        slot.video.load()
        slot.image.src = mediaUrl(this.project.id, asset.id, 'file')
      } else {
        slot.image.removeAttribute('src')
        slot.video.src = mediaUrl(this.project.id, asset.id, kind)
        slot.video.load()
      }
    }
    return slot
  }

  private safePlay(media: HTMLMediaElement): void {
    if (!media.paused) return
    const promise = media.play()
    if (!promise) return
    promise.catch((error: unknown) => {
      if (
        error instanceof DOMException &&
        (error.name === 'AbortError' || error.name === 'NotAllowedError')
      ) {
        return
      }
    })
  }

  private publishReady(ready: boolean): void {
    if (ready === this.lastReady) return
    this.lastReady = ready
    this.options.onReady?.(ready)
  }

  private publishStatus(status: PlayerStatus): void {
    const key = `${status.state}|${status.message}`
    if (key === this.lastStatusKey) return
    this.lastStatusKey = key
    this.options.onStatus?.(status)
  }

  private unavailableStatus(asset: Asset): PlayerStatus {
    const proxyBuilding = asset.proxy.state === 'pending' || asset.proxy.state === 'building'
    if (proxyBuilding) {
      return { state: 'preparing', message: `Preparing preview for ${asset.name}…` }
    }
    if (asset.proxy.state === 'failed') {
      return {
        state: 'unsupported',
        message: `Preview couldn't be built for ${asset.name}. The original file is still safe.`,
      }
    }
    return {
      state: 'unsupported',
      message: `This file can't be previewed in the browser — export can still encode it.`,
    }
  }

  private setVisualLook(slot: SlotState, shot: ActiveShot | null): void {
    if (!shot) return
    const element = this.visual(slot)
    element.style.filter = this.comparing ? 'none' : lookCssFilter(shot.shot.look)
    element.style.objectFit =
      slot.asset?.kind === 'image' && shot.shot.fit === 'contain' ? 'contain' : 'cover'
    element.style.transformOrigin = 'center center'
    element.style.willChange = 'opacity, transform'
  }

  private syncVideoState(slot: SlotState, shot: ActiveShot, forceSeek: boolean): void {
    const { video } = slot
    if (slot.asset?.kind === 'image' || !slot.ready || slot.failed) return
    // Video elements are silent canvases; all audio is mixed through the audio-voice pool.
    if (!video.muted) video.muted = true
    const rate = shot.shot.speed
    if (video.playbackRate !== rate) video.playbackRate = rate
    const pitchCapable = video as HTMLVideoElement & { webkitPreservesPitch?: boolean }
    pitchCapable.preservesPitch = shot.shot.pitch
    pitchCapable.webkitPreservesPitch = shot.shot.pitch

    if (video.readyState >= 1) {
      const tolerance = this.playing ? TOLERANCE_PLAYING : TOLERANCE_PAUSED
      if (forceSeek || Math.abs(video.currentTime - shot.sourceTime) > tolerance) {
        const max =
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration : shot.sourceTime
        try {
          video.currentTime = clamp(shot.sourceTime, 0, max)
        } catch {
          // Metadata edge; the next ready event retries.
        }
      }
    }
    if (this.playing) this.safePlay(video)
    else if (!video.paused) video.pause()
  }

  private hideSlot(slotIndex: number, pause: boolean): void {
    const slot = this.slots[slotIndex]
    if (!slot) return
    for (const element of [slot.video, slot.image]) {
      element.style.opacity = '0'
      element.style.transform = 'none'
      element.style.zIndex = '1'
    }
    if (pause && !slot.video.paused) slot.video.pause()
  }

  private audioKind(asset: Asset): MediaKind {
    if (asset.kind !== 'video') return 'file'
    if (this.quality === 'full' && this.canPlayOriginal(asset)) return 'file'
    if (asset.proxy.state === 'ready') return 'proxy'
    return 'file'
  }

  private syncAudio(project: Project, frame: PlaybackFrame): void {
    const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]))
    const activeClips = frame.audio.filter((item) => !item.clip.muted)
    const activeIds = new Set(activeClips.map((item) => item.clip.id))
    for (const [id, voice] of this.voices) {
      if (activeIds.has(id)) continue
      voice.element.pause()
      voice.element.removeAttribute('src')
      voice.element.load()
      this.voices.delete(id)
    }

    for (const item of activeClips) {
      const { clip, sourceTime } = item
      const asset = assetsById.get(clip.assetId)
      if (!asset) continue
      const urlKind = this.audioKind(asset)
      const key = `${project.id}:${asset.id}:${urlKind}`
      let voice = this.voices.get(clip.id)
      if (!voice || voice.key !== key) {
        if (voice) {
          voice.element.pause()
          voice.element.removeAttribute('src')
          voice.element.load()
        }
        const element = document.createElement('audio')
        element.preload = 'auto'
        const nextVoice: AudioVoice = { element, key, failed: false }
        element.addEventListener('error', () => {
          nextVoice.failed = true
        })
        element.src = mediaUrl(project.id, asset.id, urlKind)
        element.load()
        voice = nextVoice
        this.voices.set(clip.id, voice)
      }
      const element = voice.element
      if (voice.failed) {
        element.pause()
        continue
      }
      const volume = audioClipPreviewVolume(project, frame, clip)
      element.muted = volume <= 0
      if (Math.abs(element.volume - volume) > 1e-4) element.volume = volume
      if (element.playbackRate !== clip.speed) element.playbackRate = clip.speed
      const pitchCapable = element as HTMLAudioElement & { webkitPreservesPitch?: boolean }
      pitchCapable.preservesPitch = clip.pitch
      pitchCapable.webkitPreservesPitch = clip.pitch
      if (element.readyState >= 1) {
        const tolerance = this.playing ? 0.22 : TOLERANCE_PAUSED
        if (Math.abs(element.currentTime - sourceTime) > tolerance) {
          try {
            element.currentTime = clamp(
              sourceTime,
              0,
              Number.isFinite(element.duration) ? element.duration : sourceTime,
            )
          } catch {
            // Wait for metadata.
          }
        }
      }
      if (this.playing) this.safePlay(element)
      else if (!element.paused) element.pause()
    }
  }

  private reconcile(forceSeek: boolean): void {
    const project = this.project
    if (!project || this.total <= 0) {
      this.hideSlot(0, true)
      this.hideSlot(1, true)
      this.clearVoices()
      this.frame.style.setProperty('--vignette', '0')
      this.frame.style.setProperty('--veil', '0')
      this.frame.dataset.activeShot = ''
      this.frame.dataset.transition = ''
      this.frame.dataset.playing = String(this.playing)
      this.publishReady(false)
      this.publishStatus({ state: 'idle', message: '' })
      return
    }

    const frame = playbackFrameAt(project, this.time)
    const placedShots = layout(project).shots
    const activeBySlot = new Map<number, ActiveShot>()
    for (const item of frame.active) activeBySlot.set(item.index % 2, item)
    const assetsById = new Map(project.assets.map((asset) => [asset.id, asset]))

    let pendingStatus: PlayerStatus | null = null
    let anyReady = false
    let usedOriginalFallback = false
    let usedProxyFallback = false
    const readyBySlot = new Map<number, boolean>()

    // Preload the next shot shortly before its start.
    if (frame.active.length === 1) {
      const current = frame.active[0]
      if (current) {
        const nextShot = project.shots[current.index + 1]
        const nextPlaced = placedShots[current.index + 1]
        const remaining = current.placed.end - this.time
        if (nextShot && nextPlaced && remaining <= 1.1 && remaining >= 0) {
          const nextAsset = assetsById.get(nextShot.assetId)
          const nextSlotIndex = (current.index + 1) % 2
          if (nextAsset && !activeBySlot.has(nextSlotIndex)) {
            const nextKind = pickMediaKind(nextAsset, this.quality, this.canPlayOriginal(nextAsset))
            if (nextKind) {
              const slot = this.ensureSlot(
                nextSlotIndex,
                `${project.id}:${nextAsset.id}:${nextKind}`,
                nextAsset,
                nextKind,
              )
              if (slot.ready && !slot.failed && nextAsset.kind === 'video') {
                const rate = nextShot.speed
                if (slot.video.playbackRate !== rate) slot.video.playbackRate = rate
                const pitchCapable = slot.video as HTMLVideoElement & {
                  webkitPreservesPitch?: boolean
                }
                pitchCapable.preservesPitch = nextShot.pitch
                pitchCapable.webkitPreservesPitch = nextShot.pitch
                if (
                  slot.video.readyState >= 1 &&
                  Math.abs(slot.video.currentTime - nextShot.srcIn) > TOLERANCE_PAUSED
                ) {
                  try {
                    slot.video.currentTime = nextShot.srcIn
                  } catch {
                    // Wait for metadata.
                  }
                }
              }
              if (nextAsset.kind === 'video') {
                slot.video.style.filter = this.comparing ? 'none' : lookCssFilter(nextShot.look)
              } else {
                slot.image.style.filter = this.comparing ? 'none' : lookCssFilter(nextShot.look)
              }
              this.hideSlot(nextSlotIndex, true)
              readyBySlot.set(nextSlotIndex, false)
            }
          }
        }
      }
    }

    for (const [slotIndex, item] of activeBySlot) {
      const asset = assetsById.get(item.shot.assetId)
      const slot = this.slots[slotIndex]
      if (!asset || !slot) continue

      if (asset.kind === 'image') {
        const ensured = this.ensureSlot(slotIndex, `${project.id}:${asset.id}:file`, asset, 'file')
        if (ensured.failed) {
          this.hideSlot(slotIndex, true)
          pendingStatus = pendingStatus ?? {
            state: 'unsupported',
            message: `${asset.name} couldn't be loaded for preview.`,
          }
          readyBySlot.set(slotIndex, false)
          continue
        }
        if (!ensured.ready) {
          this.hideSlot(slotIndex, true)
          pendingStatus = pendingStatus ?? {
            state: 'preparing',
            message: `Loading preview of ${asset.name}…`,
          }
          readyBySlot.set(slotIndex, false)
          continue
        }
        readyBySlot.set(slotIndex, true)
        anyReady = true
        this.setVisualLook(ensured, item)
        continue
      }

      const slotKey = `${project.id}:${asset.id}`
      let kind = pickMediaKind(asset, this.quality, this.canPlayOriginal(asset))
      if (
        kind === 'file' &&
        asset.kind === 'video' &&
        (this.forcedProxy.has(slotKey) ||
          (slot.failed && slot.key?.endsWith(':file') && slot.asset?.id === asset.id))
      ) {
        kind = asset.proxy.state === 'ready' ? 'proxy' : null
      }
      if (kind === null) {
        this.hideSlot(slotIndex, true)
        pendingStatus = pendingStatus ?? this.unavailableStatus(asset)
        readyBySlot.set(slotIndex, false)
        continue
      }
      if (kind === 'file' && asset.kind === 'video') {
        if (this.quality === 'draft' && asset.proxy.state !== 'ready') usedOriginalFallback = true
        if (this.quality === 'full' && !this.canPlayOriginal(asset)) usedProxyFallback = true
      }
      if (this.quality === 'full' && kind === 'proxy' && asset.kind === 'video') {
        usedProxyFallback = true
      }

      const key = `${project.id}:${asset.id}:${kind}`
      const ensured = this.ensureSlot(slotIndex, key, asset, kind)
      if (ensured.failed) {
        this.hideSlot(slotIndex, true)
        pendingStatus = pendingStatus ?? {
          state: 'unsupported',
          message: `${asset.name} couldn't be loaded for preview.`,
        }
        readyBySlot.set(slotIndex, false)
        continue
      }
      if (!ensured.ready) {
        this.hideSlot(slotIndex, true)
        pendingStatus = pendingStatus ?? {
          state: 'preparing',
          message: `Loading preview of ${asset.name}…`,
        }
        readyBySlot.set(slotIndex, false)
        continue
      }

      readyBySlot.set(slotIndex, true)
      anyReady = true
      this.syncVideoState(ensured, item, forceSeek)
      this.setVisualLook(ensured, item)
    }

    const transitionPair =
      frame.transition && frame.active.length === 2
        ? {
            outgoing: frame.active.find((item) => item.role === 'outgoing'),
            incoming: frame.active.find((item) => item.role === 'incoming'),
          }
        : null

    const outSlotIndex = transitionPair?.outgoing ? transitionPair.outgoing.index % 2 : -1
    const inSlotIndex = transitionPair?.incoming ? transitionPair.incoming.index % 2 : -1
    const outSlot = this.slots[outSlotIndex]
    const inSlot = this.slots[inSlotIndex]
    if (
      transitionPair?.outgoing &&
      transitionPair.incoming &&
      frame.transition &&
      outSlot &&
      inSlot
    ) {
      const outReady = readyBySlot.get(outSlotIndex) === true
      const inReady = readyBySlot.get(inSlotIndex) === true
      const visual = transitionVisual(frame.transition, frame.transitionProgress)
      if (outReady && inReady) {
        const outEl = this.visual(outSlot)
        const inEl = this.visual(inSlot)
        outEl.style.opacity = String(visual.outgoingOpacity)
        outEl.style.transform = visual.outgoingTransform
        outEl.style.zIndex = '1'
        inEl.style.opacity = String(visual.incomingOpacity)
        inEl.style.transform = visual.incomingTransform
        inEl.style.zIndex = '2'
        this.frame.style.setProperty('--veil', visual.veil.toFixed(3))
      } else if (outReady || inReady) {
        const readySlot = outReady ? outSlotIndex : inSlotIndex
        for (const idx of [outSlotIndex, inSlotIndex]) {
          if (idx === readySlot) {
            const slot = this.slots[idx]
            if (slot) {
              const element = this.visual(slot)
              element.style.opacity = '1'
              element.style.transform = 'none'
              element.style.zIndex = '2'
            }
          } else {
            this.hideSlot(idx, true)
            readyBySlot.set(idx, false)
          }
        }
        pendingStatus = pendingStatus ?? {
          state: 'preparing',
          message: 'Preparing the transition preview…',
        }
        this.frame.style.setProperty('--veil', '0')
      } else {
        this.hideSlot(outSlotIndex, true)
        this.hideSlot(inSlotIndex, true)
        anyReady = false
        this.frame.style.setProperty('--veil', '0')
      }
    } else {
      for (const [slotIndex, item] of activeBySlot) {
        const slot = this.slots[slotIndex]
        if (!slot) continue
        if (readyBySlot.get(slotIndex)) {
          const element = this.visual(slot)
          element.style.opacity = '1'
          element.style.transform = 'none'
          element.style.zIndex = '2'
        } else {
          this.hideSlot(slotIndex, true)
        }
        this.setVisualLook(slot, item)
      }
      this.frame.style.setProperty('--veil', '0')
    }

    for (let slotIndex = 0; slotIndex < 2; slotIndex += 1) {
      if (!activeBySlot.has(slotIndex)) this.hideSlot(slotIndex, true)
    }

    this.syncAudio(project, frame)

    const noVisuals = frame.active.length === 0
    if (noVisuals) {
      anyReady = true
      pendingStatus = null
    }

    const vignette = this.comparing ? 0 : clamp(frame.vignette * 2.2, 0, 0.9)
    this.frame.style.setProperty('--vignette', vignette.toFixed(3))
    this.frame.dataset.activeShot = frame.active[frame.active.length - 1]?.shot.id ?? ''
    this.frame.dataset.transition = frame.transition ?? ''
    this.frame.dataset.look = this.comparing ? 'Original' : frame.look.preset
    this.frame.dataset.playing = String(this.playing)

    this.publishReady(anyReady)
    if (pendingStatus) {
      this.publishStatus(pendingStatus)
    } else if (anyReady) {
      if (noVisuals) {
        let note = project.shots.length === 0 ? 'Preview on a black canvas' : 'Gap — black frame'
        if (activeAudioClipsAt(project, this.time).some((clip) => !clip.clip.muted)) {
          note =
            note === 'Gap — black frame'
              ? 'Gap — black frame with audio'
              : 'Audio on a black canvas'
        }
        this.publishStatus({ state: 'ready', message: note })
      } else {
        let note = this.quality === 'draft' ? 'Draft preview — proxy' : 'Full preview — original'
        if (this.quality === 'draft' && usedOriginalFallback) {
          note = 'Draft preview — original while proxy builds'
        } else if (this.quality === 'full' && usedProxyFallback) {
          note = 'Full preview — proxy'
        }
        this.publishStatus({ state: 'ready', message: note })
      }
    } else {
      const firstAsset = frame.active[0] ? assetsById.get(frame.active[0].shot.assetId) : undefined
      this.publishStatus(
        firstAsset
          ? this.unavailableStatus(firstAsset)
          : { state: 'preparing', message: 'Preparing preview…' },
      )
    }
  }
}
