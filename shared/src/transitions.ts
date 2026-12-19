export const TRANSITION_IDS = [
  'crossfade',
  'fadeblack',
  'slideleft',
  'slideup',
  'whip',
  'zoom',
] as const

export type TransitionId = (typeof TRANSITION_IDS)[number]

export interface TransitionDef {
  id: TransitionId
  label: string
  /** ffmpeg xfade transition name. */
  ffmpeg: string
}

export const TRANSITIONS: readonly TransitionDef[] = [
  { id: 'crossfade', label: 'Crossfade', ffmpeg: 'fade' },
  { id: 'fadeblack', label: 'Fade to black', ffmpeg: 'fadeblack' },
  { id: 'slideleft', label: 'Slide left', ffmpeg: 'slideleft' },
  { id: 'slideup', label: 'Slide up', ffmpeg: 'slideup' },
  { id: 'whip', label: 'Whip pan', ffmpeg: 'smoothleft' },
  { id: 'zoom', label: 'Zoom', ffmpeg: 'zoomin' },
]

/** Every transition overlaps neighbouring shots by this fixed amount (seconds). */
export const TRANSITION_DURATION = 0.6

export function transitionDef(id: TransitionId): TransitionDef {
  const found = TRANSITIONS.find((transition) => transition.id === id)
  if (!found) throw new Error(`Unknown transition: ${id}`)
  return found
}
