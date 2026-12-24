import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const desktopDir = join(root, 'desktop')
const stagingDir = join(desktopDir, 'staging')
const distDir = join(desktopDir, 'dist')
const releaseDir = join(desktopDir, 'release')
const vendorDir = join(desktopDir, 'vendor', 'ffmpeg')
const webDist = join(root, 'web', 'dist')
const isWindows = process.platform === 'win32'
const wantsDirOnly = process.argv.includes('--dir')
const skipFetch = process.argv.includes('--skip-fetch')

function run(label, command, args, shell = false) {
  console.log(`\n[desktop] ${label}`)
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${label} failed (exit ${result.status ?? 'unknown'}).`)
  }
}

function runPnpm(label, args) {
  run(label, 'pnpm', args, isWindows)
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function sizeMb(file) {
  return (statSync(file).size / 1024 / 1024).toFixed(1)
}

async function main() {
  if (!isWindows) {
    throw new Error(
      'desktop:build currently targets Windows x64 only. Run it on Windows or use the desktop-release GitHub workflow.',
    )
  }

  const desktopPkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
  const version = String(desktopPkg.version ?? '0.0.0')
  const desktopRequire = createRequire(join(desktopDir, 'package.json'))

  runPnpm('Building shared/server/web', ['build'])
  if (!existsSync(join(webDist, 'index.html'))) {
    throw new Error('web/dist/index.html is missing after the web build.')
  }

  if (!skipFetch) {
    run('Preparing bundled FFmpeg binaries', process.execPath, [
      join(root, 'scripts', 'fetch-ffmpeg-win.mjs'),
    ])
  }
  const bundledFfmpeg = join(vendorDir, 'ffmpeg.exe')
  const bundledFfprobe = join(vendorDir, 'ffprobe.exe')
  for (const file of [bundledFfmpeg, bundledFfprobe]) {
    if (!existsSync(file)) {
      throw new Error(
        `Missing ${file}. Run "pnpm desktop:ffmpeg" or provide PINCER_FFMPEG_WIN_EXE/PINCER_FFPROBE_WIN_EXE.`,
      )
    }
  }

  rmSync(distDir, { recursive: true, force: true })
  mkdirSync(distDir, { recursive: true })
  const esbuild = desktopRequire('esbuild')
  const common = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    sourcemap: false,
    minify: false,
    logLevel: 'info',
    logOverride: { 'empty-import-meta': 'silent' },
  }
  await esbuild.build({
    ...common,
    entryPoints: [join(desktopDir, 'src', 'main.ts')],
    outfile: join(distDir, 'main.cjs'),
    external: ['electron'],
  })
  await esbuild.build({
    ...common,
    entryPoints: [join(desktopDir, 'src', 'server-entry.ts')],
    outfile: join(distDir, 'server.cjs'),
  })

  console.log('\n[desktop] staging resources')
  rmSync(stagingDir, { recursive: true, force: true })
  mkdirSync(join(stagingDir, 'bin'), { recursive: true })
  mkdirSync(join(stagingDir, 'assets', 'fonts'), { recursive: true })
  mkdirSync(join(stagingDir, 'licenses'), { recursive: true })
  cpSync(webDist, join(stagingDir, 'web'), { recursive: true })
  cpSync(bundledFfmpeg, join(stagingDir, 'bin', 'ffmpeg.exe'))
  cpSync(bundledFfprobe, join(stagingDir, 'bin', 'ffprobe.exe'))
  cpSync(
    join(root, 'server', 'assets', 'fonts', 'onest-semibold.ttf'),
    join(stagingDir, 'assets', 'fonts', 'onest-semibold.ttf'),
  )
  cpSync(
    join(root, 'server', 'assets', 'fonts', 'OFL.txt'),
    join(stagingDir, 'assets', 'fonts', 'OFL.txt'),
  )
  cpSync(
    join(root, 'server', 'assets', 'fonts', 'OFL.txt'),
    join(stagingDir, 'licenses', 'Onest-OFL.txt'),
  )
  if (existsSync(join(vendorDir, 'SOURCE.txt'))) {
    cpSync(join(vendorDir, 'SOURCE.txt'), join(stagingDir, 'licenses', 'FFMPEG-SOURCE.txt'))
  }

  const licenseRun = spawnSync(join(stagingDir, 'bin', 'ffmpeg.exe'), ['-L'], {
    cwd: stagingDir,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (licenseRun.status !== 0) {
    throw new Error('Bundled ffmpeg.exe failed to run; cannot verify the binary.')
  }
  writeFileSync(
    join(stagingDir, 'licenses', 'ffmpeg-LICENSE.txt'),
    `${licenseRun.stdout ?? ''}${licenseRun.stderr ?? ''}`,
    'utf8',
  )
  const versionRun = spawnSync(join(stagingDir, 'bin', 'ffprobe.exe'), ['-version'], {
    cwd: stagingDir,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (versionRun.status !== 0) {
    throw new Error('Bundled ffprobe.exe failed to run; cannot verify the binary.')
  }

  runPnpm('Packaging Windows app with electron-builder', [
    '--filter',
    '@pincer/desktop',
    'exec',
    'electron-builder',
    ...(wantsDirOnly ? ['--dir'] : ['--win', 'nsis', '--x64']),
    '--publish',
    'never',
  ])

  if (wantsDirOnly) {
    const exe = join(releaseDir, 'win-unpacked', 'Pincer.exe')
    if (!existsSync(exe)) throw new Error(`Expected unpacked app at ${exe}.`)
    console.log(`\n[desktop] unpacked app: ${exe} (${sizeMb(exe)} MB)`)
    return
  }

  const installer = join(releaseDir, `Pincer-Setup-${version}.exe`)
  if (!existsSync(installer)) throw new Error(`Expected installer at ${installer}.`)
  const digest = sha256(installer)
  writeFileSync(
    join(releaseDir, 'SHA256SUMS.txt'),
    `${digest}  Pincer-Setup-${version}.exe\n`,
    'utf8',
  )
  console.log(`\n[desktop] installer: ${installer}`)
  console.log(`[desktop] size: ${sizeMb(installer)} MB`)
  console.log(`[desktop] sha256: ${digest}`)
}

main().catch((error) => {
  console.error(`\n[desktop] build failed: ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
})
