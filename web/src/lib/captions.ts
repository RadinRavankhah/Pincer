import type { CaptionCue } from '@roughcut/shared'

const EPSILON = 1e-4
const round3 = (value: number): number => Math.round(value * 1000) / 1000

function parseTimestamp(token: string): number | null {
  const parts = token.trim().replace(',', '.').split(':')
  if (parts.length !== 2 && parts.length !== 3) return null
  const seconds = Number(parts[parts.length - 1])
  const minutes = Number(parts[parts.length - 2])
  const hours = parts.length === 3 ? Number(parts[0]) : 0
  if (
    !Number.isFinite(seconds) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(hours) ||
    seconds < 0 ||
    seconds >= 60 ||
    minutes < 0 ||
    minutes >= 60 ||
    hours < 0
  ) {
    return null
  }
  return round3(hours * 3600 + minutes * 60 + seconds)
}

function cleanCueText(lines: readonly string[]): string {
  return lines
    .join(' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

/** Parse an .srt or .vtt file into sorted, non-overlapping caption cues. */
export function parseCaptionFile(content: string): CaptionCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const blocks = normalized.split(/\n[ \t]*\n+/)
  const cues: CaptionCue[] = []

  for (const block of blocks) {
    const lines = block.split('\n')
    const timingIndex = lines.findIndex((line) => line.includes('-->'))
    if (timingIndex < 0) continue
    const timingLine = lines[timingIndex]
    if (!timingLine) continue
    const [left, right] = timingLine.split('-->')
    if (!left || !right) continue
    const start = parseTimestamp(left)
    const endToken = right.trim().split(/\s+/)[0]
    const end = endToken ? parseTimestamp(endToken) : null
    if (start === null || end === null || end <= start + EPSILON) continue
    const text = cleanCueText(lines.slice(timingIndex + 1))
    if (!text) continue
    cues.push({ start, end, text })
  }

  return cues.sort((a, b) => a.start - b.start || a.end - b.end)
}

/** Clamp imported cues to the cut, drop anything outside it and resolve overlaps. */
export function fitCuesToCut(
  cues: readonly CaptionCue[],
  total: number,
  maxLength = 300,
): CaptionCue[] {
  const safeTotal = Math.max(0, total)
  const sorted = cues.map((cue) => ({ ...cue })).sort((a, b) => a.start - b.start || a.end - b.end)
  const fitted: CaptionCue[] = []
  let previousEnd = 0

  for (const cue of sorted) {
    if (!Number.isFinite(cue.start) || !Number.isFinite(cue.end)) continue
    if (cue.end <= 0 || cue.start >= safeTotal - EPSILON) continue
    const text = cue.text.replace(/\s+/g, ' ').trim().slice(0, maxLength)
    if (!text) continue
    const start = round3(Math.max(0, cue.start, previousEnd))
    const end = round3(Math.min(safeTotal, cue.end))
    if (end <= start + EPSILON) continue
    fitted.push({ start, end, text })
    previousEnd = end
  }

  return fitted
}
