# Pincer v0.3.0 — Timeline v2 + Wave C interactions

This release makes the timeline absolute and hands-on: blank space stays blank, images and separate source audio are first-class elements, and you can drag media onto the timeline and drag/trim every kind of clip directly.

## Highlights

### Timeline v2 foundation (Wave B)

- **Absolute positions and real gaps.** Every shot now holds an absolute start time; moving, trimming or deleting one element never repacks or ripple-closes the others. Empty space between clips previews as a black frame and exports as **black video + silence**. Total duration is the end of the furthest element, so audio, text or captions can extend past the last video.
- **Image stills.** PNG/JPEG/WebP imports become timeline clips: **4.0 s** by default, cover-cropped (fill the canvas, centered), trimmable from **either edge**, extendable up to 300 s, no speed/pitch. Looks, transitions and text/captions work on stills like video.
- **Separate source audio + positioned music.** Video audio is a linked source clip on the audio lane that moves, trims and splits with its shot; **Unlink audio** frees it. Music is a normal positioned audio clip that can start or move anywhere. Audio clips may overlap; ducking/normalize stay project-level settings.
- **Non-visual and audio-only timelines are valid.** A project can be just music/audio, just text, or just captions: MP4/GIF render a black canvas with overlays, and MP3 exports when there is unmuted audio. Preview shows a black frame with silence in gaps.
- **Migration.** Existing v1 projects are migrated on read to schema v2 (absolute starts, linked source clips, old music bed → positioned music clip) without touching your files.
- **Fast export narrowed honestly.** Stream copy is only offered for contiguous, touching 16:9 mp4-1080 video shots from 0 s with no stills, gaps, looks, speed changes, text/captions, music or unlinked/muted/edited audio. Everything else re-encodes with plain-language reasons such as `Still image(s)`, `Timeline gap`, `Separate audio`, `Music track` and `Muted audio`.

### Wave C interactions

- **Media library → timeline drag/drop.** Grab a library row (the **+** button still works as before) and drop it straight onto a lane:
  - Video lane: videos and images (stills get the 4 s default).
  - Audio lane: audio files, and videos as their extracted source audio only.
  - A floating chip shows the thumbnail/kind, name and planned duration; a ghost preview snaps to edges, the playhead and a 0.1 s grid. Collisions with existing video clips show a red invalid ghost and change nothing. Blank space beyond the end becomes a gap.
  - Esc cancels any library drag without changing the project; the timeline auto-scrolls near its edges while dragging.
- **One drag system for every timeline element.** Drag shots, linked or unlinked audio clips, the text overlay, and individual caption cues horizontally to any time:
  - Ghost outline + live `mm:ss.hh` time tooltip; grab/grabbing cursors; `touch-action: none`.
  - Snap to neighbouring clip edges, the playhead, 0 and the 0.1 s grid (7 px magnet, otherwise grid).
  - **Esc** or pointer cancel aborts cleanly; each drop is **one undo step**.
  - Linked source audio follows its video; after **Unlink audio** it moves independently. Moving an unlinked source clip moves only its audio.
- **Trim every edge.** Drag handles now exist for video clips, stills (both edges), unlinked audio clips, the text overlay and each caption cue. Trims run as a single labelled gesture (one undo) and respect source bounds, the 0.3 s audio/shot minimum, caption neighbour order and the 0.1 s text minimum. Linked source audio intentionally has no separate trim handles until unlinked.
- **Snapping and keyboard nudges.** Selected shots/audio/text nudge by **0.1 s** with `Shift + ←/→` and **1 s** with `Alt + Shift + ←/→` (documented in the shortcuts card).
- **Stable zoom + horizontal scroll.** Default zoom is a readable **24 px/s** and edits never rescale the timeline under your pointer. Use the zoom slider (4–240 px/s), the **−** / **+** buttons (×1/1.3), or **Fit** to frame the whole cut. Long projects scroll horizontally with a wheel/trackpad; switching projects returns to the default.
- **Preview overlay fix.** Adding text right after clicking the ruler no longer hides the overlay due to a sub-millisecond rounding gap between the playhead and the rounded text start.
- **Still clips keep their look indicator** even when they are too narrow for the full clip label.
- **Windows save hardening.** Atomic project/settings JSON replaces now retry transient Windows file-lock errors during concurrent reads, and failed background media-job updates are reported instead of silently dropped. This prevents rare stuck asset jobs or lost autosaves under disk contention.

## Verification (this release)

- `pnpm check` — Biome + TypeScript across `shared`, `server`, `web`, `desktop` clean.
- `pnpm test` — **298 Vitest tests / 38 files** pass (adds shared freeform-edit rules, web store actions, snap math and timeline v2 coverage).
- `pnpm e2e` — **8/8 Playwright specs** pass against an isolated production server in installed Chrome/Edge, including the new `08-wave-c` spec (media drag/drop valid/invalid/Esc, unified drag + trim for every element, snapping, linked/unlink behavior, Esc cancel, single-step undo, zoom/Fit/wheel scroll) and `07-timeline-v2` (stills, gaps, linked audio, muted/audio-only/text-only exports). Perf on this machine: editor ready **52 ms**, project GET median **6.2 ms**, 100-clip drag **144.3 fps (206 frames)**, 1 autosave PUT; full suite exit 0 in 2.4 min.
- `pnpm smoke:ffmpeg` — **8/8** real-ffmpeg builder cases (stills + gap, audio-only black canvas, text-only, muted silence, fast copy, mixed exports).
- `pnpm desktop:build` — local Windows installer **`desktop/release/Pincer-Setup-0.3.0.exe`** (175.1 MB) + `SHA256SUMS.txt` built on this machine.
- `pnpm desktop:smoke` — packaged app with system ffmpeg stripped from PATH exported **1920×1080 H.264 + AAC, 2.00 s** and quit cleanly; record in `desktop/release/desktop-smoke.json`.

## Install / upgrade

1. Download **`Pincer-Setup-0.3.0.exe`** from the GitHub Release assets, alongside the release's `SHA256SUMS.txt`.
2. Optional PowerShell checksum check:
   ```powershell
   Get-FileHash .\Pincer-Setup-0.3.0.exe -Algorithm SHA256
   ```
   Compare with the value in the **attached release** `SHA256SUMS.txt` (use the release asset's checksum for downloads; the locally built installer has its own `desktop/release/SHA256SUMS.txt` because local and CI builds differ byte-for-byte).
3. Run the installer and choose any writable install folder. The default is per-user and needs no admin; choosing a protected folder triggers elevation.
4. **Upgrading from v0.2.x:** you do not need to uninstall first if you keep the same/default install folder — it upgrades in place. If you choose a different folder, uninstall the old copy first. Projects in `~/Pincer` and settings in `%APPDATA%\Pincer` are preserved; existing v1 projects migrate to schema v2 automatically on first open.
5. The build is unsigned, so SmartScreen may show **Unknown publisher → More info → Run anyway**.

Source checkouts keep using system `ffmpeg`/`ffprobe` on PATH; `pnpm desktop:build` / `desktop:smoke` and the installed app use the bundled binaries.

## Still planned / known limits

- Export size/time estimates still use static prototype factors, not calibrated from real exports.
- Bundled Onest font covers Latin; wider scripts need a bigger font.
- Code signing, auto-update, macOS/Linux desktop builds and a portable single-exe target remain future work.
- Still images are cover-cropped only in v0.3.0 (no per-image Fit/letterbox toggle yet).
- The optional "Close gap" command is not included; delete/trim never closes gaps automatically.
