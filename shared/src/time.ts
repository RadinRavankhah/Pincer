export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

const pad2 = (value: number): string => String(value).padStart(2, '0')

/** mm:ss.cc — frame-true clock shown in the viewer. Rounds up across the minute (59.999 → 01:00.00). */
export function fmtTC(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const totalCs = Math.round(safe * 100)
  const mins = Math.floor(totalCs / 6000)
  const secs = Math.floor((totalCs % 6000) / 100)
  const cs = totalCs % 100
  return `${pad2(mins)}:${pad2(secs)}.${pad2(cs)}`
}

/** Short duration label for clips and summaries: "8.3 s" under a minute, "1:02" above. */
export function fmtDur(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const rounded = Math.round(safe * 10) / 10
  if (rounded < 60) return `${rounded.toFixed(1)} s`
  const mins = Math.floor(rounded / 60)
  const secs = Math.round(rounded - mins * 60)
  if (secs === 60) return `${mins + 1}:00`
  return `${mins}:${pad2(secs)}`
}

/** Friendly estimate: "≈ 45 s", "≈ 1 min 15 s", "≈ 2 min". Never "0 s". */
export function fmtEst(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const total = Math.max(1, Math.round(safe))
  if (total < 60) return `≈ ${total} s`
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return secs > 0 ? `≈ ${mins} min ${secs} s` : `≈ ${mins} min`
}
