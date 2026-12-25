/**
 * Real-ffmpeg smoke test for the shared command builder (M1 gate beyond snapshots).
 *
 * Generates tiny synthetic clips with the system ffmpeg, builds projects, runs the exact
 * args from buildExportCommand with cwd = case folder, then probes the result.
 * Usage: pnpm smoke:ffmpeg   (needs ffmpeg + ffprobe on PATH, or FFMPEG_PATH / FFPROBE_PATH)
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type Asset,
  buildExportCommand,
  createEmptyProject,
  layout,
  makeLook,
  type Project,
  parseProject,
} from '../shared/src/index'

const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg'
const FFPROBE = process.env.FFPROBE_PATH ?? 'ffprobe'
const STAMP = '2026-12-20T10:00:00.000Z'
const root = mkdtempSync(join(tmpdir(), 'pincer-smoke-'))
const mediaDir = join(root, 'source-media')
mkdirSync(mediaDir, { recursive: true })
let failures = 0

/** drawtext needs a real fontfile: production places the bundled Onest TTF here as font.ttf. */
function findFont(): string {
  const candidates = [
    fileURLToPath(new URL('../server/assets/fonts/onest-semibold.ttf', import.meta.url)),
    'C:/Windows/Fonts/segoeui.ttf',
    'C:/Windows/Fonts/arial.ttf',
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) throw new Error('No system font found for the drawtext smoke test')
  return found
}

const FONT_FILE = findFont()

function run(bin: string, args: string[], cwd: string) {
  return spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
}

function generate(args: string[], label: string): void {
  const result = run(FFMPEG, args, root)
  if (result.status !== 0) {
    console.error(`✗ could not generate ${label}:\n${(result.stderr ?? '').slice(-1200)}`)
    process.exit(1)
  }
}

function makeVideo(name: string, pattern: string, frequency: number): void {
  generate(
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `${pattern}=size=640x360:rate=30:duration=3`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${frequency}:sample_rate=48000:duration=3`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-g',
      '30',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-shortest',
      join(mediaDir, name),
    ],
    name,
  )
}

interface ProbeStream {
  codec_type: string
  width?: number
  height?: number
}

interface ProbeInfo {
  duration: number
  streams: Array<{ type: string; width: number; height: number }>
}

function probe(file: string): ProbeInfo {
  const result = run(
    FFPROBE,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    root,
  )
  if (result.status !== 0) throw new Error(`ffprobe failed: ${result.stderr}`)
  const data = JSON.parse(result.stdout) as {
    format?: { duration?: string }
    streams?: ProbeStream[]
  }
  return {
    duration: Number(data.format?.duration ?? 0),
    streams: (data.streams ?? []).map((stream) => ({
      type: stream.codec_type,
      width: stream.width ?? 0,
      height: stream.height ?? 0,
    })),
  }
}

function asset(
  id: string,
  name: string,
  kind: 'video' | 'audio',
  duration: number,
  hasAudio = true,
): Asset {
  return {
    id,
    kind,
    name,
    file: `media/${name}`,
    sizeBytes: 100_000,
    duration,
    width: kind === 'video' ? 640 : 0,
    height: kind === 'video' ? 360 : 0,
    fps: kind === 'video' ? 30 : 0,
    hasAudio,
    proxy: { state: 'none' },
    sprite: { state: 'none', cols: 0, rows: 0 },
    waveform: { state: 'none' },
  }
}

function imageAsset(id: string, name: string): Asset {
  return {
    id,
    kind: 'image',
    name,
    file: `media/${name}`,
    sizeBytes: 50_000,
    duration: 0,
    width: 640,
    height: 360,
    fps: 0,
    hasAudio: false,
    proxy: { state: 'none' },
    sprite: { state: 'none', cols: 0, rows: 0 },
    waveform: { state: 'none' },
  }
}

interface Expectation {
  video: boolean
  audio: boolean
  width?: number
  height?: number
  duration?: number
  tolerance?: number
  /** Average RGB mean of a sampled frame at this time must be near zero (black gap). */
  blackAt?: number
  /** Average RGB mean of a sampled frame at this time must be clearly above black. */
  nonBlackAt?: number
}

function frameMean(file: string, time: number, cwd: string): number {
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-ss',
      time.toFixed(3),
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      'scale=32:18',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { cwd, maxBuffer: 4 * 1024 * 1024 },
  )
  const data = result.stdout
  if (result.status !== 0 || !data || data.length === 0) return Number.NaN
  let sum = 0
  for (const value of data) sum += value
  return sum / data.length
}

function runCase(label: string, project: Project, expected: Expectation): void {
  const dir = join(root, label)
  mkdirSync(dir, { recursive: true })
  cpSync(mediaDir, join(dir, 'media'), { recursive: true })
  const validated = parseProject(project)
  const result = buildExportCommand(validated)
  for (const file of result.extraFiles) {
    writeFileSync(join(dir, file.name), file.content, 'utf8')
  }
  if (validated.text !== null) cpSync(FONT_FILE, join(dir, 'font.ttf'))
  const runResult = run(FFMPEG, result.args, dir)
  if (runResult.status !== 0) {
    failures += 1
    console.error(`✗ ${label}: ffmpeg exited ${runResult.status}`)
    console.error((runResult.stderr ?? '').slice(-2000))
    return
  }
  const info = probe(join(dir, result.outputName))
  const video = info.streams.find((stream) => stream.type === 'video')
  const hasAudio = info.streams.some((stream) => stream.type === 'audio')
  const problems: string[] = []
  if (Boolean(video) !== expected.video) problems.push(`video=${Boolean(video)}`)
  if (hasAudio !== expected.audio) problems.push(`audio=${hasAudio}`)
  if (expected.width !== undefined && video?.width !== expected.width) {
    problems.push(`width=${video?.width ?? 0} (want ${expected.width})`)
  }
  if (expected.height !== undefined && video?.height !== expected.height) {
    problems.push(`height=${video?.height ?? 0} (want ${expected.height})`)
  }
  if (expected.duration !== undefined) {
    const tolerance = expected.tolerance ?? 0.2
    if (Math.abs(info.duration - expected.duration) > tolerance) {
      problems.push(
        `duration=${info.duration.toFixed(3)} (want ${expected.duration.toFixed(3)}±${tolerance})`,
      )
    }
  }
  const outputPath = join(dir, result.outputName)
  if (expected.blackAt !== undefined) {
    const mean = frameMean(outputPath, expected.blackAt, dir)
    if (!(mean < 12))
      problems.push(`frame@${expected.blackAt} mean=${mean.toFixed(1)} (want black)`)
  }
  if (expected.nonBlackAt !== undefined) {
    const mean = frameMean(outputPath, expected.nonBlackAt, dir)
    if (!(mean > 24))
      problems.push(`frame@${expected.nonBlackAt} mean=${mean.toFixed(1)} (want picture)`)
  }
  if (problems.length > 0) {
    failures += 1
    console.error(`✗ ${label}: ${problems.join('; ')}`)
    console.error('  probe:', JSON.stringify(info))
    return
  }
  const size = video ? `${video.width}×${video.height}` : 'no video'
  console.log(
    `✓ ${label}: ${result.outputName} · ${info.duration.toFixed(2)} s · ${size} · ${hasAudio ? 'audio' : 'no audio'}${result.fast ? ' · fast path' : ''}`,
  )
}

// ── media ────────────────────────────────────────────────────────────────────
makeVideo('v1.mp4', 'testsrc2', 440)
makeVideo('v2.mp4', 'testsrc', 660)
generate(
  [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=220:sample_rate=48000:duration=4',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '128k',
    join(mediaDir, 'music.mp3'),
  ],
  'music.mp3',
)
generate(
  [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x4F8A8B:s=640x360:rate=30',
    '-frames:v',
    '1',
    join(mediaDir, 'still.png'),
  ],
  'still.png',
)
generate(
  [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x4F8A8B:s=360x360:rate=30',
    '-frames:v',
    '1',
    join(mediaDir, 'square.png'),
  ],
  'square.png',
)

// ── projects ─────────────────────────────────────────────────────────────────
const base = createEmptyProject({ id: 'p_smoke', name: 'Smoke test', now: STAMP })

const fullShots = [
  {
    id: 's_1',
    assetId: 'a_v1',
    start: 0,
    srcIn: 0.2,
    srcOut: 1.6,
    speed: 1.5,
    pitch: true,
    look: { preset: 'Golden hour', ...makeLook('Golden hour') },
    transition: null,
  },
  {
    id: 's_2',
    assetId: 'a_v2',
    start: 0.333333,
    srcIn: 0.1,
    srcOut: 1.5,
    speed: 2,
    pitch: false,
    look: { preset: 'Original', ...makeLook('Original') },
    transition: 'crossfade' as const,
  },
]
const fullTotal = layout({ shots: fullShots }).total

const full: Project = {
  ...base,
  name: 'Smoke full',
  canvas: { ratio: '9:16', fps: 30, ratioChanged: true },
  export: { presetId: 'mp4-720' },
  assets: [
    asset('a_v1', 'v1.mp4', 'video', 3),
    asset('a_v2', 'v2.mp4', 'video', 3),
    asset('a_music', 'music.mp3', 'audio', 4),
  ],
  shots: fullShots,
  audioClips: [
    {
      id: 'ac_s1',
      assetId: 'a_v1',
      role: 'source',
      start: 0,
      srcIn: 0.2,
      srcOut: 1.6,
      speed: 1.5,
      pitch: true,
      volume: 1,
      muted: false,
      linkedShotId: 's_1',
    },
    {
      id: 'ac_s2',
      assetId: 'a_v2',
      role: 'source',
      start: 0.333333,
      srcIn: 0.1,
      srcOut: 1.5,
      speed: 2,
      pitch: false,
      volume: 1,
      muted: false,
      linkedShotId: 's_2',
    },
    {
      id: 'ac_music',
      assetId: 'a_music',
      role: 'music',
      start: 0,
      srcIn: 0,
      srcOut: fullTotal,
      speed: 1,
      pitch: true,
      volume: 0.3,
      muted: false,
      linkedShotId: null,
    },
  ],
  sound: { originalVolume: 0.8, ducking: true, normalize: true },
  text: {
    text: "It's 5:00 — 100% café",
    style: 'Tape',
    size: 46,
    color: '#F2ECDF',
    x: 0.5,
    y: 0.2,
    start: 0.1,
    end: 0.8,
  },
  captions: { style: 'Box', cues: [{ start: 0.05, end: 0.8, text: 'A quiet evening' }] },
}

const clean: Project = {
  ...base,
  name: 'Smoke clean',
  assets: [asset('a_v1', 'v1.mp4', 'video', 3)],
  shots: [
    {
      id: 's_1',
      assetId: 'a_v1',
      start: 0,
      srcIn: 1.0,
      srcOut: 2.5,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    },
  ],
  audioClips: [
    {
      id: 'ac_s1',
      assetId: 'a_v1',
      role: 'source',
      start: 0,
      srcIn: 1.0,
      srcOut: 2.5,
      speed: 1,
      pitch: true,
      volume: 1,
      muted: false,
      linkedShotId: 's_1',
    },
  ],
}

const muted: Project = {
  ...base,
  name: 'Smoke muted',
  assets: [asset('a_mute', 'v1.mp4', 'video', 3, false)],
  shots: [
    {
      id: 's_1',
      assetId: 'a_mute',
      start: 0,
      srcIn: 1.0,
      srcOut: 2.0,
      speed: 1,
      pitch: true,
      look: { preset: 'Soft', ...makeLook('Soft') },
      transition: null,
    },
  ],
  audioClips: [],
  export: { presetId: 'mp4-720' },
}

const gapStill: Project = {
  ...base,
  name: 'Smoke gap still',
  export: { presetId: 'mp4-720' },
  assets: [imageAsset('a_still', 'still.png'), asset('a_v2', 'v2.mp4', 'video', 3, false)],
  shots: [
    {
      id: 's_still',
      assetId: 'a_still',
      start: 0,
      srcIn: 0,
      srcOut: 1,
      speed: 1,
      pitch: false,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    },
    {
      id: 's_v2',
      assetId: 'a_v2',
      start: 2,
      srcIn: 0,
      srcOut: 1,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    },
  ],
  audioClips: [],
}

const fitLetterbox: Project = {
  ...base,
  name: 'Smoke fit letterbox',
  export: { presetId: 'mp4-720' },
  assets: [imageAsset('a_square', 'square.png')],
  shots: [
    {
      id: 's_square',
      assetId: 'a_square',
      start: 0,
      srcIn: 0,
      srcOut: 1,
      speed: 1,
      pitch: false,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
      fit: 'contain',
    },
  ],
  audioClips: [],
}

const audioOnly: Project = {
  ...base,
  name: 'Smoke audio only',
  export: { presetId: 'mp4-720' },
  assets: [asset('a_music', 'music.mp3', 'audio', 4)],
  shots: [],
  audioClips: [
    {
      id: 'ac_music',
      assetId: 'a_music',
      role: 'music',
      start: 1,
      srcIn: 0,
      srcOut: 2,
      speed: 1,
      pitch: true,
      volume: 0.6,
      muted: false,
      linkedShotId: null,
    },
  ],
}

const textOnly: Project = {
  ...base,
  name: 'Smoke text only',
  export: { presetId: 'mp4-720' },
  shots: [],
  audioClips: [],
  text: {
    text: 'Only words',
    style: 'Clean',
    size: 46,
    color: '#F2ECDF',
    x: 0.5,
    y: 0.45,
    start: 0,
    end: 1,
  },
}

// ── run ──────────────────────────────────────────────────────────────────────
let totalCases = 0
function smokeCase(label: string, project: Project, expected: Expectation): void {
  totalCases += 1
  runCase(label, project, expected)
}

smokeCase('full-mp4', full, {
  video: true,
  audio: true,
  width: 720,
  height: 1280,
  duration: fullTotal,
})
smokeCase('clean-fast', clean, { video: true, audio: true, duration: 1.5, tolerance: 0.4 })
smokeCase('muted-silence', muted, {
  video: true,
  audio: true,
  width: 1280,
  height: 720,
  duration: 1.0,
  tolerance: 0.2,
})
smokeCase(
  'full-gif',
  { ...full, name: 'Smoke gif', export: { presetId: 'gif' } },
  { video: true, audio: false, width: 480, height: 854, duration: fullTotal, tolerance: 0.25 },
)
smokeCase(
  'full-mp3',
  { ...full, name: 'Smoke mp3', export: { presetId: 'mp3' } },
  { video: false, audio: true, duration: fullTotal, tolerance: 0.25 },
)
smokeCase('gap-still-mp4', gapStill, {
  video: true,
  audio: true,
  width: 1280,
  height: 720,
  duration: 3,
  tolerance: 0.25,
  blackAt: 1.5,
  nonBlackAt: 0.5,
})
smokeCase('fit-letterbox-mp4', fitLetterbox, {
  video: true,
  audio: true,
  width: 1280,
  height: 720,
  duration: 1,
  tolerance: 0.25,
  nonBlackAt: 0.5,
})
smokeCase('audio-only-mp4', audioOnly, {
  video: true,
  audio: true,
  width: 1280,
  height: 720,
  duration: 3,
  tolerance: 0.25,
})
smokeCase('text-only-mp4', textOnly, {
  video: true,
  audio: true,
  width: 1280,
  height: 720,
  duration: 1,
  tolerance: 0.25,
})

if (failures > 0) {
  console.error(`\n${failures} smoke export(s) failed. Files kept at ${root}`)
  process.exit(1)
}
rmSync(root, { recursive: true, force: true })
console.log(`\nAll ${totalCases} real-ffmpeg smoke exports passed.`)
