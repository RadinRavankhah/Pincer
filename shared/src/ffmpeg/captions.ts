import type { Captions } from '../project'
import type { TextStyleId } from '../styles'

const pad2 = (value: number): string => String(value).padStart(2, '0')

function assTime(seconds: number): string {
  const cs = Math.round(Math.max(0, seconds) * 100)
  const h = Math.floor(cs / 360_000)
  const m = Math.floor((cs % 360_000) / 6000)
  const s = Math.floor((cs % 6000) / 100)
  const c = cs % 100
  return `${h}:${pad2(m)}:${pad2(s)}.${pad2(c)}`
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N')
}

interface StyleSpec {
  fontSize: number
  bold: number
  borderStyle: number
  outline: number
  shadow: number
  primary: string
  outlineColour: string
}

function styleFor(style: TextStyleId, base: number): StyleSpec {
  switch (style) {
    case 'Bold':
      return {
        fontSize: Math.round(base * 1.08),
        bold: -1,
        borderStyle: 1,
        outline: Math.max(2, Math.round(base * 0.075)),
        shadow: 0,
        primary: '&H00FFFFFF',
        outlineColour: '&H00000000',
      }
    case 'Tape':
      return {
        fontSize: base,
        bold: 0,
        borderStyle: 3,
        outline: Math.max(2, Math.round(base * 0.3)),
        shadow: 0,
        primary: '&H00FFFFFF',
        outlineColour: '&H00DB4B2B',
      }
    case 'Box':
      return {
        fontSize: base,
        bold: 0,
        borderStyle: 3,
        outline: Math.max(2, Math.round(base * 0.26)),
        shadow: 0,
        primary: '&H00FFFFFF',
        outlineColour: '&H26000000',
      }
    default:
      return {
        fontSize: base,
        bold: 0,
        borderStyle: 1,
        outline: Math.max(2, Math.round(base * 0.055)),
        shadow: 1,
        primary: '&H00FFFFFF',
        outlineColour: '&H00000000',
      }
  }
}

/**
 * Burn-in captions as an ASS document, scaled to the output frame.
 * Colours: ASS is &HAABBGGRR — Tape box = Paper Studio cobalt (#2B4BDB → &H00DB4B2B).
 */
export function buildCaptionsAss(captions: Captions, width: number, height: number): string {
  const base = Math.round(height * 0.045)
  const spec = styleFor(captions.style, base)
  const marginL = Math.round(width * 0.06)
  const marginR = Math.round(width * 0.06)
  const marginV = Math.round(height * 0.06)

  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Onest,${spec.fontSize},${spec.primary},${spec.primary},${spec.outlineColour},&H00000000,${spec.bold},0,0,0,100,100,0,0,${spec.borderStyle},${spec.outline},${spec.shadow},2,${marginL},${marginR},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ]

  for (const cue of captions.cues) {
    lines.push(
      `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${escapeAssText(cue.text)}`,
    )
  }

  return `${lines.join('\n')}\n`
}
