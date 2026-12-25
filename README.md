<p align="center">
  <img src="assets/brand/pincer-lockup-readme.png" alt="Pincer" width="420" />
</p>

A local, beginner-friendly video cutter built on ffmpeg — no accounts, no cloud, no timeline anxiety.
**Design locked: Paper Studio** — warm paper chrome, ink type, one cobalt accent, and the footage sitting in a dark neutral monitor.

## Download & run (Windows & Linux)

[**Get the latest Pincer release**](https://github.com/RadinRavankhah/Pincer/releases/latest) — open the release and download the asset for your system. The repo is private, so GitHub sign-in with access is required to download release assets. **Current release: v0.4.0.**

| Asset | Platform | Notes |
|---|---|---|
| `Pincer-Setup-0.4.0.exe` | Windows x64 | Assisted NSIS installer (asks where to install) |
| `Pincer-Portable-0.4.0.exe` | Windows x64 | No-install single exe; keeps its data in `PincerData` beside itself |
| `Pincer-0.4.0-linux-x64.AppImage` | Linux x64 | Portable app; `chmod +x` and run |
| `Pincer-0.4.0-linux-x64.deb` | Debian/Ubuntu x64 | `sudo apt install ./Pincer-0.4.0-linux-x64.deb` (or `sudo dpkg -i` + fix deps) |
| `SHA256SUMS.txt` / `SHA256SUMS-linux.txt` | Checksums | Windows artifacts / Linux artifacts |

Builds are **unsigned** (code signing is intentionally dropped), so Windows SmartScreen may say “Unknown publisher” → **More info → Run anyway**. Linux builds have no SmartScreen prompt.

### Windows installer

1. Download `Pincer-Setup-0.4.0.exe` (or the newest version) from the release page.
2. Double-click the `.exe`. It is a **per-user assisted NSIS install** — it asks where to install the app (any writable folder; the default needs no admin). It adds **Pincer** to the Start Menu and Desktop.
3. If SmartScreen appears, choose **More info → Run anyway**.
4. Launch **Pincer** from the Start Menu/Desktop. A native window opens by itself — no browser tab, no terminal, no manually started server.
5. Click **New project**, name it, then import video, audio, images, text and captions, edit on the timeline, and use **Export**. Installed-app projects live in `~/Pincer`; settings in `%APPDATA%\Pincer` (Windows) or `~/.config/pincer` (Linux).
6. Optional checksum check in PowerShell: `(Get-FileHash .\Pincer-Setup-0.4.0.exe -Algorithm SHA256).Hash` and compare with `SHA256SUMS.txt`.
7. Uninstall via **Settings → Apps → Installed apps → Pincer**; your projects and settings stay on disk.

### Windows portable exe

Download `Pincer-Portable-0.4.0.exe`, put it in any writable folder (or USB drive), and double-click it — no installer, no admin, no shortcuts. On first run it creates **`PincerData/` beside the exe** and keeps its Electron profile (`PincerData/AppData`), settings (`PincerData/config.json`) and projects (`PincerData/Projects`) there. That keeps it isolated from the installed Pincer, so both can even run side by side without sharing data or the single-instance lock. The portable exe cannot self-update; download the newer portable exe from a later release when you want it.

### Linux AppImage / deb (x64)

- **AppImage:** `chmod +x Pincer-0.4.0-linux-x64.AppImage && ./Pincer-0.4.0-linux-x64.AppImage`. If your system lacks FUSE, run it with `--appimage-extract-and-run`.
- **deb (Debian/Ubuntu):** `sudo apt install ./Pincer-0.4.0-linux-x64.deb` (or `sudo dpkg -i` then `sudo apt-get install -f`). Launch **Pincer** from the app menu or run `pincer`.
- Linux packages bundle a static FFmpeg 9.1 (GPL, BtbN build) and the Onest font, so no system ffmpeg or Node.js is required. Builds are x64 only and unsigned.

The installer, portable exe and Linux packages **bundle FFmpeg/FFprobe**, the Onest font and all web assets, so they work without tools on `PATH` and without Node.js/pnpm.

### Run it without installing / build it yourself

From a checkout on Windows x64:

```bash
git pull
pnpm install
pnpm desktop:build
```

That produces `desktop\release\Pincer-Setup-0.4.0.exe`, `desktop\release\Pincer-Portable-0.4.0.exe`, `desktop\release\SHA256SUMS.txt` (checksums for both Windows files) and `desktop\release\win-unpacked\Pincer.exe`. Either install the Setup exe, double-click the Portable exe, or run the unpacked exe directly. `pnpm desktop:build:dir` builds only the unpacked folder; `pnpm desktop:smoke` tests it and `pnpm desktop:smoke:portable` tests the standalone portable exe, including its `PincerData` layout.

Linux packages are built from a Linux x64 host (the Ubuntu CI job does this; electron-builder cannot create the AppImage tooling from this Windows checkout):

```bash
pnpm desktop:build:linux
```

That produces `desktop/release/Pincer-0.4.0-linux-x64.AppImage`, `desktop/release/Pincer-0.4.0-linux-x64.deb` and `desktop/release/SHA256SUMS-linux.txt`. Under GNOME/Xvfb CI uses `xvfb-run -a pnpm desktop:smoke`.

The first desktop build downloads Electron and the pinned builds: FFmpeg 9.1 essentials for Windows from gyan.dev (cached under `desktop\vendor\`), and FFmpeg 9.1 GPL static for Linux from FFmpeg-Builds for Linux builds. Later builds reuse them. Source commands (`pnpm dev`, `pnpm start`, etc.) still work unchanged and still use system FFmpeg from `PATH`. See [docs/DESKTOP.md](docs/DESKTOP.md) for architecture, build details and verification; future work is in [docs/plans/](docs/plans/README.md).

**M0–M9 are done — v1 is built and verified.** It includes the shared core, local server and media pipeline, paper-themed editor, real timeline editing with history, pooled preview player, wired inspector (ratio/look/sound/text/captions + draggable text + SRT/VTT), and local ffmpeg export with live SSE progress, cancel, done/reveal and Under the hood. M9 added a Playwright end-to-end suite, accessibility/error hardening and performance budgets. **v0.2.0** added the Electron Windows desktop app and installer; **v0.2.1** reworked the media library (compact rows, search/filter, pinned actions — preview in [docs/mockups/library-v2.png](docs/mockups/library-v2.png)) and fixed Show in folder everywhere. **v0.3.0 (Waves B + C)** ships **Timeline v2** and direct-manipulation editing: absolute clip positions with real black gaps, image stills (4 s default, either-edge trim, cover-cropped), separate source-audio clips linked to their video plus positioned music clips, v1→v2 migration, gap-aware preview/export, audio-only MP3 and text-only/caption-only timelines. Wave C makes the timeline hands-on: drop media rows straight onto the video/audio lanes (invalid collisions rejected, Esc cancels), drag any shot, audio clip, text overlay or caption to any time with edge/playhead/0.1 s snapping, ghost outline + time tooltip, Esc cancel and one undo per drop, trim every edge (video, stills both edges, unlinked audio, text, captions), nudge with Shift+←/→ (Alt = 1 s), and zoom/scroll with a stable 24 px/s default, slider, +/− and Fit. See [docs/RELEASE_NOTES_v0.3.0.md](docs/RELEASE_NOTES_v0.3.0.md) and [docs/FEEDBACK.md](docs/FEEDBACK.md). **v0.3.1** is a patch: the Delete key now removes selected audio clips and the text overlay (linked audio is blocked with an Unlink prompt; deleting a shot still cascades its linked audio), video filmstrips and audio waveforms now share one source-to-timeline mapping so both stretch/squish with zoom and crop at the trimmed edge instead of squishing, and packaged smoke runs use an isolated userData profile so they work while an installed copy is open. **v0.4.0** ships those post-v0.3.1 polish items — the Delete key removes the selected caption cue (cue-indexed selection + Undo), still images switch between **Fill (cover crop)** and **Fit (letterbox)**, gaps show a **Close gap** control that pulls the next shot, linked/later audio and anchored text/captions left, and export estimates calibrate from the last real export per preset (stored in settings) over benchmark-tuned fallbacks — plus a **Windows portable exe** and **Linux x64 AppImage/deb packages**. Future work is parked in [docs/plans/](docs/plans/README.md): auto-update, macOS build and the v1.1 product backlog; code signing is intentionally dropped.

## Quickstart

Source/dev commands need **Node ≥ 22**, **pnpm 12**, and **ffmpeg + ffprobe** on PATH (override with `FFMPEG_PATH` / `FFPROBE_PATH`). The Onest SemiBold TTF + OFL is bundled for exports; the desktop builds add their own FFmpeg/FFprobe binaries. `pnpm e2e` additionally needs installed Chrome or Edge (set `E2E_BROWSER_PATH` to override) — it launches that browser through Playwright without downloading a browser. Building Windows packages requires Windows x64; building Linux packages requires Linux x64 (or the Ubuntu CI job); both need network access on the first run for Electron + FFmpeg downloads.

```bash
pnpm install
pnpm dev        # Fastify API on :5178 + Vite on http://localhost:5173
```

| Script | What it does |
|---|---|
| `pnpm dev` | server (`tsx watch`) + Vite dev server with `/api` proxy and dev token |
| `pnpm build` | typecheck, then build the web app into `web/dist` |
| `pnpm start` | production mode: serve `web/dist` + API, open the browser with `?token=` |
| `pnpm check` | Biome + TypeScript across `shared`, `server`, `web`, `desktop`, `scripts` |
| `pnpm test` | Vitest: all unit + server suites (desktop path/portable layout tests included; final count in the Status section) — shared core, server stores/routes/ffmpeg/exports/reveal/settings, web stores/history/gestures/timeline math/player/captions/inspector/export calibration/delete commands |
| `pnpm smoke:ffmpeg` | runs the builder's exact args through real system ffmpeg on generated clips (all 9 cases pass, including stills, letterboxed stills, gaps, audio-only, text-only, muted audio and fast copy; text/GIF jobs use the bundled Onest font) |
| `pnpm e2e` | builds the prod web app, generates ffmpeg fixtures, starts an isolated production server, and runs 9 Playwright specs / 10 tests in installed Chrome/Edge (empty/error states, happy import→trim→look→text→1080p export→ffprobe→reopen + calibration persisted, fast copy, cancel, keyboard/a11y audit, 100-clip perf budgets, timeline v2 stills/gaps/linked audio, Wave C drag/drop + unified trim/drag/zoom/scroll, v0.3.1 delete + media scaling checks, and caption Delete / Close gap / still Fit checks). Uses isolated temp projects/config; ~1–2 min here. `E2E_GREP` filters specs; `E2E_BROWSER_PATH` picks a browser |
| `pnpm desktop:build` | **Windows x64:** builds web, bundles the Electron shell + Fastify server, fetches/caches pinned FFmpeg 9.1 essentials + licenses, and builds `desktop/release/Pincer-Setup-<version>.exe` (assisted installer) and `desktop/release/Pincer-Portable-<version>.exe` (standalone, data in `PincerData` beside it) + `SHA256SUMS.txt`. Source commands stay on system ffmpeg; packaged apps use the bundled copies |
| `pnpm desktop:build:linux` | **Linux x64 (Linux host/CI):** fetches/caches pinned static FFmpeg 9.1 (BtbN GPL) and builds `Pincer-<version>-linux-x64.AppImage`, `Pincer-<version>-linux-x64.deb` + `SHA256SUMS-linux.txt`. Windows cannot cross-build the AppImage tooling |
| `pnpm desktop:build:dir` | same Windows pipeline but skips packaging, producing `desktop/release/win-unpacked/Pincer.exe` for local smoke tests |
| `pnpm desktop:ffmpeg` / `desktop:ffmpeg:linux` | pre-fetch/verify the bundled Windows / Linux FFmpeg; Windows override vars are `PINCER_FFMPEG_WIN_EXE` + `PINCER_FFPROBE_WIN_EXE`, Linux uses `PINCER_FFMPEG_LINUX_EXE` + `PINCER_FFPROBE_LINUX_EXE` |
| `pnpm desktop:smoke` | drives the packaged app through Playwright (unpacked exe on Windows/Linux): create → import → add text → 1080p export → bundled-ffprobe check → clean quit, with system ffmpeg removed from PATH; on Linux run under `xvfb-run -a` in CI |
| `pnpm desktop:smoke:portable` | copies `Pincer-Portable-<version>.exe` to a clean temp folder, launches it normally, attaches over Chromium remote debugging, verifies export + `PincerData/{AppData,config.json,Projects}` and clean shutdown — proves the portable exe works on its own and never touches installer data |

## Repo map

```
shared/     @pincer/shared — Zod Project schema, layout() timing, look/transition/export tables,
            frame sizes, ffmpeg command builder + fast path, reasons, caption ASS, naming/time helpers
server/     @pincer/server — Fastify 5 local API: health, system/settings/reveal, projects CRUD with rev checks,
            multipart asset import, ffprobe, serial media queue, proxy/sprite/waveform builders, Range streaming,
            single-slot export job + SSE progress/cancel/log, bundled Onest SemiBold TTF + OFL (server/assets/fonts/)
web/        @pincer/web — React 19 + Vite 7 + Zustand; Paper Studio shell ported from the prototype, self-hosted Onest/Geist Mono,
            project picker, library (sprites/waveform + text/caption import), pooled player (proxy/full, cuts, crossfades, looks, overlays,
            ducking, compare), timeline editing (trim/split/reorder/speed/transitions), undo/redo + history popover, shortcuts,
            wired inspector (ratio/look/sound/text/captions, draggable text, SRT/VTT), 500 ms autosave,
            export sheet (format cards, estimates, fast hint, live SSE progress/log, cancel, done/reveal, Under the hood)
desktop/    @pincer/desktop — Electron shell: main.cjs + bundled server.cjs, builder config, app icon + 512px Linux icon,
            desktop/src main/paths (installed + portable layouts)/net/server-entry + tests
prototype/  locked clickable design prototype (open prototype/index.html) + archived theme variants
docs/       BUILD_PLAN.md (contract + milestones), DESKTOP.md (Electron app), plans/ (parked future plans), hero screenshots
scripts/    dev launcher · real-ffmpeg smoke test · e2e.mjs runner · playwright.config.mjs · e2e/*.spec.mjs ·
            desktop-build.mjs (stage + package Windows/Linux) · desktop-smoke.mjs · fetch-ffmpeg-win.mjs · fetch-ffmpeg-linux.mjs
.github/    workflows/desktop-release.yml — Windows installer/portable + Linux AppImage/deb build, smoke + tag release upload
assets/     brand artwork: README lockup, shaded crab mark, flat Pincer wordmark, original source images
web/public/ app mark + favicon (crab only)
DESIGN.md   Paper Studio design system (tokens, type, layout, components, motion, a11y)
```

The build contract, data shapes, API surface and milestone plan are in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).
The design system is in [DESIGN.md](DESIGN.md). The design reference itself is [prototype/index.html](prototype/index.html).
User feedback backlog + solution plans: [docs/FEEDBACK.md](docs/FEEDBACK.md). Library v2 preview: [docs/mockups/library-v2.png](docs/mockups/library-v2.png).
Desktop app details (architecture, bundled binaries, build/CI, verification) are in [docs/DESKTOP.md](docs/DESKTOP.md).

## Ground rules already enforced

- **127.0.0.1 only.** Every `/api/*` request needs the per-launch token (`x-pincer-token`); foreign `Origin` and `Host` headers get a 403. The only places `?token=` is also accepted are the export events stream (M8) and `GET`/`HEAD` asset media URLs (`file|proxy|sprite|waveform`) because image/video tags cannot set headers.
- **Dev token:** stable across restarts, stored in `.pincer-dev-token` (gitignored); the Vite proxy injects it. **Prod token:** random per launch; `pnpm start` opens `http://127.0.0.1:<port>/?token=…`.
- **Timing truth:** `layout()` is the only place timeline geometry lives — shots hold absolute `start`s, audio clips/text/captions have their own absolute times, `total` is the maximum end across all content (gaps stay blank and never ripple-close), and transitions exist only between touching shots.
- **Command truth:** `buildExportCommand()` returns `{ presetId, outputName, fast, args, filterGraph, extraFiles }`. The export job dir receives `extraFiles` before spawn — and `font.ttf` (bundled Onest SemiBold TTF + OFL in `server/assets/fonts/`) whenever `project.text` is set (drawtext uses `fontfile=font.ttf` + `textfile=title.txt` + `expansion=none`, no inline escaping, no fontconfig). The server rewrites asset input paths and `concat.txt` to project-absolute files at run time, stages output, and renames it into `exports/` without overwriting.
- **Fast path:** trim-only cuts only — 16:9, MP4 1080p, contiguous touching video shots from 0, speed 1, no looks/stills/transitions/text/captions, original volume 100%, no normalize, and audio only as matching linked source clips — stream-copy through the concat demuxer; source resolution stays as-is and cuts snap to the nearest keyframe. Gaps, stills, music, unlinked/muted audio and any edit re-encode with a plain-language reason.

## Status

- ✅ **M0** scaffold & tooling — pnpm workspace (`shared`, `server`, `web`), TS 5.9, Biome 2, Vitest 4, Vite 7, placeholder web shell on Paper Studio tokens, prototype moved to `prototype/`
- ✅ **M1** shared core — schema + invariants, layout, looks (`lookCssFilter` parity), transitions, frames, exports, reasons, fast path, full builder, caption ASS; 128 Vitest tests incl. 5 snapshots
- ✅ **M2** server foundation — settings store (atomic app-data config), project store (folders as projects, atomic writes, server-side `rev`, 409 with current doc), `/api/projects` CRUD, `/api/system` + settings + confined reveal, global token/Origin/Host guard, JSON error codes, static serving in prod
- ✅ **M3** assets & media services — multipart streaming import (20 GB cap, unique names, temp cleanup), ffprobe classification (video/audio/image), serial media job queue (dedupe, cancel, shutdown), proxy builder (1280 box H.264/AAC), 10-frame filmstrip sprite, 400-bin waveform, lazy re-queue with `202 { state: "building" }`, Range/206/416 streaming, asset delete guarded by `asset_in_use`; verified by real-ffmpeg route tests and a real-HTTP prod smoke (upload 1080p → proxy+sprite ready, waveform peaks, Range checks)
- ✅ **M4** web shell & project lifecycle — project picker (new/open/delete, first-run), Paper Studio shell (TopBar, Library with real sprite hover-scrub + audio waveforms + drag/drop import, viewer poster frame, transport with Draft/Full persisted setting, timeline rendered from `layout()` with zoom/fit, contextual inspector skeleton, status bar save pill), 500 ms autosave with stale-rev conflict reload toast, add clip/music to cut, remove shot/clip, media URLs via `?token=` for `<img>` tags; 226 tests green, browser-verified on the prod build
- ✅ **M5** timeline editing + history — shared editing rules (trim/split/reorder/speed/transition/remove, min-span and overlay clamping), labelled undo/redo capped at 40 with drag gestures as single history entries, history popover, pointer trim handles, drag reorder with drop indicator, ruler scrub + playhead-driven viewer/timecode/cut jumps, transition picker with real 0.6 s overlaps, inspector Start/End/Split/Speed/Pitch controls, shortcuts card (`?`, `S`, `I`/`O`, `[`/`]`, arrows, Delete, Ctrl/⌘Z, Shift+Ctrl/⌘Z); 249 tests green, browser-verified on the prod build
- ✅ **M6** preview player — framework-free `PlayerController` with two pooled videos + music audio, rAF master clock, proxy/full source selection with fallbacks, cut swaps and preload, CSS look filters + vignette, crossfade/fade/slide/whip/zoom transition approximations, DOM text/caption overlays on the clock, approximated 40% ducking, hold-to-compare (`\`/button), Space play/pause, fullscreen, live transport timecode and cut jumps; 256 tests green, browser-verified on the prod build
- ✅ **M7** inspector wired + captions import — canvas ratio switch from frame chip and Project grid, 9 look presets + fine-tune sliders with This shot / All shots scope, live original/music volume + ducking/normalize controls, add/edit/style/size/color text + drag/arrow-nudge on frame, SRT/VTT parser (5-cue fixture imports cleanly) with clamped non-overlapping cues, caption style tiles + cue editing/removal, history labels and reload persistence; 267 tests green, browser-verified on the prod build
- ✅ **M8** export + under the hood — single-slot ffmpeg export job (saved doc required, unique `exports/<slug>[-N].<ext>`, staged job dir), real progress parsed from `-progress pipe:1` (video uses monotonic frame/fps; audio out_time; logs throttled), SSE snapshot/reconnect/error/cancel, cancel kills process tree + removes partial; browser-verified export sheet with format cards/estimates/re-encode reasons/fast row, 720×1280 MP4 3.90 s 702 KB (ffprobe), unique names through -4, cancel leaves no file, 0.15 s fast stream copy at source 640×360, done path + Show in folder, Under the hood 680 px + Copy, `Ctrl/⌘E`, bundled Onest TTF (all 5 `pnpm smoke:ffmpeg` pass); 283 tests / 35 files green
- ✅ **v0.2 desktop shell (Electron)** — native window around the existing Fastify + React code: single-instance lock, ephemeral 127.0.0.1 port + per-launch token, bundled `web/`, `ffmpeg.exe`, `ffprobe.exe`, Onest TTF/OFL + licences, pre-quit server/export shutdown, crab app icon, NSIS per-user assisted installer that asks where to install, pinned FFmpeg fetch/cache with local overrides, GitHub Actions Windows build/release workflow. Source commands and system-PATH ffmpeg behavior unchanged; desktop uses bundled binaries. See [docs/DESKTOP.md](docs/DESKTOP.md)
- ✅ **v0.2.1 (Wave A)** — media library v2: 288 px rail, fixed header with search + type filter chips/counts (All/Video/Audio/Images), independently scrolling grouped compact rows (64×40 thumbnails, fixed row height, long-name ellipsis), pinned Text & captions footer, visible scroll cue, 11-asset mixed visual check; Show in folder fixed everywhere (server-resolved project reveal route, Windows Explorer `/select,"<path>"` one-arg fix + explicit `SystemRoot` explorer path, Electron native `shell.showItemInFolder`/`shell.openPath` injection, awaited errors surfaced as toasts); installer now assisted with a choose-folder directory page; local-build-first release flow. 293 tests / 38 files, 6/6 e2e specs.
- ✅ **v0.3.1 (patch)** — Delete key is selection-aware for unlinked/music audio and text overlays; linked source audio removal is blocked until **Unlink audio** while deleting a shot still removes its linked audio (Inspector hides Remove for linked clips); captions remain deferred. Video sprite filmstrips and audio waveforms share `mediaTrackGeometry()`: both scale with timeline zoom and crop at trimmed edges instead of squishing, with compact labels. Packaged desktop smoke uses isolated `PINCER_USER_DATA_DIR`. **301 Vitest tests / 38 files**, **9/9 Playwright tests across 8 specs**, **8/8 smoke:ffmpeg**, local **`Pincer-Setup-0.3.1.exe`** built + smoke verified.
- ✅ **v0.4.0** — ships the post-v0.3.1 polish: caption-cue keyboard **Delete** (cue-indexed selection, exact-cue highlight, Inspector focus select, Undo), per-image **Fill / Fit · letterbox** toggle (preview object-fit, timeline art, ffmpeg pad chain, smoke case), **Close gap** buttons in visual gaps (shifts later shots, linked/later audio, anchored text/captions; refuses caption-crossed gaps; one Undo), and **export-estimate calibration** from each successful export (per-preset sample in settings + benchmark-tuned fallbacks). Also adds the **Windows portable exe** (self-contained `PincerData` beside the exe; verified standalone with `pnpm desktop:smoke:portable`) and **Linux x64 AppImage + deb** (bundled static FFmpeg, `desktop:build:linux`, Ubuntu CI + Xvfb smoke). **314 Vitest tests / 39 files**, **10/10 e2e tests across 9 specs**, **9/9 smoke:ffmpeg**, Windows installer + portable smoke OK; no macOS build yet; auto-update, macOS and the v1.1 product backlog are parked in [docs/plans/](docs/plans/README.md); code signing is intentionally dropped.
- ✅ **v0.3.0 (Waves B + C)** — Timeline v2: absolute shot starts with black+silence gaps, cover-cropped still images (4 s default, either-edge trim), linked source-audio clips + positioned music clips, v1→v2 migration, gap-aware preview and export, black-canvas/text/caption/audio-only timelines (MP3 when audio exists), 8 real-ffmpeg smoke cases. Wave C: pointer media-row → timeline drag/drop with floating chip, snapped ghost/invalid state, Esc cancel and auto-scroll; unified drag/trim for shots, linked/unlinked audio, text and caption cues with ghost + time tooltip, 0.1 s grid/edge/playhead snapping, one undo per drop, Shift/Alt nudge; stable 24 px/s default zoom, slider, −/+, Fit and horizontal scroll; viewer overlay visibility epsilon fix. **298 Vitest tests / 38 files**, **8/8 Playwright specs**, **8/8 real-ffmpeg smoke**, local **`Pincer-Setup-0.3.0.exe`** built + packaged smoke verified.
- ✅ **M9** hardening + Playwright e2e — **6/6 specs green** in installed Chrome against an isolated prod server: empty/missing-media/corrupt-source error states, full happy path with ffprobe 1080p assertion + reopen persistence, fast copy at source resolution, cancel writing nothing, keyboard/focus/radiogroup + semantic audit, and a 100-shot project (editor ready 45 ms, project GET median 25.9 ms, **138.9 fps** drag, 1 autosave PUT, zero React renders during playhead ticks, no console errors). Fixed e2e-exposed bugs: viewer controller not initializing when the first clip is added, popover focus return, dense-timeline grip/gap overlap, and fractional add-text end rounding; added an ErrorBoundary, main landmark and focus management. Unit suite 293 tests / 38 files (at M9: 287 / 36).

**Open items carried forward:** source/dev commands still use `ffmpeg`/`ffprobe` from PATH (`FFMPEG_PATH`/`FFPROBE_PATH` override); packaged apps bundle pinned copies (9.1 essentials on Windows, 9.1 GPL static on Linux). Export size/time estimates calibrate from each successful export (settings) over benchmark-tuned fallbacks. Bundled Onest font covers the Latin subset (223 glyphs); text/captions in other scripts need a wider font. E2E uses installed branded Chrome/Edge rather than a downloaded Playwright Chromium; FPS budgets are measured headless and asserted at ≥50. Desktop builds are **unsigned** (code signing is intentionally dropped) and x64 only; auto-update, the macOS build and the v1.1 product backlog are parked in [docs/plans/](docs/plans/README.md).

Progress is tracked in the tables at the top of [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).
