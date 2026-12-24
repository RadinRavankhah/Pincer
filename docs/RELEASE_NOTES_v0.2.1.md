# Pincer v0.2.1 — Wave A

## Highlights

- **Media library v2**
  - Compact single-column rows with uniform 64×40 thumbnails/waveforms and fixed row height.
  - Grouped **Video / Audio / Images** sections with counts.
  - Sticky header with **Search media**, type filter chips (**All / Video / Audio / Images**), and item count.
  - The media list scrolls independently; the **Text & captions** actions stay pinned at the bottom.
  - Long filenames truncate cleanly; preview in [the library screenshot](https://github.com/RadinRavankhah/Pincer/blob/v0.2.1/docs/mockups/library-v2.png).
- **Show in folder fixed everywhere**
  - New server-resolved project reveal route (`/api/projects/:id/reveal`) so the UI never sends display-formatted folder names.
  - Windows Explorer now receives `/select,"<path>"` as one argument and uses the explicit system `explorer.exe`.
  - Electron uses native `shell.showItemInFolder` (files) and `shell.openPath` (folders).
  - Reveal failures are awaited and returned as real errors → visible toast instead of silent success.
- **Installer asks where to install**
  - NSIS installer is now an assisted installer (`oneClick: false`, `allowToChangeInstallationDirectory: true`): it shows a directory page and accepts any writable folder. Per-user default; elevation is requested only if you choose a protected folder.
  - Upgrading: install over the old version in the same/default folder (no uninstall needed). If you choose a different install folder, uninstall the old copy first so two copies don't remain. Projects (`~/Pincer`) and settings (`%APPDATA%/Pincer`) are kept.
- **Local build first**
  - `pnpm desktop:build` builds `desktop/release/Pincer-Setup-0.2.1.exe` + `SHA256SUMS.txt` on the development machine; `pnpm desktop:smoke` verified it.
  - GitHub Actions (`desktop-release.yml`) remains in place for other users/future releases and publishes the same installer on `v*` tags.

## Verification

- `pnpm check` — typecheck + Biome.
- `pnpm test` — **293 tests / 38 files** green (includes new reveal invocation/route tests and library E2E assertions).
- `pnpm build` — production web build.
- `pnpm e2e` — **6/6 Playwright specs** green.
- Local `pnpm desktop:build` — installer **175.1 MB**; local checksum is in `desktop/release/SHA256SUMS.txt`. The GitHub Actions installer is built on CI and has its own attached `SHA256SUMS.txt` (use that for downloads).
- `pnpm desktop:smoke` — packaged app with PATH stripped of system ffmpeg exported **1920×1080 H.264 + AAC, 2.00 s** and quit cleanly (verified locally and in CI).
- GitHub Actions `desktop-release.yml` run for `v0.2.1` — **success** (build + smoke test + release asset upload).

## Install

1. Run `desktop\release\Pincer-Setup-0.2.1.exe`.
2. Pick the install folder (or keep the default).
3. Launch **Pincer** from the Start Menu/Desktop.

The build is unsigned; SmartScreen may show **Unknown publisher → More info → Run anyway**.

## Still planned (v0.3 — Timeline v2)

Still images as timeline clips, media → timeline drag/drop, unified timeline dragging (move-in-time, text/music/audio clips), separate linked source-audio elements, gaps/non-video timelines, and the remaining Wave B/C work in [docs/FEEDBACK.md](https://github.com/RadinRavankhah/Pincer/blob/v0.2.1/docs/FEEDBACK.md).
