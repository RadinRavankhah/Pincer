# Pincer v0.4.0 — release notes

**Released:** 2026-12-25
**Tag:** `v0.4.0`

This release finishes the post-v0.3.1 editor polish and adds two desktop delivery formats: a **Windows portable exe** alongside the assisted installer, and **Linux x64 AppImage + deb** packages. Builds remain **unsigned**; code signing is intentionally dropped.

## Downloads

| Asset | Platform | Notes |
|---|---|---|
| `Pincer-Setup-0.4.0.exe` | Windows x64 | Assisted NSIS installer — asks where to install; Start Menu + Desktop shortcuts |
| `Pincer-Portable-0.4.0.exe` | Windows x64 | No-install standalone exe; keeps data in `PincerData` beside itself |
| `Pincer-0.4.0-linux-x64.AppImage` | Linux x64 | `chmod +x`, then run (use `--appimage-extract-and-run` if FUSE is unavailable) |
| `Pincer-0.4.0-linux-x64.deb` | Debian/Ubuntu x64 | `sudo apt install ./Pincer-0.4.0-linux-x64.deb` |
| `SHA256SUMS.txt` | Checksums | Windows Setup + Portable |
| `SHA256SUMS-linux.txt` | Checksums | Linux AppImage + deb |

All packages bundle FFmpeg/FFprobe, the Onest font and the web app, so they work without Node.js/pnpm or tools on `PATH`. The repo is private, so GitHub sign-in with access is required to download release assets.

## Editor changes since v0.3.1

- **Delete a caption cue from the keyboard:** captions now have cue-indexed selection. Clicking, focusing or trimming a cue highlights only that cue; pressing **Delete** removes the selected cue with one Undo entry. The shortcuts card says “Remove selected shot, audio, text or caption”.
- **Per-image Fill / Fit (letterbox):** Inspector → Trim gains a **Picture fit** toggle: **Fill · crop** (default, covers the frame and crops overflow) or **Fit · letterbox** (shows the whole image with black bars). Preview, timeline artwork and the ffmpeg export (scale + pad) all match. Only still images can use Fit; existing projects keep Fill.
- **Close gap:** leading and middle visual gaps show a small **Close gap** button. It pulls that shot and all later shots, linked audio and anchored text/captions left by the gap, leaving clips that sit inside or span the gap alone. Gaps still never close automatically. A caption crossing the gap blocks the command with a clear toast; one Undo restores everything.
- **Calibrated export estimates:** every successful export records its measured time and file size per preset in settings (normalized by duration and full-export effort, fast/full kept separate). The export sheet and top-bar cost chip use a matching measured sample on later exports and fall back to the benchmark-tuned estimates.

## Windows portable exe

- `Pincer-Portable-0.4.0.exe` runs from any writable folder or USB drive — no installer, no admin, no shortcuts.
- First launch creates **`PincerData/` beside the exe**:
  - `PincerData/AppData` — Electron profile/session and single-instance lock,
  - `PincerData/config.json` — app settings,
  - `PincerData/Projects` — default projects folder.
- Portable data is completely separate from the installed app, so both can run side by side without sharing locks or settings; installing/upgrading the Setup exe never touches portable data.
- If the folder beside the exe is not writable, the app falls back to normal user paths so it still starts. The Help → About dialog shows the portable data folder.
- The portable exe **cannot self-update**; download a newer portable exe from a later release.

The Windows installer is unchanged in behaviour: per-user assisted NSIS install, choose any writable folder, Start Menu + Desktop shortcuts, projects in `~/Pincer`, settings in `%APPDATA%\Pincer`, upgrade in place without uninstalling.

## Linux AppImage / deb

- Built on Ubuntu CI with bundled static FFmpeg 9.1 (GPL, FFmpeg-Builds) and the Onest font; x64 only.
- AppImage is portable: `chmod +x Pincer-0.4.0-linux-x64.AppImage && ./Pincer-0.4.0-linux-x64.AppImage`.
- Debian/Ubuntu: `sudo apt install ./Pincer-0.4.0-linux-x64.deb`; launch **Pincer** from the menu or run `pincer`.
- `desktopName: pincer.desktop` + `syncDesktopName` keep the `.desktop` entry, StartupWMClass and Electron app id aligned; 512 px Linux icon included.
- Linux builds are unsigned (no SmartScreen equivalent); no macOS build in this release (see `docs/plans/macos-build.md`).

## Plans / decisions recorded

- **Code signing is dropped** — not a prerequisite or future task.
- **Auto-update plan** (`docs/plans/auto-update.md`): future in-app “Update vX.Y.Z” button driven by GitHub Releases, no backend server. Because this repo is private, the recommended no-token-in-app route is a separate public releases-only repo + CI secret; portable exe cannot self-update. Not implemented yet.
- **macOS build plan** (`docs/plans/macos-build.md`): future CI runner + mac FFmpeg bundle + unsigned Gatekeeper guidance. Not implemented.
- **v1.1 product backlog plan** (`docs/plans/v1.1-product-backlog.md`): parked (Generate captions, hardware encoding, transition duration picker, audio fades, etc.). Not started.

## Verification

- `pnpm check` clean; **314 Vitest tests / 39 files**.
- `pnpm e2e`: **10/10 tests across 9 specs** (~1.6 min, installed Chrome/Edge).
- `pnpm smoke:ffmpeg`: **9/9** real-ffmpeg cases.
- Windows local build: `Pincer-Setup-0.4.0.exe` and `Pincer-Portable-0.4.0.exe` built, hashes in `SHA256SUMS.txt`; `pnpm desktop:smoke` passed (1920×1080 H.264 + AAC, 2.00 s, bundled binaries) and `pnpm desktop:smoke:portable` passed in a clean temp folder (export + `PincerData/{AppData, config.json, Projects}` + port closed).
- Linux CI (`linux-x64`, `ubuntu-latest`): AppImage + deb built; `dpkg-deb` verified metadata and bundled ffmpeg/ffprobe/font; packaged app smoke passed under `xvfb-run`; assets attached with `SHA256SUMS-linux.txt`.

## Known limits / not included

- Unsigned Windows/Linux builds; SmartScreen may warn on Windows. No macOS build; no auto-update; no ARM/Snap/Flatpak builds.
- Bundled Onest SemiBold covers a 223-glyph Latin subset; non-Latin scripts need a wider font (planned).
- Transition/ducking preview remains approximate; export is exact. Fast export (trim-only stream copy) snaps cuts to keyframes.
- v1.1 product features are parked and not part of this release.
