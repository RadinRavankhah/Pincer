# Pincer desktop app (Electron)

Pincer ships as a normal Windows app: a native window that starts its own local Fastify server, serves the bundled React UI, and uses bundled ffmpeg/ffprobe binaries. No browser tab and no manually-run dev server are needed.

The source/CLI workflow stays untouched: `pnpm dev`, `pnpm start`, `pnpm test`, `pnpm e2e`, and `pnpm smoke:ffmpeg` still use system `ffmpeg`/`ffprobe` from PATH.

## Download / install

Installers are attached to [GitHub Releases](https://github.com/RadinRavankhah/Pincer/releases/latest):

- Asset: `Pincer-Setup-<version>.exe`
- Checksum: `SHA256SUMS.txt`
- Installer: NSIS **assisted** install — asks where to install (any writable folder; the default per-user folder needs no admin); Start Menu + Desktop shortcuts.
- Builds are currently **unsigned**, so SmartScreen may say “Unknown publisher” → **More info** → **Run anyway**.

**Current release: v0.3.1** — patch for Delete-key coverage (audio/text, linked-audio guard), unified video/audio timeline artwork scaling on zoom and cropping on trim, and isolated smoke profiles. Timeline v2 + Wave C remain from v0.3.0. See `docs/RELEASE_NOTES_v0.3.1.md` and the release asset checksum.

Uninstalling keeps projects and settings unless you remove them yourself.

**Upgrading from an older version:** you do **not** need to uninstall first. Keep the install directory at the existing/default location (the same app ID upgrades in place; your projects in `~/Pincer` and settings in `%APPDATA%/Pincer` are untouched). If you deliberately choose a **different** install folder, uninstall the old copy first so you don't end up with two copies/shortcuts.

**Local build first:** every release is also built on the development machine with `pnpm desktop:build` + verified with `pnpm desktop:smoke`, leaving `desktop/release/Pincer-Setup-<version>.exe` and `SHA256SUMS.txt` locally. GitHub Actions/tag releases remain the path for other users and CI verification.

## Build from source

Requirements: Windows 10/11 x64, Node ≥ 22, pnpm 12, and network access on the first build (Electron + FFmpeg download).

```bash
git pull
pnpm install
pnpm desktop:build
```

Output:

```text
desktop/release/Pincer-Setup-<version>.exe
desktop/release/SHA256SUMS.txt
```

The installer runs in assisted mode and shows a directory page so you can choose the install folder. Per-user installation is the default; choosing a protected folder (for example `Program Files`) triggers Windows elevation.

Useful variants:

```bash
pnpm desktop:ffmpeg       # pre-fetch/cache the pinned Windows FFmpeg build
pnpm desktop:build:dir    # unpacked app only (desktop/release/win-unpacked/Pincer.exe)
pnpm desktop:smoke        # Playwright-Electron smoke of the unpacked app with PATH stripped of system ffmpeg
```

To use existing local Windows binaries instead of downloading FFmpeg:

```bash
PINCER_FFMPEG_WIN_EXE=C:/path/to/ffmpeg.exe \
PINCER_FFPROBE_WIN_EXE=C:/path/to/ffprobe.exe \
pnpm desktop:build
```

The default download is pinned FFmpeg 9.1 essentials for win64 from gyan.dev, SHA-256 checked, and cached in `desktop/vendor/`.

## How it works

```text
Electron main process (desktop/src/main.ts → dist/main.cjs)
├─ single-instance lock (second launch focuses the existing window)
├─ finds a free 127.0.0.1 port and generates a random 32-byte token
├─ sets FFMPEG_PATH, FFPROBE_PATH, PINCER_FONT_FILE
├─ loads bundled server.cjs and starts Fastify in-process
│  ├─ serves web/ (built Vite app)
│  ├─ saves projects/folders under ~/Pincer (shared with source builds)
│  └─ settings in %APPDATA%/Pincer/config.json (shared with source builds)
├─ opens BrowserWindow at http://127.0.0.1:<port>/?token=<token>
└─ before-quit → Fastify close → cancels exports, drains media queue, exits
```

Installed resource layout (`resources/` next to the asar):

```text
app.asar             # dist/main.cjs + dist/server.cjs only
web/                 # Vite production build (HTML/JS/CSS/fonts/mark/favicon)
bin/ffmpeg.exe
bin/ffprobe.exe
assets/fonts/onest-semibold.ttf + OFL.txt
licenses/ffmpeg-LICENSE.txt, FFMPEG-SOURCE.txt, Onest-OFL.txt
```

Security/window defaults:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- loads only loopback HTTP; `window.open`/off-site navigation is denied and http(s) links open in the default browser
- 1440×900 window (min 960×640), warm-paper background, auto-hide menu bar, crab app icon
- packaged builds disable DevTools
- menus keep standard copy/paste/zoom accelerators; Help → About shows the version

Build tooling:

- `scripts/desktop-build.mjs` builds shared/server/web, bundles `desktop/src/main.ts` and `desktop/src/server-entry.ts` with esbuild (CJS), stages resources into `desktop/staging/`, and invokes electron-builder in `desktop/` (`desktop/electron-builder.yml`).
- `scripts/fetch-ffmpeg-win.mjs` downloads/extracts/caches the pinned FFmpeg archive (or copies local override binaries) and writes source info for license compliance.
- `@pincer/desktop` is a fifth pnpm workspace package with devDependencies Electron/electron-builder/esbuild only; nothing extra is needed at runtime because `server.cjs` is bundled.

## FFmpeg licensing

Exports use `libx264`, so the bundled ffmpeg build is GPL-licensed. The installer includes the license text (`ffmpeg -L` output), source/vendor info, and the FFmpeg build's source URL. Keep those files with any redistribution.

## CI / releases

`.github/workflows/desktop-release.yml` runs on `windows-latest`:

- Manual **workflow_dispatch**: builds and uploads a downloadable workflow artifact.
- **Tag push `v*`**: checks the tag matches `desktop/package.json` and root package version, builds, uploads the artifact, then attaches `Pincer-Setup-<version>.exe` and `SHA256SUMS.txt` to that GitHub Release.

Bump versions in `package.json`, `shared/package.json`, `server/package.json`, `web/package.json`, `desktop/package.json`, and `shared/src/version.ts`, then tag `vX.Y.Z`.

## Verification checklist

- `pnpm check`, `pnpm test`, `pnpm build`, `pnpm e2e`, `pnpm smoke:ffmpeg` still pass unchanged.
- `pnpm desktop:build` → installer exists, checksum file matches.
- `pnpm desktop:smoke` → Playwright-driven packaged-app smoke passes (isolated temp projects/APPDATA/userData via `PINCER_USER_DATA_DIR`, so it can run alongside an installed Pincer; PATH stripped of system ffmpeg, imports a generated clip, adds text, exports 1080p, verifies H.264 1920×1080 + AAC with bundled ffprobe, quits and confirms the port is closed). Its detail record is written to `desktop/release/desktop-smoke.json`.
- Install → launch from shortcut → window opens without a browser/server.
- Create/open a project; import, preview, edit, text/music, export; close app → no leftover Pincer process/port; reopen → project persisted.
- Prove bundled binaries: launch with system ffmpeg removed from `PATH`; exports still succeed.
- Re-run installer/upgrade (same directory → in-place upgrade without uninstall); projects and settings remain in `~/Pincer` and `%APPDATA%/Pincer`.
- Show in folder: project folder, inspector and Export Done all call the server-resolved `/api/projects/:id/reveal`; Electron uses `shell.showItemInFolder`/`shell.openPath`; CLI fallback unit tests cover the exact Windows `/select,"<path>"` argument and failure responses.

## Not in v0.3.x

- macOS/Linux desktop builds
- code signing certificate
- auto-update
- portable single-exe target (NSIS installer only)
