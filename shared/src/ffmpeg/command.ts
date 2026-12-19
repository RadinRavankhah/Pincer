import { exportPreset } from '../exports'
import { frameSize } from '../frames'
import { layout, type ProjectLayout } from '../layout'
import { type LookValues, lookChanged } from '../looks'
import { outputName } from '../naming'
import type { Asset, Project, Shot, TextOverlay } from '../project'
import { transitionDef } from '../transitions'
import { buildCaptionsAss } from './captions'
import { buildFastCommand } from './fastpath'
import { fastEligible } from './reasons'
import type { BuildResult, ExtraFile } from './types'

const FPS = 30
const SAMPLE_RATE = 48_000
const PREFIX = ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1']
const EPSILON = 1e-9

/** Compact fixed-precision number for filter strings: 11.800 → "11.8", 0.500 → "0.5". */
const fmt = (value: number, digits = 3): string => String(Number(value.toFixed(digits)))

function requireAsset(project: Project, assetId: string): Asset {
  const asset = project.assets.find((candidate) => candidate.id === assetId)
  if (!asset) throw new Error(`Missing asset: ${assetId}`)
  return asset
}

function atempoChain(speed: number): string[] {
  const parts: string[] = []
  let remaining = speed
  while (remaining > 2 + EPSILON) {
    parts.push('atempo=2')
    remaining /= 2
  }
  while (remaining < 0.5 - EPSILON) {
    parts.push('atempo=0.5')
    remaining /= 0.5
  }
  parts.push(`atempo=${fmt(remaining, 4)}`)
  return parts
}

/** Preview filter (looks.ts lookCssFilter) parity: same five values, same order. */
function lookFilters(look: LookValues): string[] {
  if (!lookChanged(look)) return []
  const filters: string[] = []
  if (
    Math.abs(look.exposure) > EPSILON ||
    Math.abs(look.contrast) > EPSILON ||
    Math.abs(look.saturation) > EPSILON
  ) {
    filters.push(
      `eq=brightness=${fmt(look.exposure, 3)}:contrast=${fmt(1 + look.contrast, 3)}:saturation=${fmt(Math.max(0, 1 + look.saturation), 3)}`,
    )
  }
  if (Math.abs(look.warmth) > EPSILON) {
    filters.push(`colorbalance=rs=${fmt(look.warmth * 0.6, 3)}:bs=${fmt(-look.warmth * 0.5, 3)}`)
  }
  if (look.vignette > EPSILON) {
    filters.push(`vignette=PI/${fmt(Math.max(4, 8 - look.vignette * 8), 2)}`)
  }
  return filters
}

function buildVideoChain(index: number, shot: Shot, width: number, height: number): string {
  const span = shot.srcOut - shot.srcIn
  const parts = [`[${index}:v]trim=start=0:end=${fmt(span, 3)},setpts=PTS-STARTPTS`]
  if (shot.speed !== 1) parts.push(`setpts=${fmt(1 / shot.speed, 4)}*PTS`)
  parts.push(`fps=${FPS}`)
  parts.push(...lookFilters(shot.look))
  parts.push(
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    'setsar=1',
    'format=yuv420p',
  )
  return `${parts.join(',')}[v${index}]`
}

function buildAudioChain(index: number, project: Project, shot: Shot, asset: Asset): string {
  const span = shot.srcOut - shot.srcIn
  if (!asset.hasAudio) {
    const outDuration = span / shot.speed
    return `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=start=0:end=${fmt(outDuration, 4)},asetpts=PTS-STARTPTS[a${index}]`
  }
  const parts = [`[${index}:a]atrim=start=0:end=${fmt(span, 3)},asetpts=PTS-STARTPTS`]
  let resampled = false
  if (shot.speed !== 1) {
    if (shot.pitch) {
      parts.push(...atempoChain(shot.speed))
    } else {
      parts.push(`asetrate=${Math.round(SAMPLE_RATE * shot.speed)}`, `aresample=${SAMPLE_RATE}`)
      resampled = true
    }
  }
  if (project.sound.originalVolume !== 1) {
    parts.push(`volume=${fmt(project.sound.originalVolume, 3)}`)
  }
  if (!resampled) parts.push(`aresample=${SAMPLE_RATE}`)
  parts.push('aformat=channel_layouts=stereo')
  return `${parts.join(',')}[a${index}]`
}

function joinChains(
  kind: 'v' | 'a',
  labels: string[],
  shots: readonly Shot[],
  timeline: ProjectLayout,
  parts: string[],
): string {
  let acc = labels[0] ?? ''
  for (let index = 1; index < labels.length; index += 1) {
    const shot = shots[index]
    const slot = timeline.shots[index]
    const label = labels[index]
    if (!shot || !slot || !label) throw new Error('Layout mismatch while building the command')
    const out = `[${kind}join${index}]`
    if (kind === 'v') {
      if (shot.transition) {
        const def = transitionDef(shot.transition)
        parts.push(
          `${acc}${label}xfade=transition=${def.ffmpeg}:duration=${fmt(slot.overlapBefore, 3)}:offset=${fmt(slot.start, 3)}${out}`,
        )
      } else {
        parts.push(`${acc}${label}concat=n=2:v=1:a=0${out}`)
      }
    } else if (shot.transition) {
      parts.push(`${acc}${label}acrossfade=d=${fmt(slot.overlapBefore, 3)}:c1=tri:c2=tri${out}`)
    } else {
      parts.push(`${acc}${label}concat=n=2:v=0:a=1${out}`)
    }
    acc = out
  }
  return acc
}

function hexColor(color: string): string {
  return `0x${color.replace('#', '').toUpperCase()}`
}

/**
 * Inline drawtext escaping is a minefield (colons, quotes, %, commas), so the overlay
 * text travels in title.txt (textfile=, expansion=none so % stays literal) — see extraFiles.
 * fontfile=font.ttf avoids
 * fontconfig entirely: consumers must place the bundled Onest TTF in the job dir as
 * font.ttf whenever project.text is set (Onest.ttf → job cwd, see BUILD_PLAN §5.4).
 * Option order is snapshot-locked.
 */
function drawtextLine(text: TextOverlay, height: number): string {
  const fontSize = Math.max(12, Math.round((text.size * height) / 720))
  const boxBorder = Math.max(2, Math.round((10 * height) / 720))
  const options = [
    'fontfile=font.ttf',
    'textfile=title.txt',
    'expansion=none',
    `fontsize=${fontSize}`,
    `fontcolor=${text.style === 'Tape' ? '0xFFFFFF' : hexColor(text.color)}`,
    `x=(w-text_w)*${fmt(text.x, 2)}`,
    `y=(h-text_h)*${fmt(text.y, 2)}`,
  ]
  if (text.style === 'Tape') {
    options.push('box=1', 'boxcolor=0x2B4BDB@1', `boxborderw=${boxBorder}`)
  } else if (text.style === 'Box') {
    options.push('box=1', 'boxcolor=black@0.82', `boxborderw=${boxBorder}`)
  } else if (text.style === 'Bold') {
    options.push('shadowcolor=black@0.85', 'shadowx=2', 'shadowy=2')
  } else {
    options.push('shadowcolor=black@0.6', 'shadowx=2', 'shadowy=2')
  }
  return `drawtext=${options.join(':')}`
}

/**
 * Build the real ffmpeg command for a project. Pure function: returns args + filter graph +
 * the files that must exist in the job cwd. Either the stream-copy fast path, or a full
 * filter graph (per-shot normalise → looks → join/transitions → overlay/captions → audio mix).
 */
export function buildExportCommand(project: Project): BuildResult {
  if (project.shots.length === 0) {
    throw new Error('Cannot export an empty project — add a shot first.')
  }
  if (fastEligible(project)) return buildFastCommand(project)

  const preset = exportPreset(project.export.presetId)
  const presetId = preset.id
  const wantVideo = presetId !== 'mp3'
  const wantAudio = presetId !== 'gif'
  const output = outputName(project.name, preset.ext)
  const extraFiles: ExtraFile[] = []
  const parts: string[] = []
  const timeline = layout(project)

  const size = wantVideo ? frameSize(project.canvas.ratio, preset.shortSide ?? 1080) : null
  const width = size?.width ?? 0
  const height = size?.height ?? 0

  const inputs: string[] = []
  for (const shot of project.shots) {
    const asset = requireAsset(project, shot.assetId)
    inputs.push('-ss', shot.srcIn.toFixed(2), '-to', shot.srcOut.toFixed(2), '-i', asset.file)
  }
  const musicInputIndex = project.shots.length
  const musicAsset = project.music ? requireAsset(project, project.music.assetId) : null
  if (project.music && musicAsset && wantAudio) inputs.push('-i', musicAsset.file)

  let videoBase = ''
  if (wantVideo) {
    const labels: string[] = []
    project.shots.forEach((shot, index) => {
      parts.push(buildVideoChain(index, shot, width, height))
      labels.push(`[v${index}]`)
    })
    videoBase = joinChains('v', labels, project.shots, timeline, parts)
  }

  if (wantAudio) {
    const labels: string[] = []
    project.shots.forEach((shot, index) => {
      const asset = requireAsset(project, shot.assetId)
      parts.push(buildAudioChain(index, project, shot, asset))
      labels.push(`[a${index}]`)
    })
    const voice = joinChains('a', labels, project.shots, timeline, parts)
    let stage = voice

    if (project.music && musicAsset) {
      parts.push(
        `[${musicInputIndex}:a]atrim=start=0:end=${fmt(timeline.total, 3)},asetpts=PTS-STARTPTS,volume=${fmt(project.music.volume, 3)},aresample=${SAMPLE_RATE},aformat=channel_layouts=stereo[mus]`,
      )
      if (project.sound.ducking) {
        parts.push(`${voice}asplit=2[voice][sc]`)
        parts.push('[mus][sc]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=350[duck]')
        parts.push('[voice][duck]amix=inputs=2:duration=first:normalize=0[amix]')
      } else {
        parts.push(`${voice}[mus]amix=inputs=2:duration=first:normalize=0[amix]`)
      }
      stage = '[amix]'
    }

    if (project.sound.normalize) {
      parts.push(`${stage}loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.95[aout]`)
    } else {
      parts.push(`${stage}alimiter=limit=0.95[aout]`)
    }
  }

  if (wantVideo) {
    const tail: string[] = []
    if (project.text !== null) {
      extraFiles.push({ name: 'title.txt', content: project.text.text })
      tail.push(drawtextLine(project.text, height))
    }
    if (project.captions && project.captions.cues.length > 0) {
      extraFiles.push({
        name: 'captions.ass',
        content: buildCaptionsAss(project.captions, width, height),
      })
      tail.push('subtitles=captions.ass')
    }
    parts.push(`${videoBase}${tail.length > 0 ? tail.join(',') : 'null'}[vout]`)

    if (presetId === 'gif') {
      parts.push('[vout]fps=12,split[gpal0][gpal1]')
      parts.push('[gpal0]palettegen=stats_mode=diff[gpal]')
      parts.push('[gpal1][gpal]paletteuse=dither=bayer[gifout]')
    }
  }

  const filterGraph = parts.join(';\n')
  const args: string[] = [...PREFIX, ...inputs, '-filter_complex', filterGraph]

  if (presetId === 'mp3') {
    args.push('-map', '[aout]', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', output)
  } else if (presetId === 'gif') {
    args.push('-map', '[gifout]', '-an', '-loop', '0', output)
  } else {
    const is720 = presetId === 'mp4-720'
    args.push(
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      is720 ? '21' : '19',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      is720 ? '160k' : '192k',
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      output,
    )
  }

  return { presetId, outputName: output, fast: false, args, filterGraph, extraFiles }
}

const SAFE_ARG = /^[A-Za-z0-9_./:=+@%,-]+$/

function shellQuote(arg: string): string {
  if (arg.length > 0 && SAFE_ARG.test(arg)) return arg
  return `'${arg.replace(/'/g, "'\\''")}'`
}

/** Copy-pasteable one-liner for the "Under the hood" peek. Display only. */
export function toShellCommand(result: BuildResult, binary = 'ffmpeg'): string {
  return [binary, ...result.args.map(shellQuote)].join(' ')
}
