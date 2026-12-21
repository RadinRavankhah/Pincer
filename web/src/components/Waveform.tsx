import { useEffect, useMemo, useState } from 'react'
import { getWaveformPeaks } from '../lib/api'

interface WaveformProps {
  projectId: string
  assetId: string
  className?: string
}

/**
 * Draws 400 normalised peaks as one mirrored SVG shape. While the server is still
 * building the waveform (202) it retries every 0.9 s, then shows a calm placeholder.
 */
export function Waveform({ projectId, assetId, className }: WaveformProps) {
  const [peaks, setPeaks] = useState<number[] | null>(null)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    setPeaks(null)
    const load = async () => {
      try {
        const result = await getWaveformPeaks(projectId, assetId)
        if (!alive) return
        if (result) {
          setPeaks(result)
          return
        }
      } catch {
        return
      }
      if (!alive) return
      timer = setTimeout(() => {
        void load()
      }, 900)
    }
    void load()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [projectId, assetId])

  const path = useMemo(() => {
    if (!peaks || peaks.length === 0) return ''
    const count = peaks.length
    const top: string[] = []
    const bottom: string[] = []
    for (let index = 0; index < count; index += 1) {
      const x = ((index / (count - 1)) * 400).toFixed(2)
      const value = Math.max(0.03, Math.min(1, peaks[index] ?? 0))
      const half = value * 46
      top.push(`${x},${(50 - half).toFixed(2)}`)
      bottom.push(`${x},${(50 + half).toFixed(2)}`)
    }
    bottom.reverse()
    return `M${top.join(' L')} L${bottom.join(' L')} Z`
  }, [peaks])

  if (!path) {
    return <span className={`wave-waiting ${className ?? ''}`} aria-hidden="true" />
  }
  return (
    <svg
      className={`wave-svg ${className ?? ''}`}
      viewBox="0 0 400 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  )
}
