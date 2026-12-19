export const RATIO_IDS = ['16:9', '9:16', '1:1', '4:5'] as const

export type RatioId = (typeof RATIO_IDS)[number]

export const RATIOS: Record<RatioId, { w: number; h: number }> = {
  '16:9': { w: 16, h: 9 },
  '9:16': { w: 9, h: 16 },
  '1:1': { w: 1, h: 1 },
  '4:5': { w: 4, h: 5 },
}

const even = (value: number): number => Math.max(2, Math.round(value / 2) * 2)

/**
 * Output pixels for a canvas shape at a given short-side size.
 * 1080 → 16:9 1920×1080 · 9:16 1080×1920 · 1:1 1080×1080 · 4:5 1080×1350
 * 720  → 16:9 1280×720  · 9:16 720×1280  · 1:1 720×720  · 4:5 720×900
 */
export function frameSize(ratio: RatioId, shortSide: number): { width: number; height: number } {
  const { w, h } = RATIOS[ratio]
  if (w === h) return { width: even(shortSide), height: even(shortSide) }
  if (w > h) return { width: even((shortSide * w) / h), height: even(shortSide) }
  return { width: even(shortSide), height: even((shortSide * h) / w) }
}
