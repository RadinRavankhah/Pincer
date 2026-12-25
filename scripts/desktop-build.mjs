import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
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
const webDist = join(root, 'web', 'dist')
const isWindowsHost = process.platform === 'win32'
const wantsLinux = process.argv.includes('--linux')
const targetPlatform = wantsLinux ? 'linux' : isWindowsHost ? 'win32' : process.platform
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
  run(label, 'pnpm', args, isWindowsHost)
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function sizeMb(file) {
  return (statSync(file).size / 1024 / 1024).toFixed(1)
}

function checkBinaryMagic(file, platform) {
  const magic = readFileSync(file).subarray(0, 4)
  if (platform === 'win32') {
    if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
      throw new Error(`Bundled Windows binary does not have an MZ header: ${file}`)
    }
    return
  }
  if (magic[0] !== 0x7f || magic[1] !== 0x45 || magic[2] !== 0x4c || magic[3] !== 0x46) {
    throw new Error(`Bundled Linux binary does not have an ELF header: ${file}`)
  }
}

async function main() {
  if (targetPlatform !== 'win32' && targetPlatform !== 'linux') {
    throw new Error(
      `desktop:build targets Windows x64 and Linux x64; ${targetPlatform} is not supported. See docs/plans/macos-build.md.`,
    )
  }
  if (targetPlatform === 'linux' && !(process.platform === 'linux' || isWindowsHost)) {
    throw new Error('Linux packages must be built on Linux or via the Ubuntu CI job.')
  }

  const isLinuxTarget = targetPlatform === 'linux'
  const vendorDir = join(desktopDir, 'vendor', isLinuxTarget ? 'ffmpeg-linux' : 'ffmpeg')
  const binaryExt = isLinuxTarget ? '' : '.exe'
  const fetchScript = join(
    root,
    'scripts',
    isLinuxTarget ? 'fetch-ffmpeg-linux.mjs' : 'fetch-ffmpeg-win.mjs',
  )
  const overrideHint = isLinuxTarget
    ? 'PINCER_FFMPEG_LINUX_EXE/PINCER_FFPROBE_LINUX_EXE'
    : 'PINCER_FFMPEG_WIN_EXE/PINCER_FFPROBE_WIN_EXE'

  const desktopPkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
  const version = String(desktopPkg.version ?? '0.0.0')
  const desktopRequire = createRequire(join(desktopDir, 'package.json'))

  runPnpm('Building shared/server/web', ['build'])
  if (!existsSync(join(webDist, 'index.html'))) {
    throw new Error('web/dist/index.html is missing after the web build.')
  }

  if (!skipFetch) {
    run(
      `Preparing bundled ${isLinuxTarget ? 'Linux' : 'Windows'} FFmpeg binaries`,
      process.execPath,
      [fetchScript],
    )
  }
  const bundledFfmpeg = join(vendorDir, `ffmpeg${binaryExt}`)
  const bundledFfprobe = join(vendorDir, `ffprobe${binaryExt}`)
  for (const file of [bundledFfmpeg, bundledFfprobe]) {
    if (!existsSync(file)) {
      throw new Error(
        `Missing ${file}. Run "pnpm desktop:build" with network access or provide ${overrideHint}.`,
      )
    }
    checkBinaryMagic(file, targetPlatform)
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
  cpSync(bundledFfmpeg, join(stagingDir, 'bin', `ffmpeg${binaryExt}`))
  cpSync(bundledFfprobe, join(stagingDir, 'bin', `ffprobe${binaryExt}`))
  if (isLinuxTarget) {
    chmodSync(join(stagingDir, 'bin', 'ffmpeg'), 0o755)
    chmodSync(join(stagingDir, 'bin', 'ffprobe'), 0o755)
  }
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

  if (isLinuxTarget) {
    const vendorLicense = join(vendorDir, 'LICENSE.txt')
    if (existsSync(vendorLicense)) {
      cpSync(vendorLicense, join(stagingDir, 'licenses', 'ffmpeg-LICENSE.txt'))
    }
    // Only execute the binary when host and target match; cross-builds verify ELF/magic above.
    if (process.platform === 'linux') {
      const versionRun = spawnSync(join(stagingDir, 'bin', 'ffmpeg'), ['-version'], {
        cwd: stagingDir,
        encoding: 'utf8',
      })
      if (versionRun.status !== 0) {
        throw new Error('Bundled Linux ffmpeg failed to run; cannot verify the binary.')
      }
      const probeRun = spawnSync(join(stagingDir, 'bin', 'ffprobe'), ['-version'], {
        cwd: stagingDir,
        encoding: 'utf8',
      })
      if (probeRun.status !== 0) {
        throw new Error('Bundled Linux ffprobe failed to run; cannot verify the binary.')
      }
    }
  } else {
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
  }

  const packagingArgs = wantsDirOnly
    ? isLinuxTarget
      ? ['--linux', '--dir', '--x64']
      : ['--dir']
    : isLinuxTarget
      ? ['--linux', '--x64']
      : ['--win', '--x64']

  runPnpm(`Packaging ${isLinuxTarget ? 'Linux' : 'Windows'} app with electron-builder`, [
    '--filter',
    '@pincer/desktop',
    'exec',
    'electron-builder',
    ...packagingArgs,
    '--publish',
    'never',
  ])

  if (wantsDirOnly) {
    const unpacked = isLinuxTarget
      ? join(releaseDir, 'linux-unpacked', 'pincer')
      : join(releaseDir, 'win-unpacked', 'Pincer.exe')
    if (!existsSync(unpacked)) throw new Error(`Expected unpacked app at ${unpacked}.`)
    console.log(`\n[desktop] unpacked app: ${unpacked} (${sizeMb(unpacked)} MB)`)
    return
  }

  if (isLinuxTarget) {
    const artifacts = readdirSync(releaseDir)
      .filter(
        (name) =>
          name.startsWith(`Pincer-${version}-linux-`) &&
          (name.endsWith('.AppImage') || name.endsWith('.deb')),
      )
      .sort()
    const appImage = artifacts.find((name) => name.endsWith('.AppImage'))
    const deb = artifacts.find((name) => name.endsWith('.deb'))
    if (!appImage || !deb) {
      throw new Error(
        `Expected Linux AppImage and deb for ${version} in ${releaseDir}; found: ${artifacts.join(', ') || 'none'}.`,
      )
    }
    const lines = []
    for (const name of artifacts) {
      const file = join(releaseDir, name)
      const digest = sha256(file)
      lines.push(`${digest}  ${name}`)
      console.log(`\n[desktop] package: ${file}`)
      console.log(`[desktop] size: ${sizeMb(file)} MB`)
      console.log(`[desktop] sha256: ${digest}`)
    }
    writeFileSync(join(releaseDir, 'SHA256SUMS-linux.txt'), `${lines.join('\n')}\n`, 'utf8')
    return
  }

  const artifacts = [`Pincer-Setup-${version}.exe`, `Pincer-Portable-${version}.exe`]
  const lines = []
  for (const name of artifacts) {
    const file = join(releaseDir, name)
    if (!existsSync(file)) throw new Error(`Expected Windows artifact at ${file}.`)
    const digest = sha256(file)
    lines.push(`${digest}  ${name}`)
    console.log(`\n[desktop] package: ${file}`)
    console.log(`[desktop] size: ${sizeMb(file)} MB`)
    console.log(`[desktop] sha256: ${digest}`)
  }
  writeFileSync(join(releaseDir, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, 'utf8')
  console.log(`\n[desktop] installer: ${join(releaseDir, artifacts[0])}`)
  console.log(`[desktop] portable: ${join(releaseDir, artifacts[1])}`)
}

main().catch((error) => {
  console.error(`\n[desktop] build failed: ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
})
