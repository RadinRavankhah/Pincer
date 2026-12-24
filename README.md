<p align="center">
  <img src="assets/brand/pincer-lockup-readme.png" alt="Pincer" width="420" />
</p>

A local, beginner-friendly video cutter built on ffmpeg — no accounts, no cloud, no timeline anxiety.
**Design locked: Paper Studio** — warm paper chrome, ink type, one cobalt accent, and the footage sitting in a dark neutral monitor.

**M0–M9 are done — v1 is built and verified.** It includes the shared core, local server and media pipeline, paper-themed editor, real timeline editing with history, pooled preview player, wired inspector (ratio/look/sound/text/captions + draggable text + SRT/VTT), and local ffmpeg export with live SSE progress, cancel, done/reveal and Under the hood. M9 added a Playwright end-to-end suite, accessibility/error hardening and performance budgets.

## Quickstart

Needs **Node ≥ 22**, **pnpm 12**, and **ffmpeg + ffprobe** on PATH (override with `FFMPEG_PATH` / `FFPROBE_PATH`). The Onest SemiBold TTF + OFL is bundled for exports; the ffmpeg/ffprobe binaries still come from PATH. `pnpm e2e` additionally needs installed Chrome or Edge (set `E2E_BROWSER_PATH` to override) — it launches that browser through Playwright without downloading a browser.

```bash
pnpm install
pnpm dev        # Fastify API on :5178 + Vite on http://localhost:5173
```

| Script | What it does |
|---|---|
| `pnpm dev` | server (`tsx watch`) + Vite dev server with `/api` proxy and dev token |
| `pnpm build` | typecheck, then build the web app into `web/dist` |
| `pnpm start` | production mode: serve `web/dist` + API, open the browser with `?token=` |
| `pnpm check` | Biome + TypeScript across `shared`, `server`, `web`, `scripts` |
| `pnpm test` | Vitest: 284 tests — shared core (schema, layout, editing invariants, looks, command builder + snapshots), server (stores, routes, security, ffmpeg runner, real-ffmpeg builders + asset pipeline + export job/cancel/fast path), and web stores/history/gestures/timeline/player math/caption parser/inspector actions/export estimates |
| `pnpm smoke:ffmpeg` | runs the builder's exact args through real system ffmpeg on generated clips (all 5 cases pass; text/GIF jobs use the bundled Onest font) |
| `pnpm e2e` | builds the prod web app, generates ffmpeg fixtures, starts an isolated production server, and runs 6 Playwright specs in installed Chrome/Edge (empty/error states, happy import→trim→look→text→1080p export→ffprobe→reopen, fast copy, cancel, keyboard/a11y audit, 100-clip perf budgets). Uses isolated temp projects/config; ~31 s here. `E2E_GREP` filters specs; `E2E_BROWSER_PATH` picks a browser |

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
prototype/  locked clickable design prototype (open prototype/index.html) + archived theme variants
docs/       BUILD_PLAN.md (contract + milestones), hero screenshots
scripts/    dev launcher · real-ffmpeg smoke test · e2e.mjs runner · playwright.config.mjs · e2e/*.spec.mjs
assets/     brand artwork: README lockup, shaded crab mark, flat Pincer wordmark, original source images
web/public/ app mark + favicon (crab only)
DESIGN.md   Paper Studio design system (tokens, type, layout, components, motion, a11y)
```

The build contract, data shapes, API surface and milestone plan are in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).
The design system is in [DESIGN.md](DESIGN.md). The design reference itself is [prototype/index.html](prototype/index.html).

## Ground rules already enforced

- **127.0.0.1 only.** Every `/api/*` request needs the per-launch token (`x-pincer-token`); foreign `Origin` and `Host` headers get a 403. The only places `?token=` is also accepted are the export events stream (M8) and `GET`/`HEAD` asset media URLs (`file|proxy|sprite|waveform`) because image/video tags cannot set headers.
- **Dev token:** stable across restarts, stored in `.pincer-dev-token` (gitignored); the Vite proxy injects it. **Prod token:** random per launch; `pnpm start` opens `http://127.0.0.1:<port>/?token=…`.
- **Timing truth:** `layout()` is the only place shot timing and transition overlaps live (`total = Σdur − Σoverlaps`).
- **Command truth:** `buildExportCommand()` returns `{ presetId, outputName, fast, args, filterGraph, extraFiles }`. The export job dir receives `extraFiles` before spawn — and `font.ttf` (bundled Onest SemiBold TTF + OFL in `server/assets/fonts/`) whenever `project.text` is set (drawtext uses `fontfile=font.ttf` + `textfile=title.txt` + `expansion=none`, no inline escaping, no fontconfig). The server rewrites asset input paths and `concat.txt` to project-absolute files at run time, stages output, and renames it into `exports/` without overwriting.
- **Fast path:** trim-only cuts (16:9, MP4 1080p, no music, original volume 100%, no normalize, speed 1, no looks/transitions/text/captions) stream-copy through the concat demuxer — source resolution stays as-is and cuts snap to the nearest keyframe.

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
- ✅ **M9** hardening + Playwright e2e — **6/6 specs green** in installed Chrome against an isolated prod server: empty/missing-media/corrupt-source error states, full happy path with ffprobe 1080p assertion + reopen persistence, fast copy at source resolution, cancel writing nothing, keyboard/focus/radiogroup + semantic audit, and a 100-shot project (editor ready 45 ms, project GET median 25.9 ms, **138.9 fps** drag, 1 autosave PUT, zero React renders during playhead ticks, no console errors). Fixed e2e-exposed bugs: viewer controller not initializing when the first clip is added, popover focus return, dense-timeline grip/gap overlap, and fractional add-text end rounding; added an ErrorBoundary, main landmark and focus management. Unit suite 284 tests / 35 files.

**Open items carried forward:** `ffmpeg`/`ffprobe` binaries still come from PATH (`FFMPEG_PATH`/`FFPROBE_PATH` override) — bundling static binaries was deferred (decision skipped, default PATH kept). Export size/time estimates use static prototype factors, not yet calibrated from real exports. Bundled Onest font covers the Latin subset (223 glyphs); text/captions in other scripts need a wider font. E2E uses installed branded Chrome/Edge rather than a downloaded Playwright Chromium; FPS budgets are measured headless and asserted at ≥50.

Progress is tracked in the tables at the top of [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).
