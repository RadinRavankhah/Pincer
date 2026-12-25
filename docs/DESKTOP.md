# Pincer desktop app (Electron)

Pincer ships as a native desktop app on **Windows x64** (assisted installer + standalone portable exe) and **Linux x64** (AppImage + deb). It opens a native window that starts its own local Fastify server, serves the bundled React UI, and uses bundled FFmpeg/FFprobe binaries. No browser tab and no manually-run dev server are needed.

The source/CLI workflow stays untouched: `pnpm dev`, `pnpm start`, `pnpm test`, `pnpm e2e`, and `pnpm smoke:ffmpeg` still use system `ffmpeg`/`ffprobe` from PATH.

## Download / install

Artifacts are attached to [GitHub Releases](https://github.com/RadinRavankhah/Pincer/releases/latest). The repo is private, so GitHub sign-in with access is required for release assets.

| Asset | Platform | Notes |
|---|---|---|
| `Pincer-Setup-<version>.exe` | Windows x64 | Assisted NSIS installer — asks where to install; Start Menu + Desktop shortcuts |
| `Pincer-Portable-<version>.exe` | Windows x64 | No-install single exe; keeps its own data in `PincerData` beside it |
| `Pincer-<version>-linux-x64.AppImage` | Linux x64 | Portable app (`chmod +x`, then run) |
| `Pincer-<version>-linux-x64.deb` | Debian/Ubuntu x64 | `sudo apt install ./Pincer-<version>-linux-x64.deb` |
| `SHA256SUMS.txt` | Checksums | Windows Setup + Portable |
| `SHA256SUMS-linux.txt` | Checksums | Linux AppImage + deb |

**Current release: v0.4.0** — caption-cue Delete, per-image Fit/letterbox, Close gap, export-estimate calibration, Windows portable exe and Linux AppImage/deb. See `docs/RELEASE_NOTES_v0.4.0.md`.

- **Windows installer:** per-user assisted NSIS install; choose any writable folder (the default needs no admin); adds Start Menu + Desktop shortcuts. Uninstall via Windows Settings; projects and settings stay on disk.
- **Windows portable:** run from any writable folder or USB drive; creates `PincerData/{AppData, config.json, Projects}` beside the exe. It shares nothing with an installed copy (separate userData + single-instance lock), so both can run side by side. No shortcuts or uninstaller; portable cannot self-update — download a newer portable exe from a later release.
- **Linux AppImage:** `chmod +x Pincer-<version>-linux-x64.AppImage && ./Pincer-<version>-linux-x64.AppImage` (if FUSE is unavailable: `--appimage-extract-and-run`).
- **Linux deb:** `sudo apt install ./Pincer-<version>-linux-x64.deb` (or `sudo dpkg -i` then `sudo apt-get install -f`); launch **Pincer** from the app menu or `pincer`.
- **Unsigned builds (by owner decision):** code signing is dropped. SmartScreen may say “Unknown publisher” on Windows → **More info** → **Run anyway**. Linux has no such prompt; macOS is not built yet (see `docs/plans/macos-build.md`).

**Upgrading the Windows installer:** you do **not** need to uninstall first. Keep the install directory at the existing/default location (same app ID upgrades in place; `~/Pincer` projects and `%APPDATA%/Pincer` settings are untouched). If you deliberately choose a **different** install folder, uninstall the old copy first so you don't end up with two copies/shortcuts. Portable data is never touched by installer upgrades.

**Local build first:** Windows releases are also built on the development machine with `pnpm desktop:build` and verified with `pnpm desktop:smoke` + `pnpm desktop:smoke:portable`, leaving `desktop/release/Pincer-Setup-<version>.exe`, `Pincer-Portable-<version>.exe` and `SHA256SUMS.txt` locally. Linux packages are built by the `linux-x64` CI job on `ubuntu-latest` (electron-builder's AppImage tooling cannot be built from the Windows checkout), then attached to the same tag release.

## Build from source

### Windows (x64)

Requirements: Windows 10/11 x64, Node ≥ 22, pnpm 12, and network access on the first build (Electron + FFmpeg download).

```bash
git pull
pnpm install
pnpm desktop:build
```

Output:

```text
desktop/release/Pincer-Setup-<version>.exe
desktop/release/Pincer-Portable-<version>.exe
desktop/release/SHA256SUMS.txt
desktop/release/win-unpacked/Pincer.exe
```

The installer runs in assisted mode and shows a directory page so you can choose the install folder. Per-user installation is the default; choosing a protected folder (for example `Program Files`) triggers Windows elevation.

Useful variants:

```bash
pnpm desktop:ffmpeg            # pre-fetch/cache the pinned Windows FFmpeg build
pnpm desktop:build:dir         # unpacked app only (desktop/release/win-unpacked/Pincer.exe)
pnpm desktop:smoke             # Playwright-Electron smoke of the unpacked app, PATH stripped of system ffmpeg
pnpm desktop:smoke:portable    # standalone portable-exe smoke in a clean folder (checks PincerData + export)
```

To use existing local Windows binaries instead of downloading FFmpeg:

```bash
PINCER_FFMPEG_WIN_EXE=C:/path/to/ffmpeg.exe \
PINCER_FFPROBE_WIN_EXE=C:/path/to/ffprobe.exe \
pnpm desktop:build
```

The default Windows download is pinned FFmpeg 9.1 essentials for win64 from gyan.dev, SHA-256 checked, and cached in `desktop/vendor/`.

### Linux (x64)

Requirements: Linux x64 (Ubuntu runner in CI), Node ≥ 22, pnpm 12, network on the first build, and the usual electron-builder Linux tools (`libarchive-tools` on Ubuntu for AppImage packaging; `xvfb` for the smoke under CI).

```bash
pnpm install
pnpm desktop:build:linux       # or: pnpm desktop:build when running on Linux
```

Output:

```text
desktop/release/Pincer-<version>-linux-x64.AppImage
desktop/release/Pincer-<version>-linux-x64.deb
desktop/release/SHA256SUMS-linux.txt
desktop/release/linux-unpacked/pincer
```

- `pnpm desktop:ffmpeg:linux` pre-fetches the pinned Linux FFmpeg; override with `PINCER_FFMPEG_LINUX_EXE` + `PINCER_FFPROBE_LINUX_EXE`.
- The default Linux download is pinned FFmpeg 9.1 GPL static x64 from FFmpeg-Builds (BtbN), SHA-256 checked, cached in `desktop/vendor/`.
- `xvfb-run -a pnpm desktop:smoke` runs the packaged-app smoke on a headless Linux runner. It drives `linux-unpacked/pincer` with `--no-sandbox` in the test.
- Linux packages cannot be built from this Windows checkout (electron-builder looks for a Darwin `mksquashfs` when creating the AppImage); the CI Ubuntu job builds and verifies them.

## Windows portable mode

`electron-builder`'s `portable` target (`desktop/electron-builder.yml`) creates a standalone NSIS-wrapped exe and sets `PORTABLE_EXECUTABLE_DIR` at runtime. On startup, `desktop/src/main.ts` calls `resolvePortableLayout()` (`desktop/src/paths.ts`) when that variable is present and `PINCER_USER_DATA_DIR` is not set:

```text
<folder containing Pincer-Portable-<version>.exe>/
└─ PincerData/
   ├─ AppData/        # Electron userData + sessionData (single-instance lock, caches)
   ├─ config.json     # app settings (passed as settingsFile)
   └─ Projects/       # default projects folder (lowest-priority fallback)
```

- Paths are set before `app.requestSingleInstanceLock()`, so portable and installed copies have separate locks and data.
- `settingsFile` keeps portable settings out of `%APPDATA%\Pincer`; `defaultProjectsDir` is a new server fallback below env/settings, so change-project-folder still works normally.
- If the folder beside the exe is not writable (e.g. read-only USB), portable setup creation fails cleanly and the app falls back to the normal user paths so it still starts.
- `PINCER_USER_DATA_DIR` (test isolation) disables portable mode and overrides Electron userData.
- **No self-update:** the portable exe cannot use the planned installer auto-update (`docs/plans/auto-update.md`); download a newer portable exe from the release page.
- The installed NSIS build is unchanged: same `Pincer-Setup-*.exe` name, assisted directory page, `~/Pincer` projects and `%APPDATA%\Pincer` settings.

## How it works

```text
Electron main process (desktop/src/main.ts → dist/main.cjs)
├─ single-instance lock (second launch focuses the existing window)
├─ finds a free 127.0.0.1 port and generates a random 32-byte token
├─ sets FFMPEG_PATH, FFPROBE_PATH, PINCER_FONT_FILE
├─ loads bundled server.cjs and starts Fastify in-process
│  ├─ serves web/ (built Vite app)
│  ├─ installed/default: projects under ~/Pincer; settings in %APPDATA%/Pincer/config.json (Windows) or ~/.config/pincer/config.json (Linux)
│  ├─ portable Windows: projects/settings/userData under PincerData beside the exe
│  └─ /api/projects/:id/reveal and /api/system/reveal use native shell reveal
├─ opens BrowserWindow at http://127.0.0.1:<port>/?token=<token>
└─ before-quit → Fastify close → cancels exports, drains media queue, exits
```

Installed resource layout (`resources/` next to the asar):

```text
app.asar             # dist/main.cjs + dist/server.cjs only
web/                 # Vite production build (HTML/JS/CSS/fonts/mark/favicon)
bin/ffmpeg.exe       # or bin/ffmpeg + bin/ffprobe on Linux (executable)
bin/ffprobe.exe
assets/fonts/onest-semibold.ttf + OFL.txt
licenses/ffmpeg-LICENSE.txt, FFMPEG-SOURCE.txt, Onest-OFL.txt
```

Security/window defaults:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- loads only loopback HTTP; `window.open`/off-site navigation is denied and http(s) links open in the default browser
- 1440×900 window (min 960×640), warm-paper background, auto-hide menu bar, crab app icon
- packaged builds disable DevTools
- menus keep standard copy/paste/zoom accelerators; Help → About shows the version (and the portable data folder in portable mode)
- `desktopName: pincer.desktop` + `linux.syncDesktopName: true` keep the Linux `.desktop` file, StartupWMClass and Electron app id aligned.

Build tooling:

- `scripts/desktop-build.mjs` builds shared/server/web, bundles `desktop/src/main.ts` and `desktop/src/server-entry.ts` with esbuild (CJS), stages the platform's resources into `desktop/staging/`, runs esbuild, and invokes electron-builder in `desktop/` (`desktop/electron-builder.yml`). It targets Windows by default on Windows and Linux when passed `--linux` / run on Linux, stages `ffmpeg[.exe]` + `ffprobe[.exe]`, checks binary magic, and emits `SHA256SUMS.txt` (Windows) or `SHA256SUMS-linux.txt` (Linux).
- `desktop/electron-builder.yml`: Windows targets `nsis` (assisted installer) + `portable`; Linux targets `AppImage` + `deb`, icon `desktop/build/icon-512x512.png`, category `AudioVideo`, executable `pincer`, artifactName `Pincer-${version}-linux-x64.${ext}`. `linux.executableName` + `desktopName` avoid the window-association warning.
- `scripts/fetch-ffmpeg-win.mjs` downloads/extracts/caches FFmpeg 9.1 essentials (gyan.dev), writes source/license info. `scripts/fetch-ffmpeg-linux.mjs` does the same for the pinned FFmpeg-Builds autobuild asset (`ffmpeg-n9.1-58-gdc3fa0e87b-linux64-gpl-9.1.tar.xz`, autobuild-2026-12-24-14-01), copies the archive `LICENSE.txt`, and marks binaries executable.
- `desktop/src/paths.ts` resolves packaged resources (`process.resourcesPath`), staging paths, and the portable layout.
- `scripts/desktop-smoke.mjs` runs packaged smoke on Windows/Linux. For portable mode it copies the exe to a clean temp folder, launches it with its real NSIS launcher + `--remote-debugging-port`, and attaches through Playwright's `chromium.connectOverCDP` (Playwright's `_electron.launch` cannot attach through the NSIS stub). It writes `desktop/release/desktop-smoke.json` or `desktop-smoke-portable.json`.
- `@pincer/desktop` is a fifth pnpm workspace package with devDependencies Electron/electron-builder/esbuild only; nothing extra is needed at runtime because `server.cjs` is bundled.

## FFmpeg licensing

Exports use `libx264`, so both bundled FFmpeg builds are GPL-licensed. Packaged apps include the license text (`ffmpeg -L` output on Windows; archive `LICENSE.txt` on Linux), source/vendor info, and the FFmpeg source URL. Keep those files with any redistribution.

- Windows: FFmpeg 9.1 essentials, gyan.dev — SHA-256 `b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd`.
- Linux: FFmpeg n9.1-58-gdc3fa0e87b linux64-gpl-9.1, FFmpeg-Builds autobuild 2026-12-24-14-01 — SHA-256 `7c59de2095ab24bf6fd90eff355dc238874a50b12b899e103cf43af90472df35`.

## CI / releases

`.github/workflows/desktop-release.yml` has two jobs:

- **`windows-x64`** (`windows-latest`): cache Windows FFmpeg; build Setup + Portable; run `pnpm desktop:smoke` and `pnpm desktop:smoke:portable`; upload workflow artifact `Pincer-Windows-<ref>`; on tag, upload `Pincer-Setup-*.exe`, `Pincer-Portable-*.exe` and `SHA256SUMS.txt` to the GitHub Release.
- **`linux-x64`** (`ubuntu-latest`): cache Linux FFmpeg; install `xvfb` + `libarchive-tools`; build AppImage + deb; verify the AppImage is executable and `dpkg-deb` lists the bundled ffmpeg/ffprobe + Onest font; run `xvfb-run -a pnpm desktop:smoke`; upload `Pincer-Linux-<ref>`; on tag, attach `Pincer-*-linux-x64.AppImage`, `Pincer-*-linux-x64.deb` and `SHA256SUMS-linux.txt`.

Both jobs verify the tag matches `desktop/package.json` before building. A manual `workflow_dispatch` builds artifacts without attaching a release.

Bump versions in `package.json`, `shared/package.json`, `server/package.json`, `web/package.json`, `desktop/package.json`, and `shared/src/version.ts`, then tag `vX.Y.Z` (tag must match `desktop/package.json`).

## Verification checklist

- `pnpm check`, `pnpm test`, `pnpm build`, `pnpm e2e`, `pnpm smoke:ffmpeg` still pass unchanged.
- Windows: `pnpm desktop:build` produces the Setup exe, Portable exe and `SHA256SUMS.txt` whose hashes match both files; `Pincer-Setup-<version>.exe` and `Pincer-Portable-<version>.exe` both exist alongside the untouched installer flow.
- `pnpm desktop:smoke` (packaged unpacked app) passes: isolated temp projects/APPDATA/userData via `PINCER_USER_DATA_DIR`, PATH stripped of system ffmpeg, imports a generated clip, adds text, exports 1080p, verifies H.264 1920×1080 + AAC with bundled ffprobe, quits and confirms the port is closed. Record: `desktop/release/desktop-smoke.json`.
- `pnpm desktop:smoke:portable` copies the portable exe into a clean folder, launches it normally, exports a 1080p MP4, and asserts everything lives under `PincerData/` (`AppData`, `config.json`, `Projects`) with no installer data used. Record: `desktop/release/desktop-smoke-portable.json`.
- Linux: `pnpm desktop:build:linux` produces AppImage + deb + checksums; `dpkg-deb --info/--contents` shows metadata and bundled `resources/bin/ffmpeg`/`ffprobe`; `xvfb-run -a pnpm desktop:smoke` passes.
- Install → launch from shortcut/menu → window opens without a browser/server. Create/open a project; import, preview, edit, text/music, export; close app → no leftover Pincer process/port; reopen → project persisted.
- Portable: run from a fresh folder; verify `PincerData/Projects` + config; confirm it can run at the same time as the installed app (separate in-app data/lock); install a newer Setup over the installed app and verify portable data is untouched.
- Prove bundled binaries: launch with system ffmpeg removed from `PATH`; exports still succeed.
- Re-run installer/upgrade (same directory → in-place upgrade without uninstall); projects and settings remain in `~/Pincer` and `%APPDATA%/Pincer` (or `~/.config/pincer` on Linux).
- Show in folder: project folder, inspector and Export Done call the server-resolved `/api/projects/:id/reveal`; Electron uses `shell.showItemInFolder`/`shell.openPath`; CLI fallback unit tests cover the exact Windows `/select,"<path>"` argument and failure responses.

## Not in v0.4.0 / parked plans

- **macOS build** — planned in [`docs/plans/macos-build.md`](plans/macos-build.md). No DMG/ZIP yet; unsigned Gatekeeper friction to document with that plan.
- **Auto-update** — planned in [`docs/plans/auto-update.md`](plans/auto-update.md). In-app update button from GitHub Releases, no backend server; the portable exe cannot self-update. Needs a public releases-only repo decision and `PINCER_RELEASES_TOKEN`.
- **v1.1 product backlog** — parked in [`docs/plans/v1.1-product-backlog.md`](plans/v1.1-product-backlog.md) (Generate captions, hardware encoding, transition duration picker, audio fades, etc.).
- **Code signing** — dropped by owner decision; not a planned prerequisite.
- **macOS/Linux auto-update, ARM builds, Snap/Flatpak** — not planned yet.
