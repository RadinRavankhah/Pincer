import { type Asset, clamp, layout, lookCssFilter, type Project } from '@roughcut/shared'
import { mediaUrl } from './api'
import {
  type ActiveShot,
  type MediaKind,
  musicPreviewVolume,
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
  key: string | null
  asset: Asset | null
  kind: MediaKind | null
  ready: boolean
  failed: boolean
}

interface PlayerOptions {
  videos: [HTMLVideoElement, HTMLVideoElement]
  audio: HTMLAudioElement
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
  private readonly audio: HTMLAudioElement
  private readonly slots: [SlotState, SlotState]
  private readonly options: PlayerOptions
  private readonly cleanups: Array<() => void> = []
  private readonly forcedProxy = new Set<string>()
  private readonly probeVideo: HTMLVideoElement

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
  private musicKey: string | null = null
  private lastProjectId: string | null = null

  constructor(options: PlayerOptions) {
    this.options = options
    this.frame = options.frame
    this.videos = options.videos
    this.audio = options.audio
    this.probeVideo = document.createElement('video')
    this.slots = [
      { video: options.videos[0], key: null, asset: null, kind: null, ready: false, failed: false },
      { video: options.videos[1], key: null, asset: null, kind: null, ready: false, failed: false },
    ]

    this.videos.forEach((video, index) => {
      video.preload = 'auto'
      video.playsInline = true
      video.setAttribute('playsinline', '')
      video.style.opacity = '0'
      const slot = this.slots[index]
      if (!slot) return
      const onMeta = () => {
        if (!slot.key) return
        slot.ready = true
        slot.failed = false
        this.reconcile(true)
      }
      const onError = () => {
        if (!slot.key) return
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

    const onAudioMeta = () => {
      this.reconcile(true)
    }
    this.audio.preload = 'auto'
    this.audio.addEventListener('loadedmetadata', onAudioMeta)
    this.cleanups.push(() => this.audio.removeEventListener('loadedmetadata', onAudioMeta))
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
    }
    this.project = project
    this.total = project ? layout(project).total : 0
    this.time = clamp(this.time, 0, this.total)

    const musicAsset = project?.music
      ? project.assets.find((asset) => asset.id === project.music?.assetId)
      : undefined
    const musicKey = project?.music && musicAsset ? `${project.id}:${musicAsset.id}` : null
    if (musicKey !== this.musicKey) {
      this.musicKey = musicKey
      if (project?.music && musicAsset) {
        this.audio.src = mediaUrl(project.id, musicAsset.id, 'file')
        this.audio.load()
      } else {
        this.audio.pause()
        this.audio.removeAttribute('src')
        this.audio.load()
      }
    }

    if (!project || project.shots.length === 0) this.pause()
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
    if (!this.project || this.total <= 0 || this.project.shots.length === 0) return false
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
    this.audio.pause()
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
    for (const slot of this.slots) {
      slot.video.pause()
      slot.video.removeAttribute('src')
      slot.video.load()
      slot.key = null
    }
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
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

  private ensureSlot(slotIndex: number, key: string, asset: Asset, kind: MediaKind): SlotState {
    const slot = this.slots[slotIndex]
    if (!slot) throw new Error(`Unknown player slot ${slotIndex}`)
    if (slot.key === key) return slot
    slot.video.pause()
    slot.key = key
    slot.asset = asset
    slot.kind = kind
    slot.ready = false
    slot.failed = false
    if (this.project) {
      slot.video.src = mediaUrl(this.project.id, asset.id, kind)
      slot.video.load()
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

  private setVideoLook(slot: SlotState, shot: ActiveShot | null): void {
    if (!shot) return
    const { video } = slot
    video.style.filter = this.comparing ? 'none' : lookCssFilter(shot.shot.look)
    video.style.objectFit = 'cover'
    video.style.transformOrigin = 'center center'
    video.style.willChange = 'opacity, transform'
  }

  private syncVideoState(slot: SlotState, shot: ActiveShot, forceSeek: boolean): void {
    const { video } = slot
    if (!slot.ready || slot.failed) return
    const rate = shot.shot.speed
    if (video.playbackRate !== rate) video.playbackRate = rate
    const pitchCapable = video as HTMLVideoElement & { webkitPreservesPitch?: boolean }
    pitchCapable.preservesPitch = shot.shot.pitch
    pitchCapable.webkitPreservesPitch = shot.shot.pitch
    const volume = this.project ? clamp(this.project.sound.originalVolume, 0, 1) : 1
    if (Math.abs(video.volume - volume) > 1e-4) video.volume = volume
    video.muted = volume <= 0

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
    slot.video.style.opacity = '0'
    slot.video.style.transform = 'none'
    slot.video.style.zIndex = '1'
    if (pause && !slot.video.paused) slot.video.pause()
  }

  private reconcile(forceSeek: boolean): void {
    const project = this.project
    if (!project || this.total <= 0 || project.shots.length === 0) {
      this.hideSlot(0, true)
      this.hideSlot(1, true)
      this.audio.pause()
      this.frame.style.setProperty('--vignette', '0')
      this.frame.style.setProperty('--veil', '0')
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

    for (const [slotIndex, item] of activeBySlot) {
      const asset = assetsById.get(item.shot.assetId)
      const slot = this.slots[slotIndex]
      if (!asset || !slot) continue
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
      this.setVideoLook(ensured, item)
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
        outSlot.video.style.opacity = String(visual.outgoingOpacity)
        outSlot.video.style.transform = visual.outgoingTransform
        outSlot.video.style.zIndex = '1'
        inSlot.video.style.opacity = String(visual.incomingOpacity)
        inSlot.video.style.transform = visual.incomingTransform
        inSlot.video.style.zIndex = '2'
        this.frame.style.setProperty('--veil', visual.veil.toFixed(3))
      } else if (outReady || inReady) {
        const readySlot = outReady ? outSlotIndex : inSlotIndex
        for (const idx of [outSlotIndex, inSlotIndex]) {
          if (idx === readySlot) {
            const slot = this.slots[idx]
            if (slot) {
              slot.video.style.opacity = '1'
              slot.video.style.transform = 'none'
              slot.video.style.zIndex = '2'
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
          const video = slot.video
          video.style.opacity = '1'
          video.style.transform = 'none'
          video.style.zIndex = '2'
        } else {
          this.hideSlot(slotIndex, true)
        }
        this.setVideoLook(slot, item)
      }
      this.frame.style.setProperty('--veil', '0')
    }

    // Preload the next shot's slot shortly before a cut.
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
            let nextKind = pickMediaKind(nextAsset, this.quality, this.canPlayOriginal(nextAsset))
            const nextKey = `${project.id}:${nextAsset.id}`
            if (
              nextKind === 'file' &&
              nextAsset.kind === 'video' &&
              this.forcedProxy.has(nextKey)
            ) {
              nextKind = nextAsset.proxy.state === 'ready' ? 'proxy' : null
            }
            if (nextKind) {
              const slot = this.ensureSlot(
                nextSlotIndex,
                `${project.id}:${nextAsset.id}:${nextKind}`,
                nextAsset,
                nextKind,
              )
              if (slot.ready && !slot.failed) {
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
                slot.video.style.filter = this.comparing ? 'none' : lookCssFilter(nextShot.look)
              }
              this.hideSlot(nextSlotIndex, true)
              readyBySlot.set(nextSlotIndex, false)
            }
          }
        }
      }
    }

    for (let slotIndex = 0; slotIndex < 2; slotIndex += 1) {
      if (!activeBySlot.has(slotIndex)) this.hideSlot(slotIndex, true)
    }

    this.syncMusic(frame, project)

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
      let note = this.quality === 'draft' ? 'Draft preview — proxy' : 'Full preview — original'
      if (this.quality === 'draft' && usedOriginalFallback) {
        note = 'Draft preview — original while proxy builds'
      } else if (this.quality === 'full' && usedProxyFallback) {
        note = 'Full preview — proxy'
      }
      this.publishStatus({ state: 'ready', message: note })
    } else {
      const firstAsset = frame.active[0] ? assetsById.get(frame.active[0].shot.assetId) : undefined
      this.publishStatus(
        firstAsset
          ? this.unavailableStatus(firstAsset)
          : { state: 'preparing', message: 'Preparing preview…' },
      )
    }
  }

  private syncMusic(frame: PlaybackFrame, project: Project): void {
    const audio = this.audio
    if (!project.music || !this.musicKey) {
      if (!audio.paused) audio.pause()
      return
    }
    const volume = musicPreviewVolume(project, frame)
    if (Math.abs(audio.volume - volume) > 1e-4) audio.volume = volume
    audio.muted = volume <= 0
    if (audio.readyState >= 1) {
      const tolerance = this.playing ? 0.22 : TOLERANCE_PAUSED
      if (Math.abs(audio.currentTime - this.time) > tolerance) {
        try {
          audio.currentTime = clamp(
            this.time,
            0,
            Number.isFinite(audio.duration) ? audio.duration : this.time,
          )
        } catch {
          // Wait for metadata.
        }
      }
    }
    if (this.playing) this.safePlay(audio)
    else if (!audio.paused) audio.pause()
  }
}
