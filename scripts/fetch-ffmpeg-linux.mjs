import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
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

const FFMPEG_VERSION = '9.1-58-gdc3fa0e87b-linux64-gpl'
const FFMPEG_ASSET = 'ffmpeg-n9.1-58-gdc3fa0e87b-linux64-gpl-9.1.tar.xz'
const FFMPEG_URL = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-12-24-14-01/${FFMPEG_ASSET}`
const FFMPEG_SHA256 = '7c59de2095ab24bf6fd90eff355dc238874a50b12b899e103cf43af90472df35'

const root = fileURLToPath(new URL('..', import.meta.url))
const vendorDir = join(root, 'desktop', 'vendor', 'ffmpeg-linux')
const cacheDir = join(root, 'desktop', 'vendor', 'cache')
const archivePath = join(cacheDir, FFMPEG_ASSET)
const extractDir = join(root, 'desktop', 'vendor', 'ffmpeg-linux-extract')
const versionFile = join(vendorDir, 'version.txt')
const sourceFile = join(vendorDir, 'SOURCE.txt')
const licenseDest = join(vendorDir, 'LICENSE.txt')
const ffmpegDest = join(vendorDir, 'ffmpeg')
const ffprobeDest = join(vendorDir, 'ffprobe')

async function sha256(file) {
  const hash = createHash('sha256')
  hash.update(readFileSync(file))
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
  console.log(`[desktop] downloading Linux FFmpeg ${FFMPEG_VERSION} (${FFMPEG_URL})`)
  const response = await fetch(FFMPEG_URL, {
    redirect: 'follow',
    headers: { 'user-agent': 'pincer-desktop-build' },
  })
  if (!response.ok || !response.body) {
    throw new Error(`Linux FFmpeg download failed with HTTP ${response.status}.`)
  }
  const partial = `${archivePath}.part`
  rmSync(partial, { force: true })
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial))
  const actual = await sha256(partial)
  if (actual !== FFMPEG_SHA256) {
    rmSync(partial, { force: true })
    throw new Error(
      `Linux FFmpeg archive checksum mismatch: expected ${FFMPEG_SHA256}, got ${actual}.`,
    )
  }
  renameSync(partial, archivePath)
}

async function main() {
  mkdirSync(vendorDir, { recursive: true })
  const overrideFfmpeg = process.env.PINCER_FFMPEG_LINUX_EXE?.trim()
  const overrideFfprobe = process.env.PINCER_FFPROBE_LINUX_EXE?.trim()

  if (overrideFfmpeg || overrideFfprobe) {
    if (!overrideFfmpeg || !overrideFfprobe) {
      throw new Error(
        'Set both PINCER_FFMPEG_LINUX_EXE and PINCER_FFPROBE_LINUX_EXE when overriding bundled binaries.',
      )
    }
    if (!existsSync(overrideFfmpeg) || !existsSync(overrideFfprobe)) {
      throw new Error(
        'PINCER_FFMPEG_LINUX_EXE / PINCER_FFPROBE_LINUX_EXE must point to existing files.',
      )
    }
    copyFileSync(overrideFfmpeg, ffmpegDest)
    copyFileSync(overrideFfprobe, ffprobeDest)
    chmodSync(ffmpegDest, 0o755)
    chmodSync(ffprobeDest, 0o755)
    writeFileSync(versionFile, 'local-override\n', 'utf8')
    writeFileSync(
      sourceFile,
      `FFmpeg source: local build override\nffmpeg: ${overrideFfmpeg}\nffprobe: ${overrideFfprobe}\nLicense: check "ffmpeg -L" for the build's license terms (GPL if built with x264).\n`,
      'utf8',
    )
    console.log('[desktop] copied bundled Linux binaries from local override env vars.')
    return
  }

  const cachedAndValid =
    existsSync(ffmpegDest) &&
    existsSync(ffprobeDest) &&
    existsSync(sourceFile) &&
    existsSync(versionFile) &&
    readFileSync(versionFile, 'utf8').trim() === FFMPEG_VERSION
  if (cachedAndValid && !process.argv.includes('--force')) {
    console.log(
      `[desktop] using cached Linux FFmpeg ${FFMPEG_VERSION} in desktop/vendor/ffmpeg-linux.`,
    )
    return
  }

  mkdirSync(cacheDir, { recursive: true })
  if (!process.argv.includes('--force') && existsSync(archivePath)) {
    const cachedHash = await sha256(archivePath)
    if (cachedHash !== FFMPEG_SHA256) {
      console.log('[desktop] cached Linux FFmpeg archive checksum mismatch; downloading again.')
      rmSync(archivePath, { force: true })
    }
  }
  if (!existsSync(archivePath)) {
    await downloadArchive()
  } else {
    console.log('[desktop] reusing verified cached Linux FFmpeg archive.')
  }

  rmSync(extractDir, { recursive: true, force: true })
  mkdirSync(extractDir, { recursive: true })
  console.log('[desktop] extracting Linux FFmpeg archive…')
  // Use repo-relative paths: GNU tar on Windows treats "E:/..." as a remote host.
  // Name xz explicitly: MSYS tar launched from Node on Windows cannot resolve bare "xz".
  const extract = spawnSync(
    'tar',
    [
      '-xf',
      `desktop/vendor/cache/${FFMPEG_ASSET}`,
      '-C',
      'desktop/vendor/ffmpeg-linux-extract',
      '--use-compress-program',
      process.platform === 'win32' ? 'xz.exe' : 'xz',
    ],
    { cwd: root, stdio: 'inherit' },
  )
  if (extract.error || extract.status !== 0) {
    throw new Error(
      `Could not extract Linux FFmpeg archive with tar (exit ${extract.status ?? 'error'}).`,
    )
  }

  const ffmpeg = findFile(extractDir, 'ffmpeg')
  const ffprobe = findFile(extractDir, 'ffprobe')
  const license = findFile(extractDir, 'LICENSE.txt')
  if (!ffmpeg || !ffprobe) {
    throw new Error('The Linux FFmpeg archive did not contain ffmpeg and ffprobe.')
  }
  rmSync(ffmpegDest, { force: true })
  rmSync(ffprobeDest, { force: true })
  copyFileSync(ffmpeg, ffmpegDest)
  copyFileSync(ffprobe, ffprobeDest)
  chmodSync(ffmpegDest, 0o755)
  chmodSync(ffprobeDest, 0o755)
  if (license) copyFileSync(license, licenseDest)
  rmSync(extractDir, { recursive: true, force: true })

  writeFileSync(versionFile, `${FFMPEG_VERSION}\n`, 'utf8')
  writeFileSync(
    sourceFile,
    [
      `FFmpeg ${FFMPEG_VERSION} — Linux x64 GPL static build (GPL v3)`,
      `Archive: ${FFMPEG_URL}`,
      `SHA-256: ${FFMPEG_SHA256}`,
      'Vendor: https://github.com/FFmpeg-Builds/FFmpeg-Builds',
      'FFmpeg source: https://ffmpeg.org/download.html',
      'License details: see licenses/ffmpeg-LICENSE.txt copied from the archive LICENSE.txt.',
      '',
    ].join('\n'),
    'utf8',
  )
  const sizeMb = (statSync(ffmpegDest).size / 1024 / 1024).toFixed(1)
  console.log(`[desktop] Linux FFmpeg ${FFMPEG_VERSION} ready (ffmpeg ${sizeMb} MB).`)
}

main().catch((error) => {
  console.error(
    `[desktop] Linux FFmpeg fetch failed: ${error instanceof Error ? error.message : error}`,
  )
  process.exitCode = 1
})
