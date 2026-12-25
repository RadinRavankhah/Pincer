# Pincer v0.3.1 — Delete coverage + timeline media scaling patch

This patch fixes three timeline interaction bugs found after v0.3.0:

## What changed

### Delete key now covers audio and text
- **Unlinked source audio / music clip selected → `Delete`** removes that clip (with Undo toast), leaving the rest of the timeline alone.
- **Text overlay selected → `Delete`** removes the overlay (with Undo toast).
- **Linked source audio selected → blocked.** A toast says “Unlink this audio first to remove it without deleting the video,” nothing changes, and selection stays so you can click **Unlink audio**. The Inspector hides **Remove audio clip** for linked clips and offers only **Unlink audio**.
- **Deleting a video shot** still removes its linked audio along with it; one `Ctrl/⌘Z` restores both. The same group-delete rule applies when the video has no audio.
- **Captions remain unchanged for now** — deleting individual caption cues by keyboard is deferred because selection does not carry a cue index yet.
- The shortcuts card now reads “Remove selected shot, audio clip or text.”

### Video filmstrips and audio waveforms now share one timeline scale
- Both now use the same source-to-timeline mapping:
  - source pixels per second = `pxPerSec / clip speed`
  - full-source track width = `asset duration × source pixels per second`
  - source offset = `srcIn × source pixels per second`
  - visible clip width = `(srcOut − srcIn)` at that scale
- **Zooming** changes `pxPerSec`, so video filmstrips and audio waveforms stretch/squish together with the timeline. Video filmstrips previously stayed at a fixed pixel size and only tiled/cropped.
- **Trimming the right edge** narrows the clip while the full-source track stays fixed — the end is cropped away (no squishing). **Trimming the left edge** shifts the track offset so the start is cropped.
- Audio labels/badges now use the same compact rule as video clips (`< 92 px` hides metadata), so they no longer compress inside narrow clips.
- Trim math, playback, preview, and exports are unchanged; this is timeline artwork geometry only.

### Desktop smoke test isolation
- `desktop/src/main.ts` honours `PINCER_USER_DATA_DIR` (sets Electron `userData` and `sessionData` before the single-instance lock).
- `pnpm desktop:smoke` now points that at its temp profile, so it can run while your installed Pincer is already open instead of exiting on the single-instance lock.

## Verification

- `pnpm check` — Biome + TypeScript clean.
- `pnpm test` — **301 Vitest tests / 38 files** pass (adds linked-audio guard tests, store cascade test, and `mediaTrackGeometry` zoom/trim math tests).
- `pnpm e2e` — **9/9 Playwright tests across 8 specs** pass in ~1.5 min. The new follow-up test covers linked-audio Delete blocking, shot cascade + single Undo, unlinked audio/music/text Delete, zoom scaling for video and audio, and trim cropping for both. Perf on this run: editor ready 62 ms, project GET median 11.2 ms, 100-clip drag 143.0 fps, 1 autosave PUT.
- `pnpm smoke:ffmpeg` — **8/8** real-ffmpeg cases pass.
- `pnpm desktop:build` — local **`desktop/release/Pincer-Setup-0.3.1.exe`** (175.1 MB) + `SHA256SUMS.txt`.
- `pnpm desktop:smoke` — packaged app with bundled ffmpeg/ffprobe exported **1920×1080 H.264 + AAC, 2.00 s**, record in `desktop/release/desktop-smoke.json`.

## Install / upgrade

1. Download **`Pincer-Setup-0.3.1.exe`** from this release's assets, alongside its `SHA256SUMS.txt`.
2. Optional PowerShell check:
   ```powershell
   Get-FileHash .\Pincer-Setup-0.3.1.exe -Algorithm SHA256
   ```
   Compare with the value in the **attached release** `SHA256SUMS.txt`. Local and CI builds differ byte-for-byte; the locally built installer's checksum is in `desktop/release/SHA256SUMS.txt`.
3. Run the installer and keep the same/default install folder to upgrade in place — no uninstall needed. Projects in `~/Pincer` and settings in `%APPDATA%\Pincer` are preserved. If you choose a different folder, uninstall the old copy first.
4. The build is unsigned, so SmartScreen may show **Unknown publisher → More info → Run anyway**.

## Still deferred

- Keyboard deletion of individual caption cues (needs cue-indexed selection).
- Per-image Fit/letterbox toggle and an optional “Close gap” command.
- Export estimate calibration, wider non-Latin font, code signing, auto-update, macOS/Linux desktop builds, portable single-exe.
