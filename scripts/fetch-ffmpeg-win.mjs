import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const FFMPEG_VERSION = '9.1-essentials'
const FFMPEG_URL = 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip'
const FFMPEG_SHA256 = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'

const root = fileURLToPath(new URL('..', import.meta.url))
const vendorDir = join(root, 'desktop', 'vendor', 'ffmpeg')
const cacheDir = join(root, 'desktop', 'vendor', 'cache')
const archivePath = join(cacheDir, 'ffmpeg-9.1-essentials_build.zip')
const extractDir = join(root, 'desktop', 'vendor', 'ffmpeg-extract')
const versionFile = join(vendorDir, 'version.txt')
const sourceFile = join(vendorDir, 'SOURCE.txt')
const ffmpegDest = join(vendorDir, 'ffmpeg.exe')
const ffprobeDest = join(vendorDir, 'ffprobe.exe')

async function sha256(file) {
  const hash = createHash('sha256')
  const data = readFileSync(file)
  hash.update(data)
  return hash.digest('hex')
}

function findFile(dir, target) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = findFile(full, target)
      if (nested) return nested
    } else if (entry.name.toLowerCase() === target.toLowerCase()) {
      return full
    }
  }
  return null
}

async function downloadArchive() {
  console.log(`[desktop] downloading FFmpeg ${FFMPEG_VERSION} (${FFMPEG_URL})`)
  const response = await fetch(FFMPEG_URL, {
    redirect: 'follow',
    headers: { 'user-agent': 'pincer-desktop-build' },
  })
  if (!response.ok || !response.body) {
    throw new Error(`FFmpeg download failed with HTTP ${response.status}.`)
  }
  const partial = `${archivePath}.part`
  rmSync(partial, { force: true })
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial))
  const actual = await sha256(partial)
  if (actual !== FFMPEG_SHA256) {
    rmSync(partial, { force: true })
    throw new Error(`FFmpeg archive checksum mismatch: expected ${FFMPEG_SHA256}, got ${actual}.`)
  }
  renameSync(partial, archivePath)
}

async function main() {
  mkdirSync(vendorDir, { recursive: true })
  const overrideFfmpeg = process.env.PINCER_FFMPEG_WIN_EXE?.trim()
  const overrideFfprobe = process.env.PINCER_FFPROBE_WIN_EXE?.trim()

  if (overrideFfmpeg || overrideFfprobe) {
    if (!overrideFfmpeg || !overrideFfprobe) {
      throw new Error(
        'Set both PINCER_FFMPEG_WIN_EXE and PINCER_FFPROBE_WIN_EXE when overriding bundled binaries.',
      )
    }
    if (!existsSync(overrideFfmpeg) || !existsSync(overrideFfprobe)) {
      throw new Error(
        'PINCER_FFMPEG_WIN_EXE / PINCER_FFPROBE_WIN_EXE must point to existing files.',
      )
    }
    copyFileSync(overrideFfmpeg, ffmpegDest)
    copyFileSync(overrideFfprobe, ffprobeDest)
    writeFileSync(versionFile, 'local-override\n', 'utf8')
    writeFileSync(
      sourceFile,
      `FFmpeg source: local build override\nffmpeg: ${overrideFfmpeg}\nffprobe: ${overrideFfprobe}\nLicense: check "ffmpeg -L" for the build's license terms (GPL if built with x264).\n`,
      'utf8',
    )
    console.log('[desktop] copied bundled binaries from local override env vars.')
    return
  }

  const cachedAndValid =
    existsSync(ffmpegDest) &&
    existsSync(ffprobeDest) &&
    existsSync(sourceFile) &&
    existsSync(versionFile) &&
    readFileSync(versionFile, 'utf8').trim() === FFMPEG_VERSION
  if (cachedAndValid && !process.argv.includes('--force')) {
    console.log(`[desktop] using cached FFmpeg ${FFMPEG_VERSION} in desktop/vendor/ffmpeg.`)
    return
  }

  mkdirSync(cacheDir, { recursive: true })
  if (!process.argv.includes('--force') && existsSync(archivePath)) {
    const cachedHash = await sha256(archivePath)
    if (cachedHash !== FFMPEG_SHA256) {
      console.log('[desktop] cached FFmpeg archive checksum mismatch; downloading again.')
      rmSync(archivePath, { force: true })
    }
  }
  if (!existsSync(archivePath)) {
    await downloadArchive()
  } else {
    console.log('[desktop] reusing verified cached FFmpeg archive.')
  }

  rmSync(extractDir, { recursive: true, force: true })
  mkdirSync(extractDir, { recursive: true })
  console.log('[desktop] extracting FFmpeg archive…')
  const psQuote = (value) => value.replaceAll("'", "''")
  const extract = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${psQuote(archivePath)}','${psQuote(extractDir)}')`,
    ],
    { stdio: 'inherit' },
  )
  if (extract.status !== 0) {
    throw new Error(`Could not extract FFmpeg archive with PowerShell (exit ${extract.status}).`)
  }

  const ffmpeg = findFile(extractDir, 'ffmpeg.exe')
  const ffprobe = findFile(extractDir, 'ffprobe.exe')
  if (!ffmpeg || !ffprobe) {
    throw new Error('The FFmpeg archive did not contain ffmpeg.exe and ffprobe.exe.')
  }
  rmSync(ffmpegDest, { force: true })
  rmSync(ffprobeDest, { force: true })
  copyFileSync(ffmpeg, ffmpegDest)
  copyFileSync(ffprobe, ffprobeDest)
  rmSync(extractDir, { recursive: true, force: true })

  writeFileSync(versionFile, `${FFMPEG_VERSION}\n`, 'utf8')
  writeFileSync(
    sourceFile,
    [
      `FFmpeg ${FFMPEG_VERSION} — Windows x64 essentials build (GPL v3)`,
      `Archive: ${FFMPEG_URL}`,
      `SHA-256: ${FFMPEG_SHA256}`,
      'Vendor: https://www.gyan.dev/ffmpeg/builds/',
      'FFmpeg source: https://ffmpeg.org/download.html',
      'License details: see licenses/ffmpeg-LICENSE.txt generated from `ffmpeg -L` at build time.',
      '',
    ].join('\n'),
    'utf8',
  )
  const sizeMb = (statSync(ffmpegDest).size / 1024 / 1024).toFixed(1)
  console.log(`[desktop] FFmpeg ${FFMPEG_VERSION} ready (ffmpeg.exe ${sizeMb} MB).`)
}

main().catch((error) => {
  console.error(`[desktop] FFmpeg fetch failed: ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
})
