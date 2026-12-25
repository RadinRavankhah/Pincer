import { exportPreset } from '../exports'
import { frameSize } from '../frames'
import { layout, type ProjectLayout, type ProjectLayoutShot, shotDuration } from '../layout'
import { type LookValues, lookChanged } from '../looks'
import { outputName } from '../naming'
import type { Asset, AudioClip, Project, Shot, TextOverlay } from '../project'
import { transitionDef } from '../transitions'
import { buildCaptionsAss } from './captions'
import { buildFastCommand } from './fastpath'
import { fastEligible } from './reasons'
import type { BuildResult, ExtraFile } from './types'

const FPS = 30
const SAMPLE_RATE = 48_000
const PREFIX = ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1']
const EPSILON = 1e-6
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6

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

interface VisualMember {
  index: number
  shot: Shot
  placed: ProjectLayoutShot
}

interface VisualRun {
  start: number
  end: number
  members: VisualMember[]
}

function buildRuns(project: Project, timeline: ProjectLayout): VisualRun[] {
  const runs: VisualRun[] = []
  let current: VisualRun | null = null
  project.shots.forEach((shot, index) => {
    const placed = timeline.shots[index]
    if (!placed) return
    const previous = index > 0 ? timeline.shots[index - 1] : undefined
    const connected =
      previous !== undefined &&
      (shot.transition !== null || Math.abs(shot.start - previous.end) <= EPSILON)
    if (!current || !connected) {
      current = { start: shot.start, end: placed.end, members: [] }
      runs.push(current)
    }
    current.members.push({ index, shot, placed })
    current.end = Math.max(current.end, placed.end)
  })
  return runs
}

function buildVisualComposite(
  project: Project,
  timeline: ProjectLayout,
  runs: VisualRun[],
  width: number,
  height: number,
  inputs: string[],
  parts: string[],
  pushInput: (args: string[]) => number,
): string {
  if (project.shots.length === 0) {
    parts.push(
      `color=c=black:s=${width}x${height}:r=${FPS}:d=${fmt(timeline.total, 3)},setsar=1,format=yuv420p[vblack]`,
    )
    return '[vblack]'
  }

  const shotLabels: string[] = []
  project.shots.forEach((shot, index) => {
    const asset = requireAsset(project, shot.assetId)
    if (asset.kind === 'image') {
      const duration = shotDuration(shot)
      const inputIndex = pushInput([
        '-loop',
        '1',
        '-framerate',
        String(FPS),
        '-t',
        fmt(duration, 3),
        '-i',
        asset.file,
      ])
      const chain = [
        `[${inputIndex}:v]trim=start=0:end=${fmt(duration, 3)},setpts=PTS-STARTPTS`,
        `fps=${FPS}`,
      ]
      chain.push(...lookFilters(shot.look))
      if (shot.fit === 'contain') {
        chain.push(
          `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
          'setsar=1',
          'format=yuv420p',
        )
      } else {
        chain.push(
          `scale=${width}:${height}:force_original_aspect_ratio=increase`,
          `crop=${width}:${height}`,
          'setsar=1',
          'format=yuv420p',
        )
      }
      parts.push(`${chain.join(',')}[v${index}]`)
      shotLabels.push(`[v${index}]`)
      return
    }
    if (asset.kind !== 'video') throw new Error(`Shot ${shot.id} needs a video or image asset.`)
    const inputIndex = pushInput([
      '-ss',
      shot.srcIn.toFixed(2),
      '-to',
      shot.srcOut.toFixed(2),
      '-i',
      asset.file,
    ])
    const span = shot.srcOut - shot.srcIn
    const chain = [`[${inputIndex}:v]trim=start=0:end=${fmt(span, 3)},setpts=PTS-STARTPTS`]
    if (shot.speed !== 1) chain.push(`setpts=${fmt(1 / shot.speed, 4)}*PTS`)
    chain.push(`fps=${FPS}`)
    chain.push(...lookFilters(shot.look))
    chain.push(
      `scale=${width}:${height}:force_original_aspect_ratio=increase`,
      `crop=${width}:${height}`,
      'setsar=1',
      'format=yuv420p',
    )
    parts.push(`${chain.join(',')}[v${index}]`)
    shotLabels.push(`[v${index}]`)
  })

  const segments: { label: string; duration: number }[] = []
  let runIndex = 0
  for (const run of runs) {
    // Normalise the run into one label first (concat/xfade across touching shots).
    if (run.members.length === 1) {
      const only = run.members[0]
      if (only) {
        const label = shotLabels[only.index]
        if (label) {
          segments.push({ label, duration: round6(run.end - run.start) })
        }
      }
      runIndex += 1
      continue
    }
    let acc = shotLabels[run.members[0]?.index ?? 0] ?? ''
    if (!acc) throw new Error('Layout mismatch while building visual runs.')
    let runLabel = acc
    for (let step = 1; step < run.members.length; step += 1) {
      const member = run.members[step]
      const previous = run.members[step - 1]
      if (!member || !previous) continue
      const nextLabel = shotLabels[member.index]
      if (!nextLabel) throw new Error('Layout mismatch while joining visual runs.')
      const out = `vrun${runIndex}s${step}`
      const overlap = member.shot.transition !== null ? member.placed.overlapBefore : 0
      if (member.shot.transition !== null && overlap > EPSILON) {
        const def = transitionDef(member.shot.transition)
        const offset = round6(member.placed.start - run.start)
        parts.push(
          `${acc}${nextLabel}xfade=transition=${def.ffmpeg}:duration=${fmt(overlap, 3)}:offset=${fmt(offset, 3)}[${out}]`,
        )
      } else {
        parts.push(`${acc}${nextLabel}concat=n=2:v=1:a=0[${out}]`)
      }
      acc = `[${out}]`
      runLabel = acc
    }
    segments.push({ label: runLabel, duration: round6(run.end - run.start) })
    runIndex += 1
  }

  const piece: { label: string; duration: number }[] = []
  let cursor = 0
  let gapIndex = 0
  let segmentIndex = 0
  for (const run of runs) {
    if (run.start > cursor + EPSILON) {
      const gap = round6(run.start - cursor)
      const label = `vgap${gapIndex}`
      parts.push(
        `color=c=black:s=${width}x${height}:r=${FPS}:d=${fmt(gap, 3)},setsar=1,format=yuv420p[${label}]`,
      )
      piece.push({ label: `[${label}]`, duration: gap })
      gapIndex += 1
    }
    const segment = segments[segmentIndex]
    if (segment) piece.push(segment)
    cursor = run.end
    segmentIndex += 1
  }
  if (timeline.total > cursor + EPSILON) {
    const gap = round6(timeline.total - cursor)
    const label = `vgap${gapIndex}`
    parts.push(
      `color=c=black:s=${width}x${height}:r=${FPS}:d=${fmt(gap, 3)},setsar=1,format=yuv420p[${label}]`,
    )
    piece.push({ label: `[${label}]`, duration: gap })
  }

  if (piece.length === 0) {
    parts.push(
      `color=c=black:s=${width}x${height}:r=${FPS}:d=${fmt(timeline.total, 3)},setsar=1,format=yuv420p[vblack]`,
    )
    return '[vblack]'
  }
  if (piece.length === 1 && piece[0]) return piece[0].label
  parts.push(`${piece.map((item) => item.label).join('')}concat=n=${piece.length}:v=1:a=0[vcomp]`)
  return '[vcomp]'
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
 * the files that must exist in the job cwd. Either the narrow stream-copy fast path, or a
 * full absolute-timeline graph (visual runs + black gaps, separate audio-clip mix).
 */
export function buildExportCommand(project: Project): BuildResult {
  const timeline = layout(project)
  if (timeline.total <= EPSILON) {
    throw new Error('Cannot export an empty project — add a clip, audio, text or caption first.')
  }
  if (fastEligible(project)) return buildFastCommand(project)

  const preset = exportPreset(project.export.presetId)
  const presetId = preset.id
  const wantVideo = presetId !== 'mp3'
  const wantAudio = presetId !== 'gif'
  const hasVisual =
    project.shots.length > 0 ||
    project.text !== null ||
    (project.captions !== null && project.captions.cues.length > 0)
  const hasAudibleClip = project.audioClips.some((clip) => !clip.muted)
  if (presetId === 'gif' && !hasVisual) {
    throw new Error('GIF export needs a video, still, text overlay or caption.')
  }
  if (presetId === 'mp3' && !hasAudibleClip) {
    throw new Error('This cut has no unmuted audio to export as MP3.')
  }

  const output = outputName(project.name, preset.ext)
  const extraFiles: ExtraFile[] = []
  const parts: string[] = []
  const inputs: string[] = []
  let inputCount = 0
  const pushInput = (args: string[]): number => {
    const index = inputCount
    inputs.push(...args)
    inputCount += 1
    return index
  }

  const size = wantVideo ? frameSize(project.canvas.ratio, preset.shortSide ?? 1080) : null
  const width = size?.width ?? 0
  const height = size?.height ?? 0
  const runs = buildRuns(project, timeline)

  let composite = ''
  if (wantVideo) {
    composite = buildVisualComposite(
      project,
      timeline,
      runs,
      width,
      height,
      inputs,
      parts,
      pushInput,
    )
  }

  // —— Separate absolute audio clips ——
  if (wantAudio) {
    const clipIndexById = new Map(project.audioClips.map((clip, index) => [clip.id, index]))
    const baseLabelCache = new Map<string, string>()
    const consumed = new Set<string>()
    const voiceLabels: string[] = []
    const musicLabels: string[] = []

    const ensureClipBase = (clip: AudioClip): string => {
      const cached = baseLabelCache.get(clip.id)
      if (cached) return cached
      const asset = requireAsset(project, clip.assetId)
      if (asset.kind !== 'audio' && !(asset.kind === 'video' && asset.hasAudio)) {
        throw new Error(`${asset.name} has no audio stream to export.`)
      }
      const clipIndex = clipIndexById.get(clip.id) ?? 0
      const inputIndex = pushInput([
        '-ss',
        clip.srcIn.toFixed(2),
        '-to',
        clip.srcOut.toFixed(2),
        '-i',
        asset.file,
      ])
      const span = clip.srcOut - clip.srcIn
      const chain = [`[${inputIndex}:a]atrim=start=0:end=${fmt(span, 3)},asetpts=PTS-STARTPTS`]
      let resampled = false
      if (clip.speed !== 1) {
        if (clip.pitch) {
          chain.push(...atempoChain(clip.speed))
        } else {
          chain.push(`asetrate=${Math.round(SAMPLE_RATE * clip.speed)}`, `aresample=${SAMPLE_RATE}`)
          resampled = true
        }
      }
      const gain = clip.volume * (clip.role === 'source' ? project.sound.originalVolume : 1)
      if (Math.abs(gain - 1) > EPSILON) chain.push(`volume=${fmt(gain, 3)}`)
      if (!resampled) chain.push(`aresample=${SAMPLE_RATE}`)
      chain.push('aformat=channel_layouts=stereo')
      const label = `aBase${clipIndex}`
      parts.push(`${chain.join(',')}[${label}]`)
      const bracketed = `[${label}]`
      baseLabelCache.set(clip.id, bracketed)
      return bracketed
    }

    const silenceLabel = (duration: number, label: string): string => {
      parts.push(
        `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=start=0:end=${fmt(duration, 4)},asetpts=PTS-STARTPTS[${label}]`,
      )
      return `[${label}]`
    }

    for (let runIndex = 0; runIndex < runs.length; runIndex += 1) {
      const run = runs[runIndex]
      if (!run) continue
      let groupable = true
      const plan: {
        member: VisualMember
        step: number
        linked: AudioClip | null
        silent: boolean
      }[] = []
      const candidateClips: AudioClip[] = []
      for (let step = 0; step < run.members.length; step += 1) {
        const member = run.members[step]
        if (!member) continue
        const asset = requireAsset(project, member.shot.assetId)
        const hasSound = asset.kind === 'video' && asset.hasAudio
        if (!hasSound) {
          plan.push({ member, step, linked: null, silent: true })
          continue
        }
        const linked = project.audioClips.find((clip) => clip.linkedShotId === member.shot.id)
        if (!linked || linked.muted) {
          groupable = false
          break
        }
        plan.push({ member, step, linked, silent: false })
        candidateClips.push(linked)
      }
      if (!groupable || plan.length === 0) continue

      const members: { label: string; transition: string | null; overlap: number }[] = plan.map(
        (item) => ({
          label: item.silent
            ? silenceLabel(shotDuration(item.member.shot), `asil${runIndex}s${item.step}`)
            : ensureClipBase(item.linked as AudioClip),
          transition: item.member.shot.transition,
          overlap: item.member.placed.overlapBefore,
        }),
      )
      let acc = members[0]?.label ?? ''
      let runAudioLabel = ''
      if (members.length === 1) {
        runAudioLabel = acc
      } else {
        for (let step = 1; step < members.length; step += 1) {
          const member = members[step]
          if (!member) continue
          const out = `arun${runIndex}s${step}`
          if (member.transition !== null && member.overlap > EPSILON) {
            parts.push(
              `${acc}${member.label}acrossfade=d=${fmt(member.overlap, 3)}:c1=tri:c2=tri[${out}]`,
            )
          } else {
            parts.push(`${acc}${member.label}concat=n=2:v=0:a=1[${out}]`)
          }
          acc = `[${out}]`
          runAudioLabel = acc
        }
        if (!runAudioLabel) runAudioLabel = members[0]?.label ?? ''
      }
      if (!runAudioLabel) continue
      const delayed = `arunD${runIndex}`
      const delayMs = Math.max(0, Math.round(run.start * 1000))
      parts.push(`${runAudioLabel}adelay=${delayMs}:all=1[${delayed}]`)
      voiceLabels.push(`[${delayed}]`)
      for (const clip of candidateClips) consumed.add(clip.id)
    }

    project.audioClips.forEach((clip) => {
      if (clip.muted || consumed.has(clip.id)) return
      const base = ensureClipBase(clip)
      const clipIndex = clipIndexById.get(clip.id) ?? 0
      const delay = `adelay${clipIndex}`
      const delayMs = Math.max(0, Math.round(clip.start * 1000))
      parts.push(`${base}adelay=${delayMs}:all=1[${delay}]`)
      if (clip.role === 'source') voiceLabels.push(`[${delay}]`)
      else musicLabels.push(`[${delay}]`)
    })

    const combineBus = (labels: string[], name: string): string | null => {
      if (labels.length === 0) return null
      const padded: string[] = []
      labels.forEach((label, index) => {
        const out = `${name}Pad${index}`
        parts.push(
          `${label}apad=whole_dur=${fmt(timeline.total, 3)},atrim=start=0:end=${fmt(timeline.total, 3)},asetpts=PTS-STARTPTS[${out}]`,
        )
        padded.push(`[${out}]`)
      })
      if (padded.length === 1) return padded[0] ?? null
      parts.push(
        `${padded.join('')}amix=inputs=${padded.length}:duration=longest:dropout_transition=0:normalize=0[${name}Mix]`,
      )
      parts.push(
        `[${name}Mix]atrim=start=0:end=${fmt(timeline.total, 3)},asetpts=PTS-STARTPTS[${name}]`,
      )
      return `[${name}]`
    }

    const voice = combineBus(voiceLabels, 'voice')
    const music = combineBus(musicLabels, 'music')
    let stage = ''
    if (voice && music) {
      if (project.sound.ducking) {
        parts.push(`${voice}asplit=2[voiceKeep][voiceSc]`)
        parts.push(
          `${music}[voiceSc]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=350[duck]`,
        )
        parts.push(
          '[voiceKeep][duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix]',
        )
      } else {
        parts.push(
          `${voice}${music}amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix]`,
        )
      }
      stage = '[amix]'
    } else if (voice) {
      stage = voice
    } else if (music) {
      stage = music
    } else {
      parts.push(
        `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=start=0:end=${fmt(timeline.total, 3)},asetpts=PTS-STARTPTS[silence]`,
      )
      stage = '[silence]'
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
    parts.push(`${composite}${tail.length > 0 ? tail.join(',') : 'null'}[vout]`)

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
