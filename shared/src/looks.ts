export type LookPresetName =
  'Original' | 'Warm film' | 'Golden hour' | 'Cool' | 'Faded' | 'B&W' | 'Vivid' | 'Night' | 'Soft'

export interface LookValues {
  exposure: number
  contrast: number
  saturation: number
  warmth: number
  vignette: number
}

export const ORIGINAL_LOOK: Readonly<LookValues> = Object.freeze({
  exposure: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  vignette: 0,
})

const PRESET_RAW: ReadonlyArray<readonly [LookPresetName, LookValues]> = [
  ['Original', { exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 }],
  ['Warm film', { exposure: 0.03, contrast: 0.04, saturation: 0.06, warmth: 0.35, vignette: 0.12 }],
  ['Golden hour', { exposure: 0.08, contrast: 0.06, saturation: 0.12, warmth: 0.3, vignette: 0.1 }],
  ['Cool', { exposure: 0, contrast: 0.04, saturation: 0.02, warmth: -0.35, vignette: 0.08 }],
  ['Faded', { exposure: 0.05, contrast: -0.12, saturation: -0.25, warmth: 0.08, vignette: 0.18 }],
  ['B&W', { exposure: 0.02, contrast: 0.12, saturation: -1, warmth: 0, vignette: 0 }],
  ['Vivid', { exposure: 0.02, contrast: 0.12, saturation: 0.35, warmth: 0.04, vignette: 0 }],
  ['Night', { exposure: -0.1, contrast: 0.1, saturation: -0.15, warmth: -0.25, vignette: 0.2 }],
  ['Soft', { exposure: 0.06, contrast: -0.05, saturation: -0.08, warmth: 0.06, vignette: 0.22 }],
]

export const LOOK_PRESETS: ReadonlyArray<{ name: LookPresetName; values: Readonly<LookValues> }> =
  PRESET_RAW.map(([name, values]) => ({ name, values: Object.freeze({ ...values }) }))

const EPSILON = 1e-6

/** Returns a fresh, mutable copy of a named preset. */
export function makeLook(preset: string): LookValues {
  const found = LOOK_PRESETS.find((candidate) => candidate.name === preset)
  if (!found) throw new Error(`Unknown look preset: ${preset}`)
  return { ...found.values }
}

/** True when any value differs from Original. */
export function lookChanged(look: LookValues): boolean {
  return (
    Math.abs(look.exposure - ORIGINAL_LOOK.exposure) > EPSILON ||
    Math.abs(look.contrast - ORIGINAL_LOOK.contrast) > EPSILON ||
    Math.abs(look.saturation - ORIGINAL_LOOK.saturation) > EPSILON ||
    Math.abs(look.warmth - ORIGINAL_LOOK.warmth) > EPSILON ||
    Math.abs(look.vignette - ORIGINAL_LOOK.vignette) > EPSILON
  )
}

/** Which preset chip should be lit for these values (or 'Custom' after fine-tuning). */
export function presetMatches(look: LookValues): LookPresetName | 'Custom' {
  for (const preset of LOOK_PRESETS) {
    const v = preset.values
    if (
      Math.abs(look.exposure - v.exposure) <= EPSILON &&
      Math.abs(look.contrast - v.contrast) <= EPSILON &&
      Math.abs(look.saturation - v.saturation) <= EPSILON &&
      Math.abs(look.warmth - v.warmth) <= EPSILON &&
      Math.abs(look.vignette - v.vignette) <= EPSILON
    ) {
      return preset.name
    }
  }
  return 'Custom'
}

const round3 = (value: number): number => Number(value.toFixed(3))

/**
 * Preview filter string — must stay in lockstep with the ffmpeg eq/colorbalance/vignette
 * mapping in ffmpeg/command.ts (DESIGN.md parity table).
 */
export function lookCssFilter(look: LookValues): string {
  const parts: string[] = []
  if (Math.abs(look.exposure) > EPSILON) parts.push(`brightness(${round3(1 + look.exposure)})`)
  if (Math.abs(look.contrast) > EPSILON) parts.push(`contrast(${round3(1 + look.contrast)})`)
  if (Math.abs(look.saturation) > EPSILON) {
    parts.push(`saturate(${round3(Math.max(0, 1 + look.saturation))})`)
  }
  if (look.warmth > EPSILON) parts.push(`sepia(${round3(look.warmth * 0.8)})`)
  if (Math.abs(look.warmth) > EPSILON) parts.push(`hue-rotate(${round3(-look.warmth * 12)}deg)`)
  return parts.length > 0 ? parts.join(' ') : 'none'
}
