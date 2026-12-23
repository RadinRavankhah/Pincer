export interface ExportProgress {
  pct: number
  frame: number
  fps: number
  speed: number
  etaSeconds: number
  outTime: number
}

export interface ExportProgressParser {
  pushLine(line: string): ExportProgress | null
  current(): ExportProgress
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000

function parseNumber(value: string): number | null {
  const cleaned = value.trim().replace(/x$/i, '')
  if (!cleaned || cleaned === 'N/A') return null
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : null
}

function parseClock(value: string): number | null {
  const match = /^(\d+):(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(value.trim())
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

/**
 * Parses ffmpeg `-progress pipe:1` key=value blocks into normalized progress.
 * Blocks end with `progress=continue|end`; partial blocks are kept until then.
 */
export function createExportProgressParser(
  totalDuration: number,
  outputFps = 30,
): ExportProgressParser {
  const total = Number.isFinite(totalDuration) ? Math.max(0, totalDuration) : 0
  let current: ExportProgress = {
    pct: 0,
    frame: 0,
    fps: 0,
    speed: 0,
    etaSeconds: 0,
    outTime: 0,
  }
  let block: Partial<ExportProgress> = {}

  function pushLine(line: string): ExportProgress | null {
    const equals = line.indexOf('=')
    if (equals <= 0) return null
    const key = line.slice(0, equals).trim()
    const value = line.slice(equals + 1).trim()

    const parsed = parseNumber(value)
    if (key === 'frame') {
      if (parsed !== null) block.frame = Math.max(0, Math.round(parsed))
    } else if (key === 'fps') {
      if (parsed !== null) block.fps = parsed
    } else if (key === 'speed') {
      if (parsed !== null) block.speed = parsed
    } else if (key === 'out_time_us' || key === 'out_time_ms') {
      if (parsed !== null) block.outTime = Math.max(0, parsed / 1_000_000)
    } else if (key === 'out_time') {
      const clock = parseClock(value)
      if (clock !== null) block.outTime = Math.max(0, clock)
    } else if (key !== 'progress') {
      return null
    }

    if (key !== 'progress') return null

    const frameDerived =
      block.frame !== undefined && outputFps > 0 ? block.frame / outputFps : undefined
    const frame = block.frame ?? current.frame
    const fps = block.fps ?? current.fps
    const speed = block.speed ?? current.speed
    // Video: frame counts are monotonic even when ffmpeg out_time jumps during filter setup.
    const rawOutTime =
      outputFps > 0 && block.frame !== undefined
        ? block.frame / outputFps
        : (block.outTime ?? frameDerived ?? current.outTime)
    const outTime = round3(
      Math.min(total > 0 ? total : Number.POSITIVE_INFINITY, Math.max(0, rawOutTime)),
    )
    const pct = total > 0 ? Math.min(100, Math.max(0, Math.floor((outTime / total) * 100))) : 0
    const etaSeconds = total > 0 && speed > 0 ? Math.max(0, round3((total - outTime) / speed)) : 0
    current = { pct, frame, fps, speed, etaSeconds, outTime }
    block = {}
    return current
  }

  return {
    pushLine,
    current: () => current,
  }
}
