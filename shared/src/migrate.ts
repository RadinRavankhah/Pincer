const round6 = (value: number): number => Math.round(value * 1e6) / 1e6
const MIN_SOURCE = 0.3
const TRANSITION = 0.6

interface LegacyShot {
  start: number
  srcIn: number
  srcOut: number
  speed: number
  transition: string | null
}

/**
 * Pure v1→v2 document migration. Kept free of schema imports so project.ts can
 * call it before validating. Any malformed input passes through to fail v2 schema.
 */
export function migrateToV2(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const source = input as Record<string, unknown>
  if (source.version === 2) return input
  if (source.version !== 1) return input

  const rawShots = Array.isArray(source.shots) ? source.shots : []
  const assets = Array.isArray(source.assets) ? source.assets : []
  const assetById = new Map<string, Record<string, unknown>>()
  for (const asset of assets) {
    if (asset && typeof asset === 'object' && !Array.isArray(asset)) {
      const record = asset as Record<string, unknown>
      if (typeof record.id === 'string') assetById.set(record.id, record)
    }
  }

  const legacy: LegacyShot[] = []
  let cursor = 0
  let previousDuration = 0
  rawShots.forEach((raw, index) => {
    const shot = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const srcIn = typeof shot.srcIn === 'number' ? shot.srcIn : 0
    const srcOut = typeof shot.srcOut === 'number' ? shot.srcOut : 0
    const speed = typeof shot.speed === 'number' && shot.speed > 0 ? shot.speed : 1
    const transition =
      index > 0 && typeof shot.transition === 'string' && shot.transition.length > 0
        ? shot.transition
        : null
    const duration = round6((srcOut - srcIn) / speed)
    const overlap = transition
      ? round6(Math.min(TRANSITION, previousDuration, Math.max(0, duration)))
      : 0
    const start = index === 0 ? 0 : round6(cursor - overlap)
    const end = round6(start + duration)
    legacy.push({ start, srcIn, srcOut, speed, transition })
    cursor = end
    previousDuration = duration
  })
  const oldTotal = round6(cursor)

  const shots: Record<string, unknown>[] = []
  const audioClips: Record<string, unknown>[] = []

  rawShots.forEach((raw, index) => {
    const shot = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const derivedStart = legacy[index]?.start ?? 0
    const nextShot: Record<string, unknown> = { ...shot, start: derivedStart }
    shots.push(nextShot)

    const assetId = typeof shot.assetId === 'string' ? shot.assetId : ''
    const asset = assetById.get(assetId)
    if (asset && asset.kind === 'video' && asset.hasAudio === true && typeof shot.id === 'string') {
      audioClips.push({
        id: stableId('src', shot.id),
        assetId,
        role: 'source',
        start: derivedStart,
        srcIn: typeof shot.srcIn === 'number' ? shot.srcIn : 0,
        srcOut: typeof shot.srcOut === 'number' ? shot.srcOut : 0,
        speed: typeof shot.speed === 'number' ? shot.speed : 1,
        pitch: typeof shot.pitch === 'boolean' ? shot.pitch : true,
        volume: 1,
        muted: false,
        linkedShotId: shot.id,
      })
    }
  })

  const music = source.music
  if (music && typeof music === 'object' && !Array.isArray(music)) {
    const record = music as Record<string, unknown>
    const assetId = typeof record.assetId === 'string' ? record.assetId : ''
    const asset = assetById.get(assetId)
    const assetDuration =
      asset && typeof asset.duration === 'number' && asset.duration > 0 ? asset.duration : 0
    const rawOut =
      oldTotal > 0 && assetDuration > 0 ? Math.min(assetDuration, oldTotal) : assetDuration
    audioClips.push({
      id: stableId('mus', assetId),
      assetId,
      role: 'music',
      start: 0,
      srcIn: 0,
      srcOut: rawOut,
      speed: 1,
      pitch: true,
      volume: typeof record.volume === 'number' ? record.volume : 0.6,
      muted: false,
      linkedShotId: null,
    })
  }

  const { music: _music, ...rest } = source
  void _music
  void MIN_SOURCE
  return {
    ...rest,
    version: 2,
    shots,
    audioClips,
  }
}

/** Deterministic, schema-safe id derived from a stable seed. */
export function stableId(prefix: string, seed: string): string {
  let hash = 2166136261
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${prefix}${(hash >>> 0).toString(36)}`
}
