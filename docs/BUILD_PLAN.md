# Pincer — Build Plan & Scaffold Spec

> **Status:** ✅ **M0–M9 done** — v1 build complete (scaffold, shared core, server foundation, assets/media services, web shell & lifecycle, timeline editing + history, preview player, wired inspector + captions import, export + under the hood, Playwright e2e + accessibility/error/performance hardening). **v0.2.1 (Wave A)** shipped library v2, reveal fixes and the assisted installer; **v0.3.0 (Waves B + C)** shipped **Timeline v2** and unified timeline/media interactions; **v0.3.1** patched Delete-key coverage for audio/text, linked-audio removal, media scaling and smoke isolation; **v0.4.0** ships caption-cue Delete, per-image Fit/letterbox, Close gap, export-estimate calibration, the Windows portable exe and Linux AppImage/deb. Future work is parked in `docs/plans/` (auto-update, macOS build, v1.1 product backlog); code signing is intentionally dropped.
> **Last updated:** 2026-12-25
> **Decided stack:** React + TypeScript + Vite (web) · Node + TypeScript + Fastify (local server) · pnpm workspace
> **Design source of truth:** [`DESIGN.md`](../DESIGN.md) — **Paper Studio** tokens (light paper chrome + ink + cobalt + dark neutral monitor) + the clickable prototype (now `prototype/index.html` = `styles.css` + `themes/paper-studio.css`, plus `scenes.js` / `app.js`; variant entries archived in `prototype/` as `index-warm.html`, `index-blue-hour.html`, `index-pine.html`)
> **Next action:** v0.4.0 is released and verified (`pnpm check`, `pnpm test`, `pnpm build`, `pnpm e2e`, `pnpm smoke:ffmpeg`, local Windows `pnpm desktop:build` + `desktop:smoke` + `desktop:smoke:portable`, Linux CI AppImage/deb + Xvfb smoke). Future plans are parked in `docs/plans/`: auto-update, macOS build and v1.1 product backlog. Code signing is intentionally dropped.

---

## 0. Project status at a glance

| Area | State |
|---|---|
| Design direction, tokens, rules (`DESIGN.md`) — **Paper Studio locked** | ✅ done |
| Clickable HTML prototype (Paper Studio default + archived theme variants, synthetic footage) | ✅ done — moved to `prototype/` |
| Stack decision | ✅ React + TS + Node/TS local web app; desktop wrapper later |
| Build plan / scaffold spec (this file) | ✅ reviewed — §1 defaults accepted ("these are good go ahead and begin") |
| **M0** scaffold & tooling (`shared`, `server`, `web`, scripts, tokens shell) | ✅ done |
| **M1** shared core (schema, layout, looks, transitions, builder, fast path) + tests + smoke | ✅ done — 128 shared tests at M1; all 5 real-ffmpeg smoke cases pass since M8 bundled the Onest font |
| **M2** server foundation (settings, project store, projects/system routes, global API guard) | ✅ done — 57 server tests at the end of M2 |
| **M3** assets & media services (multipart import, ffprobe, proxy/sprite/waveform, serial queue, Range, cancel) | ✅ done — asset route tests with real ffmpeg + real-HTTP prod smoke |
| **M4** web shell & project lifecycle (picker, shell, real sprites/waveforms, timeline from `layout()`, autosave + 409 reload) | ✅ done — browser-verified flows; 226 shared+server tests still green |
| **M5** timeline editing + history (trim, reorder, split, speed, transitions, scrub/playhead, undo/redo + history popover, shortcuts) | ✅ done — browser-verified on the prod build; 249 tests / 28 files green |
| **M6** preview player (pooled videos, proxy/full, cut swaps, crossfade/transition styles, look CSS, overlays, music ducking, transport/fullscreen) | ✅ done — browser-verified real playback; 256 tests / 29 files green |
| **M7** inspector wired + caption import (ratio switch, look/sound/text/caption panels, draggable text, SRT/VTT) | ✅ done — browser-verified on prod fixture; 267 tests / 31 files green |
| **M8** export & under the hood (export sheet, job slot, SSE progress/logs, cancel, done + reveal, bundled Onest TTF, Under the hood) | ✅ done — real 3-shot MP4 + fast copy + cancel browser/ffprobe verified; 283 tests / 35 files green; all 5 ffmpeg smoke cases pass |
| **M9** hardening + Playwright e2e (error boundary, focus return, radiogroup keys, dense-timeline grips, perf budgets, 6 Playwright specs) | ✅ done — `pnpm e2e` **6/6** on system Chrome against an isolated prod server; 284 Vitest tests / 35 files; 138.9 fps 100-clip drag, editor ready 45 ms, zero React tick renders |
| Open follow-ups from M3 | ✅ bundled Onest SemiBold TTF + OFL in `server/assets/fonts/` (copied to job dir as `font.ttf`; smoke uses it) — all `pnpm smoke:ffmpeg` cases pass. ⬜ `ffmpeg`/`ffprobe` binaries still come from PATH (`FFMPEG_PATH`/`FFPROBE_PATH` override); bundling static binaries was deferred by the project owner (question skipped → default: keep PATH) |
| **v0.2.1 (Wave A)** library v2, reveal, assisted installer | ✅ released — 293 tests / 38 files, 6 e2e specs, 8 smoke cases; local installer + packaged smoke |
| **v0.3.0 (Waves B + C)** Timeline v2 + unified interactions | ✅ released — **298 tests / 38 files**, **8/8 e2e**, **8/8 smoke**, local `Pincer-Setup-0.3.0.exe` built + packaged smoke |
| **v0.3.1 (patch)** delete audio/text, linked-audio guard, media zoom/trim scaling | ✅ released — **301 tests / 38 files**, **9/9 e2e tests (8 specs)**, **8/8 smoke**, local `Pincer-Setup-0.3.1.exe` built + packaged smoke |
| **post-v0.3.1 polish** caption Delete, Fit/letterbox, Close gap, estimate calibration | ✅ shipped in v0.4.0 — **314 tests / 39 files**, **10/10 e2e tests (9 specs)**, **9/9 smoke** |
| **v0.4.0** Windows portable + Linux AppImage/deb release | ✅ shipped — Setup + Portable built/smoked locally, Linux x64 AppImage + deb built/smoked by Ubuntu CI, plans added under `docs/plans/` |
| v1.1 backlog | ⬜ parked — [`docs/plans/v1.1-product-backlog.md`](plans/v1.1-product-backlog.md) |

**What "scaffold" meant here:** the folder tree, package boundaries, data contracts, API surface, pipeline rules and milestone gates — all fixed in this document before any code existed. M0 turned it into working packages; M1 filled the shared core.

---

## 1. Decisions to confirm (my default is in **bold**)

| # | Decision | Default | Why / trade-off |
|---|---|---|---|
| 1 | **Captions in v1** | **Import `.srt` / `.vtt` + editable lines + styles.** No speech-to-text yet. | Whisper adds a model download (~75–150 MB), a native sidecar binary, and a second failure mode. v1.1 adds *Generate captions* behind the same button. |
| 2 | **Fast export (trim-only)** | **Allowed, with an honest hint: cuts snap to the nearest keyframe.** | `-c copy` is near-instant but not frame-accurate. Full export is always frame-accurate. |
| 3 | **Projects folder** | **`~/Pincer/<slug>-<shortid>/`** (override in settings later). | Matches the prototype's status bar (`~/Pincer/untitled-cut`). |
| 4 | **Import behaviour** | **Copy file into `project/media/`** (streamed to disk, never buffered in RAM). | Browsers can't hand a local path to a web backend. "Reference in place" arrives with the desktop wrapper. |
| 5 | **Backend framework** | **Fastify** (`@fastify/multipart`, range streaming via `@fastify/static`). | Mature streaming/upload story; Hono is an acceptable swap if you prefer. |
| 6 | **Package manager** | **pnpm workspaces** (`web`, `server`, `shared`). | Fast, strict, single lockfile. npm works too. |
| 7 | **Prototype files** | **Move the prototype (`index.html`, the variant entries, `styles.css`, `themes/`, `scenes.js`, `app.js`) to `prototype/` in M0, untouched otherwise.** | Keeps the design reference alive and the root clean. |
| 8 | **UI kit** | **None — custom components + CSS Modules + `tokens.css`.** | A kit would fight this design; the prototype already defines every component. |

If you don't object to any of these, just say "begin" — they're all one-line changes even after M0.

---

## 2. Scope — what v1 is

### Definition of done (the user story we ship)

> A first-time user opens Pincer locally, imports two clips and a song, trims and splits them on a timeline that feels like the prototype, adds a look, a line of text and captions, switches to 9:16, exports an MP4 without touching a single ffmpeg flag, can see where the file went — and can press *Under the hood* to read the exact command that ran.

### In v1

- **Projects** — create / open / rename / delete; folder-backed; atomic autosave; project picker; first-run screen.
- **Import** — drag-drop or picker; `mp4, mov, mkv, webm` video, `mp3, wav, m4a, aac` audio, `jpg/png` images are probed for metadata; full still-image editing stays out of v1; streamed copy into `media/`, ffprobe metadata, clear error if unreadable.
- **Media services (background, serial)** — 720p preview proxy, timeline filmstrip sprite, waveform peaks.
- **Timeline** — shots and stills at absolute starts (select, drag-trim edges, drag to move, split at playhead, delete without ripple-closing gaps, speed for video), linked source-audio clips + music clips on the audio lane, black gaps, text block, caption cues; zoom + fit; ruler ticks; playhead scrub; keyboard map.
- **Preview** — proxy playback per shot, CSS-filter look, DOM text overlay (draggable), caption overlay, vignette, crossfade/fade transitions, hold-to-compare, draft/full, mute/volume transport, frame-step, cut-to-cut jump.
- **Inspector** — Trim, Speed, Look, Sound (shot + music), Text, Captions, Project; canvas ratio 16:9 / 9:16 / 1:1 / 4:5; *This shot / All shots* look scope.
- **Export** — format cards, length/canvas/time/size estimates, "re-encoding needed for…" reasons, fast trim-only path, live progress from real ffmpeg (`-progress pipe:1`), Cancel, log disclosure, done state, Open file / Show in folder.
- **Under the hood** — exact ffmpeg command from the same shared builder the server executes, with Copy.
- **History** — undo/redo + visual history popover (client-side snapshots, cap 40).
- **Honesty & errors** — every failure is a toast or an inline message; nothing fails silently; nothing destructive without undo.

### Not in v1 (explicit)

Speech-to-text · hardware encoders (NVENC/QSV/VideoToolbox) · server-rendered "final preview" · multi-track video (PiP/overlay clips) · keyframes · curves/colour wheels · LUT import · plugins · cloud sync / collab · mobile editing · i18n · auto-update · Electron/Tauri packaging.

---

## 3. Stack (locked)

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript 5.x, `strict` + `noUncheckedIndexedAccess` | Shared types across all three packages |
| Web | React 19 + Vite | SPA only — no Next.js, no SSR, no router (one screen) |
| Web state | Zustand (3 small stores) + refs for 60 fps playback | No Redux, no Immer needed |
| Web styling | `tokens.css` + `base.css` + CSS Modules per component | Prototype `styles.css` is the visual source |
| Web fonts | Onest + Geist Mono, **self-hosted** via Fontsource (fallback: commit woff2) | Works offline — no Google Fonts request |
| Shared | `@pincer/shared` — Zod schemas, `layout()`, look tables, **ffmpeg command builder**, time helpers | Single source of truth for web + server + tests |
| Server | Node ≥ 22, Fastify 5, `@fastify/multipart`, `@fastify/static` | `tsx watch` in dev, `tsc` build for prod |
| ffmpeg | `ffmpeg-static` + `ffprobe-static`, pinned; override with `FFMPEG_PATH` / `FFPROBE_PATH` | Spawned as a child process with arg arrays — never a shell |
| Quality | Biome (lint + format), Vitest (unit + server integration), Playwright (smoke) | `pnpm check` = biome + `tsc -b` |
| Storage | `project.json` + `assets` manifest + `media/` + `exports/` + rebuildable `.cache/` | No database |

**Two notes we must not forget**

- **ffmpeg licensing:** the static build includes x264 (GPL). Running ffmpeg as a separate process and shipping the binary is the common pattern, but add a NOTICE + link to source before distributing the app.
- **Speed reality:** exports are ffmpeg's speed, not Node's. Node only needs to spawn, stream progress and manage files.

---

## 4. Repository layout after M0

```
Pincer/
├─ docs/
│  ├─ BUILD_PLAN.md          ← this file
│  └─ prototype.png
├─ prototype/                 ← Paper Studio index.html + variant entries (warm, blue-hour, pine), styles.css, themes/, scenes.js, app.js, README (moved, untouched)
├─ web/                       ← React + TS + Vite
│  ├─ index.html
│  ├─ vite.config.ts          (proxy /api → :5178)
│  └─ src/
│     ├─ main.tsx · App.tsx
│     ├─ styles/              tokens.css · base.css · slider.css
│     ├─ lib/                 api.ts (typed client) · sse.ts · time.ts · look.ts (cssFilter) · hotkeys.ts ·
│     │                       player.ts (PlayerController, framework-free) · probeSupport.ts
│     ├─ store/               project.ts (doc, rev, saveState, history) · editor.ts (selection, tab, zoom, scope) · ui.ts (toasts, modal, popover)
│     ├─ hooks/               useAutosave.ts · usePlaybackTime.ts · useResizeObserver.ts
│     └─ components/
│        ├─ TopBar.tsx · Library.tsx · MediaCard.tsx · Viewer.tsx · Transport.tsx
│        ├─ Timeline/         Timeline.tsx · Ruler.tsx · ShotBlock.tsx · MusicBlock.tsx · TextBlock.tsx · CaptionBlock.tsx · Playhead.tsx · chips.tsx
│        ├─ Inspector/        Inspector.tsx · TrimTab.tsx · SpeedTab.tsx · LookTab.tsx · SoundTab.tsx · TextPanel.tsx · CaptionsPanel.tsx · ProjectPanel.tsx
│        ├─ Export/           ExportSheet.tsx · ExportConfig.tsx · ExportProgress.tsx · ExportDone.tsx
│        └─ ui/               Button.tsx · Segmented.tsx · Slider.tsx · Popover.tsx · Toast.tsx · ShortcutsModal.tsx · Kbd.tsx · icons.tsx
├─ server/                    ← Node + TS + Fastify
│  ├─ src/
│  │  ├─ index.ts             bootstrap: config, token, port, open browser (prod), serve web/dist
│  │  ├─ app.ts               Fastify instance, plugins, routes, error shape
│  │  ├─ config.ts            paths, ffmpeg paths, version, settings file (app-data)
│  │  ├─ security.ts          token check, Origin/Host check, path confinement
│  │  ├─ routes/              projects.ts · assets.ts · media.ts · exports.ts · system.ts
│  │  └─ services/            projectStore.ts (atomic save, rev) · assetService.ts (import/probe) ·
│  │                          proxy.ts · sprite.ts · waveform.ts · jobQueue.ts · exporter.ts · ffmpeg.ts (spawn, progress, cancel) · reveal.ts
│  └─ test/                   routes.test.ts · jobs.test.ts · security.test.ts
├─ shared/
│  └─ src/
│     ├─ project.ts           Zod: Project, Asset, Shot, Look, TextOverlay, Captions, Sound, ExportPreset + invariants
│     ├─ layout.ts            timeline timing including transition overlaps
│     ├─ looks.ts             LOOK_PRESETS, lookChanged, presetMatches, lookCssFilter
│     ├─ transitions.ts       ids, labels, ffmpeg mappings, DURATION = 0.6
│     ├─ exports.ts           EXPORT_PRESETS (id, title, sub, ext, shortSide, sizeFactor)
│     ├─ frames.ts            RATIO_IDS, frameSize(ratio, shortSide)
│     ├─ ffmpeg/command.ts    buildExportCommand(), toShellCommand()
│     ├─ ffmpeg/fastpath.ts   buildFastCommand() (eligibility in reasons.ts)
│     ├─ ffmpeg/reasons.ts    fastEligible(), encodeReasons()
│     ├─ ffmpeg/captions.ts   buildCaptionsAss()
│     ├─ time.ts · naming.ts · styles.ts · ids.ts · version.ts · ffmpeg/types.ts
│     └─ index.ts
│  └─ test/                   time · naming · looks · layout · frames · project · reasons · captions · command · snapshots
├─ scripts/                   dev.mjs (server + Vite) · smoke-ffmpeg.ts (real ffmpeg) · e2e.mjs + playwright.config.mjs + e2e/*.spec.mjs
├─ package.json · pnpm-workspace.yaml · tsconfig.base.json · biome.json · .npmrc · .gitignore · README.md
```

---

## 5. Shared contracts

### 5.1 `project.json` v2

```jsonc
{
  "version": 2,
  "id": "p_8f3k2m",
  "rev": 42,                              // server-owned, bumped on every save
  "name": "Untitled cut",
  "createdAt": "2026-12-19T10:00:00.000Z",
  "updatedAt": "2026-12-19T10:04:11.000Z",

  "canvas": { "ratio": "16:9", "fps": 30, "ratioChanged": false },

  "assets": [
    {
      "id": "a_1",
      "kind": "video",                    // video | audio | image
      "name": "coastline.mp4",
      "file": "media/coastline.mp4",
      "sizeBytes": 48230011,
      "duration": 14.2,
      "width": 1920, "height": 1080, "fps": 29.97,
      "hasAudio": true,
      "proxy":  { "state": "ready", "file": ".cache/proxies/a_1.mp4" },   // pending | building | ready | failed | none
      "sprite": { "state": "ready", "cols": 10, "rows": 1, "file": ".cache/sprites/a_1.jpg" },
      "waveform": { "state": "ready", "file": ".cache/waveforms/a_1.json" } // videos with audio get a waveform job too
    }
  ],

  "shots": [
    {
      "id": "s_1",
      "assetId": "a_1",                   // video or image assets
      "start": 0,                         // absolute timeline start, seconds
      "srcIn": 0.8, "srcOut": 12.6,       // seconds in the source (stills: srcIn 0, srcOut = duration ≤ 300)
      "speed": 1,                          // 0.25 – 4 (video only; stills keep 1)
      "pitch": true,                       // video only
      "look": { "preset": "Golden hour", "exposure": 0.08, "contrast": 0.06,
                "saturation": 0.12, "warmth": 0.30, "vignette": 0.10 },
      "transition": null                   // transition INTO this shot: only applies when touching the previous shot
    }
  ],

  "audioClips": [
    {
      "id": "ac_1", "assetId": "a_1", "role": "source",   // source = linked/unlinked video audio; music = independent audio asset
      "start": 0, "srcIn": 0.8, "srcOut": 12.6, "speed": 1, "pitch": true,
      "volume": 1, "muted": false, "linkedShotId": "s_1"  // null = unlinked; music clips always null
    }
  ],                                                    // old v1 `music` is migrated to role "music" at start 0

  "sound": { "originalVolume": 0.8, "ducking": true, "normalize": false },

  "text": {
    "text": "a quiet evening", "style": "Clean", "size": 46, "color": "#F2ECDF",
    "x": 0.5, "y": 0.21, "start": 1.4, "end": 6.8
  },                                                       // null when none

  "captions": {
    "style": "Clean",
    "cues": [ { "start": 0.6, "end": 3.4, "text": "…" } ]
  },                                                       // null when none

  "export": { "presetId": "mp4-1080" }
}
```

**Invariants (enforced by Zod in `shared/project.ts`; v1 is migrated by `migrateToV2` before validation)**

- `start ≥ 0`; `0 ≤ srcIn < srcOut ≤ asset.duration` for video, `srcIn = 0` and `0.3 ≤ srcOut ≤ 300` for stills; minimum shot length 0.3 s; `speed ∈ [0.25, 4]` (video only); `fps` fixed at 30.
- Source audio clips require a video asset with `hasAudio`; music clips require an `audio` asset; `linkedShotId` must point to an existing shot and the linked clip matches its shot's `start/srcIn/srcOut/speed/pitch`; a source clip on a music-only asset or a music clip on a video asset is rejected. `project.music` no longer exists.
- Audio clips may overlap freely; shots may not overlap unless the incoming shot has a transition (overlap ≤ 0.6 s and only at a touching seam).
- Look ranges: exposure/contrast/saturation `−0.3…0.3`, warmth `−0.4…0.4`, vignette `0…0.5`.
- Text `x,y ∈ [0.08, 0.92]`; caption cues sorted and non-overlapping; both are clamped inside the timeline total (which itself includes them).
- `.cache/` files are always rebuildable; deleting the folder must never lose user data.
- App-level settings (last opened project, projects dir, preview quality) live in the OS app-data dir: `%APPDATA%/Pincer/config.json` (Win), `~/Library/Application Support/Pincer/` (mac), `~/.config/pincer/` (Linux).

### 5.2 Timing rules — one `layout()` for the whole app

`layout(project)` in `shared` is the **only** place this math exists; the timeline UI, the preview player, the export builder and the tests all consume it.

```
shotDur(i)      = (shot[i].srcOut − shot[i].srcIn) / shot[i].speed
shotEnd(i)      = shot[i].start + shotDur(i)                     // absolute; never derived from order
overlap(i)      = min(0.6, shotDur(i−1), shotDur(i))  when shot[i].transition != null and shot[i].start < shotEnd(i−1)
                = 0 otherwise                                    // a gap disables the transition
audioDur(k)     = (clip[k].srcOut − clip[k].srcIn) / clip[k].speed
audioEnd(k)     = clip[k].start + audioDur(k)
total           = max(0, shotEnd(·), audioEnd(·), text.end, caption cues.end)
```

- Shots and audio clips hold **absolute** starts. Trimming, deleting or moving one element never repacks or ripple-closes the others; the total shrinks only when no element occupies the tail.
- Gaps (leading, middle, trailing) are real timeline time: preview shows black, export renders black video + silence. A timeline may have zero shots (muted video only, audio-only, text-only or caption-only) and still be valid.
- Linked source audio mirrors its shot's `start/srcIn/srcOut/speed/pitch` while linked and moves with it; unlinking freezes it; deleting a shot removes its linked audio (deleting either linked element removes the group's shot/audio pair per the confirmed rule — unlink first to keep one).
- Transitions attach only to touching seams; a gap disables the transition (the incoming shot keeps `transition` data but `layout` gives it zero overlap and the builder ignores it). Transition duration is fixed at 0.6 s for now.
- Text/caption times are in absolute timeline seconds.

### 5.3 Export presets

| id | Title | Video | Audio | Container |
|---|---|---|---|---|
| `mp4-1080` | MP4 · 1080p | canvas-sized (16:9 → 1920×1080, 9:16 → 1080×1920, 1:1 → 1080×1080, 4:5 → 1080×1350), `libx264 -crf 19 -preset medium -pix_fmt yuv420p` | AAC 192k, 48 kHz | MP4 `+faststart` |
| `mp4-720` | MP4 · 720p | short side 720 (16:9 → 1280×720, 9:16 → 720×1280, 1:1 → 720×720, 4:5 → 720×900), `-crf 21` | AAC 160k | MP4 |
| `mp3` | Audio only · MP3 | — | `libmp3lame -b:a 192k` | MP3 |
| `gif` | GIF · 480 px wide | canvas at short side 480 (16:9 → 854×480, 9:16 → 480×854, 1:1 → 480×480, 4:5 → 480×600), `fps=12` + `palettegen/paletteuse` | — | GIF |

Size/time estimates: benchmark-tuned fallback factors (6 s 1280×720 fixture on this machine: 1080p 8.0 s, 720p 4.1 s, MP3 0.29 s, GIF 9.0 s, fast copy 0.16 s) plus a per-preset calibration sample saved in settings after each successful real export (fast/full matching, normalized by full-export effort).

### 5.4 ffmpeg builder rules (`shared/ffmpeg/command.ts`)

- **Inputs:** each video shot is `-ss srcIn -to srcOut -i <file>`; each still is `-loop 1 -framerate 30 -t <duration> -i <image>`; every audio clip gets its own trimmed audio input (`-ss srcIn -to srcOut -i`, sharing the asset file; skipped for GIF and for muted clips that contribute nothing); text/caption assets are helper files, not inputs.
- **Per-shot video chain:** `trim=start=0:end=<span>`, `setpts=PTS-STARTPTS`, speed (`setpts=(1/speed)*PTS`), `fps=30`, look (`eq`, `colorbalance`, `vignette`), `scale=W:H:force_original_aspect_ratio=increase`, `crop=W:H`, `setsar=1`, `format=yuv420p`. Stills skip speed and enter as a constant frame loop; default `fit: 'cover'` uses the same scale/crop chain, while `fit: 'contain'` uses `scale=W:H:force_original_aspect_ratio=decrease,pad=W:H:(ow-iw)/2:(oh-ih)/2:color=black` for Fit/letterbox.
- **Runs, transitions and gaps:** touching shots chain with `xfade=transition=…:duration=<overlapBefore>:offset=<placed.start>` when the incoming shot has a transition, otherwise `concat`; non-touching shots form separate runs. Gaps/trailing blanks are rendered as `color=c=black:s=WxH:r=30:d=<seconds>,setsar=1,format=yuv420p` segments; runs and gap segments are concatenated in timeline order into `[vcomp]`. Text/captions are drawn last; non-visual timelines use one black canvas of `total` seconds.
- **Audio clips:** each clip is `atrim=start=…:end=…,asetpts=PTS-STARTPTS`; pitch kept → `atempo` chain (0.25× = `atempo=0.5,atempo=0.5`, 4× = `atempo=2,atempo=2`), pitch off → `asetrate=48000×speed,aresample=48000`; `aresample=48000`, `aformat=channel_layouts=stereo`; source clips take `originalVolume` and per-clip `volume`, music clips take per-clip `volume`; muted clips are excluded (their span becomes silence); every clip is positioned with `adelay=<start ms>:all=1`, then `apad=whole_dur=<total>,atrim=start=0:end=<total>,asetpts=PTS-STARTPTS`. Linked source clips that touch through a transition are joined with `acrossfade=d=<overlap>:c1=tri:c2=tri` first; other source clips and music clips stay independent. With no audible clips the audio bus is `anullsrc=r=48000:cl=stereo`.
- **Mix:** source bus (`[voice]`) and music bus (`[music]`) are mixed with `amix=inputs=2:duration=first:normalize=0`; ducking → `[voice]asplit=2[voiceKeep][voiceSc]` + music through `sidechaincompress=threshold=0.02:ratio=8:attack=20:release=350[duck]` (music only, driven by unmuted source clips); no ducking → direct `amix`; normalize → `loudnorm=I=-14:TP=-1.5:LRA=11`; always ends with `alimiter=limit=0.95[aout]`.
- **Presets:** MP4 1080p crf 19 / AAC 192k, MP4 720p crf 21 / AAC 160k, `-movflags +faststart`; MP3 needs ≥1 unmuted audio clip (`libmp3lame -b:a 192k -ar 48000`, `-vn`); GIF needs a visual source (shot, still, text or caption) and drops audio.
- **Fast path (`fastEligible`):** only `mp4-1080`, 16:9 unchanged, contiguous touching video shots starting at 0, speed 1, no looks, no stills, no transitions, no text/captions, original volume 1, normalize off, and audio present only as one exact linked source clip per audio-bearing shot (volume 1, unmuted). Everything else re-encodes with reasons (`Still image`, `Timeline gap`, `Separate audio`, `Music track`, `Muted audio`, …). Concat demuxer (`file` + `inpoint`/`outpoint`) + `-c copy`; cuts snap to keyframes.
- **Return shape:** `{ presetId, outputName, fast, args, filterGraph, extraFiles: [{ name, content }] }`. The server writes `extraFiles` (concat.txt / title.txt / captions.ass) plus `font.ttf` into the job cwd, then spawns ffmpeg with `args`. *Under the hood* renders `toShellCommand(result)`.
- **Tests:** explicit assertions across schema/migration/layout/looks/frames/reasons/captions + command builder (fast path, full sample with linked audio + music + ducking, gap + still render, audio-only MP4, text-only/caption-only, MP3, GIF, speed/pitch, looks, text styles, shell quoting) + snapshots. `pnpm smoke:ffmpeg` runs the real args through ffmpeg on generated clips: full vertical 720 MP4 (look, speed, pitch-off, crossfade, Tape text, Box captions, music, ducking, loudnorm), fast copy, audio-less silence, GIF, MP3, gap + still 720p, audio-only MP4, text-only MP4.

### 5.5 Project store rules (`server/services/projectStore.ts`)

- Atomic write: `project.json.tmp` → `fs.rename`.
- `PUT` carries the client's `rev`; server rejects mismatches with `409` and returns the current doc (client reloads and toasts). `rev` increments server-side only.
- Autosave debounce **500 ms** on the web side; hard flush before export. Status bar shows `Saving… / Saved`.
- `DELETE` removes the project folder after confirmation; assets not referenced by any shot can be pruned with a "Clean up unused media" action (v1.1).

### 5.6 Media cache & asset rules (as built in M3)

- **Folders:** `<slug>-<shortid>/{project.json, media/, exports/, .cache/}`; cache files are `proxies/<assetId>.mp4`, `sprites/<assetId>.jpg`, `waveforms/<assetId>.json` (stored on the asset as `.cache/...` relative paths).
- **Uploads:** `multipart/form-data`, field `file`; streamed to `media/.upload-*.part`, capped at 20 GB (`maxUploadBytes`); empty → 400 `empty_file`; unreadable → 400 `unreadable_media` (temp deleted); duplicates renamed `clip-2.mp4`, `clip-3.mp4`; the original is copied into `media/`.
- **Kinds (ffprobe):** `video` (real video stream), `audio` (audio-only), `image` (still png/jpeg/webp/bmp/tiff, duration 0). Video assets start with `proxy` + `sprite` `pending` and `waveform: none`; audio assets start with `waveform` `pending`; images have all `none`. Jobs are enqueued on import for the applicable kinds.
- **Proxy:** fits inside 1280×1280 (`force_original_aspect_ratio=decrease`, even dims), H.264 CRF 24 `veryfast`, AAC 128k 48 kHz, `+faststart`, audio map optional (`0:a:0?`).
- **Sprite:** one JPEG row, `cols 10 × rows 1`, frame width 160 px; sample rate `(cols + 0.5) / duration` fps so the tile always completes; asset records `cols`/`rows`.
- **Waveform:** ffmpeg decodes to mono 8 kHz `f32le` on stdout; 400 bins, peak per bin normalised 0–1 (3 decimals), cached as JSON `{ "peaks": [...] }`.
- **Media queue (`services/mediaQueue.ts`):** serial (concurrency 1), dedupes by `(projectId, assetId, kind)`, a failed job never blocks the next; events `start/done/failed/cancelled` update asset state through `store.mutate` (so `rev` bumps; a mutator returning `false` skips the write). `DELETE asset` removes queued jobs, aborts the running one and waits for it to settle; builders delete `.part` temp files on abort/failure. Queue shuts down (cancels all) when the app closes.
- **Lazy rebuild:** `GET proxy|sprite|waveform` returns `202 { state: "building" }` when the artifact is missing or not `ready`, and re-enqueues the job (also after `failed`); states that don't apply to the asset kind (e.g. `proxy` on audio) → `404` `proxy_unavailable` / `sprite_unavailable` / `waveform_unavailable`.
- **Range:** single-range `bytes=` on `file` and `proxy` → `206` + `Content-Range` + exact `Content-Length` (clamped at EOF); unsatisfiable/malformed ranges → `416` JSON `{ "error": "range_not_satisfiable" }` with `Content-Range: bytes */<size>`. `Accept-Ranges: bytes` is always sent.
- **Reveal:** `POST /system/reveal` resolves `{ path }` inside `projectsDir` (`403 path_not_allowed` otherwise), `404 not_found` when the target is gone; Explorer/Finder/`xdg-open` failures are ignored.

---

## 6. Server design

### 6.1 API surface

All routes are prefixed `/api` and require `X-Pincer-Token` (see 6.3). Bodies JSON unless noted.
Errors are always JSON: `{ error: "<code>", message?: string }`, plus `issues` on validation errors and `project` on `409 rev_conflict`. Codes in use: `unauthorized`, `origin_not_allowed`, `host_not_allowed`, `not_found`, `project_not_found`, `invalid_body`, `invalid_name`, `invalid_id`, `invalid_project`, `id_mismatch`, `rev_conflict`, `path_not_allowed`, `asset_not_found`, `asset_in_use`, `no_file`, `empty_file`, `unreadable_media`, `file_too_large`, `proxy_unavailable`, `sprite_unavailable`, `waveform_unavailable`, `range_not_satisfiable`, `file_missing`, `waveform_unreadable`.

| Method | Route | Purpose | Notes |
|---|---|---|---|
| GET | `/health` | `{ ok, version, ffmpeg: { available, version }, ffprobe: { available } }` | Used by boot + diagnostics |
| GET | `/system` | `{ projectsDir, platform, canReveal, config }` | Effective projects dir + settings snapshot |
| PUT | `/system/settings` | `{ lastOpenedProjectId?, previewQuality? }` → `{ config }` | Atomic write to app-data `config.json`; `projectsDir` there is boot-only |
| GET | `/projects` | `{ projects: [{ id, name, folder, updatedAt, shotCount, duration }] }` | Directory scan, newest first; `folder` enables reveal + status path |
| POST | `/projects` | `{ name? }` → creates folder + `project.json` → Project | |
| GET | `/projects/:id` | Full project doc | |
| PUT | `/projects/:id` | `{ rev, project }` → `{ rev, updatedAt }` | 409 on rev mismatch |
| DELETE | `/projects/:id` | Remove project folder | |
| POST | `/projects/:id/assets` | `multipart/form-data` `file` → `201 { asset, rev }` | Streams to `media/.upload-*.part`; 400 `no_file`/`empty_file`/`unreadable_media`; 413 `file_too_large`; queues jobs |
| DELETE | `/projects/:id/assets/:assetId` | `{ ok: true, rev }`; only if no shot/music references it | 409 `asset_in_use`; cancels jobs, removes original + cache files |
| GET | `/projects/:id/assets/:assetId/file` | Original file, HTTP Range | For Full preview / images |
| GET | `/projects/:id/assets/:assetId/proxy` | Proxy MP4, HTTP Range | `202 { state: "building" }` while missing/building (lazy re-queue); 404 `proxy_unavailable` |
| GET | `/projects/:id/assets/:assetId/sprite` | Filmstrip sprite JPEG | `202` while building; 404 `sprite_unavailable` |
| GET | `/projects/:id/assets/:assetId/waveform` | `{ peaks: number[] }` (400 bins, 0–1) | `202` while building; 404 `waveform_unavailable` |
| POST | `/projects/:id/exports` | `{ presetId }` → `{ jobId }` | Requires saved doc; one export slot |
| GET | `/projects/:id/exports/:jobId` | Status snapshot (reconnect fallback) | |
| GET | `/projects/:id/exports/:jobId/events` | **SSE** progress/result stream | See event shapes below |
| POST | `/projects/:id/exports/:jobId/cancel` | SIGTERM → 2 s → SIGKILL (kill tree on Windows) | |
| POST | `/system/reveal` | `{ path }` → `{ ok: true }` opens file/folder in Explorer/Finder | 403 `path_not_allowed` outside `projectsDir`; 404 `not_found` if missing |

**SSE event shapes**

```jsonc
{ "type": "progress", "pct": 42, "frame": 410, "fps": 118.4, "speed": 3.95, "etaSeconds": 6.1, "outTime": 13.6 }
{ "type": "log", "line": "[libx264 @ 0x…] frame=  410 fps=118 …" }      // throttled, max 4/s
{ "type": "done", "file": "exports/untitled-cut.mp4", "sizeBytes": 38210443, "duration": 32.5 }
{ "type": "error", "message": "ffmpeg exited with code 1", "tail": "…last 40 stderr lines…" }
```

### 6.2 Job queue (`services/jobQueue.ts`, `ffmpeg.ts`)

- **Media queue (`services/mediaQueue.ts`, built in M3):** serial (concurrency 1), low priority — proxy, sprite, waveform. Jobs are identified by `(projectId, assetId, kind)`, dedupe while queued/running, and are re-derivable lazily on request; asset states in `project.json` are the source of truth.
- **Export slot:** one at a time; second request → `409` ("An export is already running").
- **Progress parsing:** spawn `ffmpeg` with `-progress pipe:1`; parse `frame=`, `fps=`, `out_time_us=`, `speed=`, `progress=continue|end`; keep the last 50 stderr lines in a ring buffer for errors.
- **Cancel:** `SIGTERM`, wait 2 s, `SIGKILL`; Windows: `taskkill /pid <pid> /T /F`. Delete partial output file.
- **Output naming:** `exports/<slug>.mp4`; if taken → `<slug>-2.mp4`, `<slug>-3.mp4`…

### 6.3 Security (`security.ts`)

- Bind **127.0.0.1 only**.
- **Per-launch token** (crypto random, kept in memory). In prod the browser is opened at `http://127.0.0.1:<port>/?token=…`; the SPA keeps it in memory and sends `X-Pincer-Token`. In dev the token is written to `.pincer-dev-token` and Vite injects it. Every `/api` route rejects missing/wrong tokens with `401`.
- Check `Host` and, when present, `Origin` against the local origin (blocks DNS-rebinding and cross-site calls).
- **Query token exceptions (M4):** `<img>`/`<video>` tags and `EventSource` cannot send headers, so `?token=` is also accepted on exactly two URL shapes: the export events stream and `GET`/`HEAD` of `/api/projects/:id/assets/:assetId/(file|proxy|sprite|waveform)`. Every write and every other route trusts only `x-pincer-token`.
- **Path confinement:** every file path from a request is resolved and must stay inside the project's own folder (or `projectsDir` for `/system/reveal`). No raw path joins from user strings.
- Uploads: streamed to a temp file, size-capped (config, default 20 GB), never loaded into memory. `spawn` always uses arg arrays — never `shell: true`.
- Media files are served with correct `Content-Type` and `Accept-Ranges`; no directory listing.

### 6.4 Bootstrap & ports

- **Prod (`pnpm start`):** server serves `web/dist`, binds `127.0.0.1` (5178 if free, else next free port), opens the default browser, prints the URL + token hint.
- **Dev (`pnpm dev`):** server on `5178` (`tsx watch`), Vite on `5173` with `/api` proxied.
- Single instance per projects dir: a second launch just opens the browser at the existing instance (lock file in app-data).

---

## 7. Web design

### 7.1 Architecture

- **Three Zustand stores**
  - `useProject` — the `Project` doc, `rev`, `saveState` (`saved | saving | error`), `past[] / future[]` (capped at 40), and every mutation action. All document edits go through actions; each action records a history snapshot with a label (same labels the prototype shows in History).
  - `useEditor` — `selection` (`shot | asset | audio | text | caption | null`), `inspectorTab`, `zoom` (`number | null`; `null` = default 24 px/s), `lookScope`, `exportOpen`, `previewQuality`, `popover`.
  - `useUi` — toasts + shortcuts modal.
- **Playback is not React state.** `lib/player.ts` exports a `PlayerController` (plain class) that owns two pooled `<video>` elements + one `<audio>` element, the master clock, and a tiny subscriber list. The playhead, timecode and caption swap are updated by direct DOM/ref writes from its tick. React re-renders only on structural changes (selection, doc edits, play/pause icon).
- **`lib/api.ts`** — typed fetch client generated by hand from the route table; throws `ApiError` with server message; `lib/sse.ts` wraps `EventSource`… note: `EventSource` can't send custom headers, so the token rides as `?token=…` on the SSE URL only (still checked against the same token; origin still enforced).
- **Autosave** — `useAutosave` subscribes to doc changes, debounces 500 ms, `PUT`s with `rev`; on `409` reloads the doc and shows "This project changed on disk — reloaded"; export button flushes the save first and waits for `saved`.

### 7.2 Prototype → React component map

| Prototype piece | React component(s) | Notes |
|---|---|---|
| `topbar` | `TopBar` | history popover, undo/redo, preview-cost chip, Export |
| `#library` | `Library`, `MediaCard` | real sprites/thumbnails; audio card waveform from peaks |
| viewer stage + frame + overlays | `Viewer` + `PlayerController` | canvas scenes are **deleted**; `<video>` pool + DOM overlays |
| `transport` | `Transport` | play, prev/next cut, timecode, draft/full, fullscreen |
| `#timeline` + `tlContent` | `Timeline/*` | geometry from shared `layout()`, not from ad-hoc math |
| `#inspector` tabs | `Inspector/*Tab` | one component per tab; text + captions are not tabbed |
| `#exportSheet` | `Export/*` | config · progress · done states as prototyped |
| popovers, toasts, shortcuts modal | `ui/*` | focus-trapped dialog, `Esc` closes, focus returns to trigger |

### 7.3 Preview engine (the one hard part)

- **Proxy lifecycle:** import → `proxy.pending` → job builds `720p long-side H.264/AAC faststart` (CRF 24, preset veryfast) → `proxy.ready`. Preview prefers the proxy; before it's ready, play the original if `canPlayType` accepts it, else show a "Preparing preview…" skeleton on the clip.
- **Playing a shot:** seek the pooled video to `srcIn + (t − start) * speed`, set `playbackRate = speed`, `preservesPitch = shot.pitch`. At a cut: preload the next shot's proxy in the idle pool, seek it, swap on the boundary (no gap if proxy is short-GOP).
- **Transitions:** during the last 0.6 s before a boundary with a transition, the incoming shot plays in the second pool element; crossfade via CSS opacity (fade / fade to black); slide/whip/zoom previews are approximated (translate/scale keyframes) — export is exact.
- **Look:** `cssFilter(look)` from `lib/look.ts` (same numbers as the shared table) on the video element + vignette overlay div; *Hold to compare* strips both.
- **Text & captions:** DOM overlays inside the frame, normalized coordinates, exactly the prototype's CSS (`data-style`), fonts self-hosted.
- **Music & ducking:** music `<audio>` at `music.volume`; shot audio comes from the video elements at `sound.originalVolume`. **Ducking in preview is an approximation** (music × 0.4 while a shot with audio is playing); the export uses real `sidechaincompress`. This gap is documented in the UI's Sound tab tooltip.
- **Draft / Full:** Draft = proxy always; Full = original file when the browser can decode it, else proxy.
- **Known parity gaps (v1):** transition animation style, ducking envelope, GIF palette — all flagged in a "Preview is approximate; export is exact" note in the export sheet.

### 7.4 Styling & tokens

- `styles/tokens.css` — the **Paper Studio** tokens from `DESIGN.md` §1 (`--board #E9E6DF`, `--panel #F7F5F0`, `--raised #FEFDFB`, `--raised-2 #EDEAE3`, `--line #DAD5CA`, `--line-strong #B3AC9E`, `--paper #1E1C19` ink, `--paper-dim #403C35`, `--mute #5C574E`, `--tape #2B4BDB` cobalt, `--tape-hi #1F3AC2`, `--tape-ink #FFFFFF`, washes `rgba(43,75,219,.13/.07)`, `--studio #111214`, `--danger #C8372B`, `--ok #1E8E5A`, light `--shadow`), radii, easing, `--tl-h`.
- `styles/base.css` — reset, `[hidden]`, focus-visible ring, scrollbars, range-input styling, range fill via `--p`.
- Component CSS Modules ported 1:1 from `styles.css` + `themes/paper-studio.css` — the locked theme is the merge of both. Light-chrome rules that must come with the tokens: viewer = panel gutter (`10px`) + framed dark monitor (`12px` radius, `1px #24252A` border, soft shadow); everything inside the stage stays light-on-dark (charcoal stage chips, dark empty-state card, overlay/caption scrims); raised-white slider knobs with a 1.5px cobalt ring (cobalt fill on hover); cobalt play button with white icon; segmented = `#E2DED5` bed + white active pill with inset ring/shadow; timeline bed `#E4E0D8` / heads `#EFECE5`, dark-alpha ticks and row rules; clip hairline `rgba(30,28,25,.28)`, selected = cobalt border + wash glow; speed badge solid cobalt + white text; text clip = cobalt wash `.22` + 3px left cobalt bar + 600 weight; caption/waveform cobalt waveform at `--wave-alpha: 1`; disabled icons `#A6A095` at full opacity; export cards white with `#CEC8BC` borders.
- The 3% grain overlay stays on chrome only.
- Fonts: `@fontsource-variable/onest` + `@fontsource-variable/geist-mono` (if a package isn't published for the variable cut, commit the woff2 files under `web/src/assets/fonts/`).
- Breakpoints as prototyped: ≤1180 tighter columns, <900 gate ("widen this window").

### 7.5 Keyboard & accessibility

- Same map as README: `Space S I O [ ] ← → \ Delete Ctrl/⌘Z Shift-Ctrl/⌘Z F ? Esc`; typing guard; shortcuts card `?`.
- Popovers/dialogs: focus trap, `Esc` to close, focus returns to trigger; `aria-expanded` on triggers; `role="dialog"` + labels.
- Clips, chips, text/caption/music blocks are focusable and operable with Enter/Space.
- Progress: `role="progressbar"` + `aria-valuenow`; toast region `aria-live="polite"`; caption overlay `aria-live="off"`.
- 2px cobalt focus ring, target sizes ≥ 30 px (38 px in sheets), disabled controls keep presence (`#A6A095`, full opacity), contrast values from DESIGN.md §7.

> Historical M4 snapshot — later milestones added history, playback, inspector, export, timeline v2 and Wave C interactions; see §7.7–§7.12 for the current contracts.

### 7.6 M4 as built (what exists in `web/` now)

- **Entry:** `main.tsx` imports self-hosted fonts (`@fontsource-variable/onest`, `@fontsource-variable/geist-mono`, families `'Onest Variable'` / `'Geist Mono Variable'`, added to the token stacks) and, in order, `styles/shell.css` (copy of the locked prototype `styles.css`), `styles/tokens.css` (Paper Studio tokens), `styles/paper-studio.css` (copy of the theme overrides), `styles/base.css`, `styles/app.css` (M4 additions). `web/index.html` no longer calls Google Fonts.
- **Libraries:** `zustand` (stores), no router (single-page state machine: boot → picker or editor).
- **`lib/`:** `api.ts` (typed client + `ApiError` carrying `{code, details}`; `saveProject` surfaces the 409 `project`; `mediaUrl()` appends `?token=` for `<img>`/`<svg>` media), `format.ts` (bytes/min:sec/dates/pretty paths/`joinDisplayPath`), `sync.ts` (`userContentFingerprint` ignoring rev/job fields, `mergeAssetJobs`, `hasPendingMedia`), `autosave.ts` (500 ms debounce; 409 → rebase if only job fields changed, adopt + toast on a real conflict), `projectActions.ts` (open/create/close/delete/reveal/import/removeAsset/refresh), `bootstrap.ts` (idempotent boot: system → projects → reopen `lastOpenedProjectId`).
- **`stores/`:** `project.ts` (doc, rev, folder, dirty, saveState, baseFp; `rename`, `addShot`, `removeShot` clamping text/captions, `setMusic`, `adoptServer`, `applySnapshot`), `editor.ts` (selection `shot|asset|music|text|caption|null`, inspector tab, zoom, upload state), `system.ts` (system info, config, project list), `ui.ts` (toasts).
- **Components:** `App` (boot/error/picker/editor + toasts + <900 px gate), `ProjectPicker` (new-project form, project cards with meta + inline delete confirm, show folder), `Editor` (autosave scheduling, 900 ms media polling while jobs pending, selection pruning, Escape deselect, beforeunload flush), `TopBar` + `ProjectMenu` (rename/save name, All projects, Show in folder, Delete with inline confirm; History/undo/redo/Export disabled with M5/M8 titles), `Library` + `MediaCard` + `Waveform` (import button + hidden input, drag/drop, uploads sequential, 2-col cards with real filmstrip sprite hover-scrub, audio waveform SVG from `/waveform` with retry-while-202, image thumbnail; “+” adds shot or music bed), `Viewer` (frame sized by ResizeObserver from canvas ratio, poster from the selected/first shot’s sprite with text/caption overlays at t=0, empty-state drop card, drag/drop import, ratio chip + compare disabled), `Transport` (disabled playback, real timecode total from `layout()`, Draft/Full segmented control persisted through `PUT /api/system/settings`), `Timeline` (`layout()` geometry, zoom 1–3 + Fit, ruler ticks, V1 shots with tiled sprite filmstrip + compact/label rules, A1 music block with live waveform, T1 text block, C1 captions row, static playhead at 0; `--tl-h` 232/272), `Inspector` (Project panel with editable name + canvas/on-disk readouts and reveal; shot tabs Trim/Speed/Look/Sound readouts + working Remove shot; asset panel with poster/waveform, sizes, job-state chips, add-to-cut, working Remove clip; music/text/caption summaries), `StatusBar` (Save pill Saved/Saving…/Couldn’t save + path, shot info, disabled Under the hood), `Toasts`, `Gate`, `icons`.
- **M4 behaviours worth keeping:** document edits create new objects → the `[dirty, project]` effect restarts the 500 ms timer; while assets are `pending`/`building` the doc is polled every 900 ms and job fields are merged without touching local edits (fingerprint compare against `baseFp`); import flushes pending saves first, uploads sequentially, then force-refreshes the doc; `beforeunload` flushes; closing/switching/deleting a project is blocked if the flush leaves unsaved changes.
- **Not wired yet (by milestone at the M4 snapshot):** real playback/transport (M6), timeline edits/history (now shipped in M5 — see §7.7), ratio switch/look/sound/text/caption editing + SRT/VTT (M7), export sheet + Under the hood + cost chip (M8). Disabled buttons carry honest `title` text.

### 7.7 M5 as built (timeline editing + history)

- **Shared pure rules (`shared/src/editing.ts`, exported from the barrel):** `trimShot`, `trimShotAt`, `splitShotAt` (speed-aware source cut), `reorderShot`, `setShotSpeed`, `setShotTransition`, `removeShotFromProject`, `clampOverlaysToCut`, `shotAtTime`. They clamp to source/duration and the 0.3 s minimum, keep shot 0 transition-free, and clamp text/caption overlays when the cut shortens. 9 invariant tests.
- **History in `stores/project.ts`:** `past` / `future` of `{ project, label, at }` capped at 40, `currentLabel`, `edit(mutate, label)` records only real content changes (`userContentFingerprint`), `undo`, `redo`, `canUndo`/`canRedo`, `historyItems`, `jumpToHistory(index)`. `load` and `adoptServer` reset history. **Gestures:** `beginGesture(label)` / `gestureEdit(mutate)` / `endGesture()` collapse a drag into one labelled undo entry and one autosave; a no-op gesture records nothing. Action methods (`trimShot`, `trimAt`, `splitAt`, `reorderShot`, `setSpeed`, `setPitch`, `setTransition`, `rename`, `removeShot`, music) all carry labels.
- **Timeline interactions at M5 (`components/Timeline.tsx`; superseded by §7.12):** playhead state in `stores/editor.ts` (`playheadSec`, `setPlayhead`); ruler is a focusable ARIA slider with pointer scrub; clips are native `<button>`s with tiled sprite filmstrips, speed/look badges, pointer trim handles (`.trim.left/.trim.right`) that run a store gesture, and drag reorder using shot-midpoint targets (`lib/timelineMath.ts`) with a drop indicator. Gap chips open `TransitionPicker` (None + 6 transitions, 0.6 s overlap). Split button reflects live `canSplit`. Music/text/caption blocks select the inspector. (The old 1–3 zoom/auto-fit model was replaced in Wave C.)
- **Playhead consumers:** `Transport` shows the playhead timecode and enables Prev/Next cut (`lib/editingCommands.ts` → `jumpCut`); `Viewer` resolves the active shot at the playhead from `shotAtTime()`, shows the nearest sprite frame via `sourceTime`, and gates text/captions by playhead time. Playback is still honestly marked M6.
- **History UI:** `TopBar` enables Undo/Redo with labelled titles and opens `HistoryPopover` (`Popover.tsx`) listing up to 40 states; clicking a state jumps to it. Current state marked, future states dimmed.
- **Inspector controls:** Trim tab Start here / End here (`I`/`O`), Split at playhead (`S`), Remove shot with Undo toast; Speed tab presets, gesture-backed Fine tune slider, Pitch checkbox. Look/Sound remain M7 placeholders with honest notes.
- **Shortcuts (`components/Editor.tsx` + `ShortcutsModal.tsx`):** `S` split, `I`/`O` trim selected shot at playhead, `[`/`]` previous/next cut (transition-aware start positions), `←`/`→` one frame at 30 fps, `Delete` remove selected shot, Ctrl/⌘Z undo, Shift+Ctrl/⌘Z or Ctrl Y redo, `?` shortcuts card, Escape closes/deselects. Typing in inputs is ignored; Space/`\`/F are listed as M6. `ProjectMenu` also opens the shortcuts card.
- **Verification at M5:** `pnpm check`, `pnpm build`, **249 tests / 28 files** (shared 137, server 98, web 14). Browser smoke on the prod build (isolated fixture): scrub, split via `S`, right-edge trim (one history entry), drag reorder (boardwalk to front), transition crossfade (total 4.5 → 3.9 s), 2× speed on third shot (→ 3.15 s), Ctrl+Z undo, history jump forward, Delete + Ctrl+Z, shortcuts dialog open/Escape, reload persistence all matched the server document after autosave.
- **Known deliberate limits:** preview is still a sprite poster (M6); music/text/caption placement, ratio switch and look/sound controls are M7; trim handles are subtle and the right handle of a clip shares its seam with the 22 px transition chip — the exposed top/bottom of the handle drags, or `I`/`O` trims from the keyboard.

### 7.8 M6 as built (preview player)

- **Pure model (`web/src/lib/playerMath.ts`, 7 tests):** `playbackFrameAt(project, t)` maps `layout()` to 1 active shot or an outgoing/incoming pair during a transition overlap with source times (speed applied); `musicPreviewVolume` computes the approximated ducking (music × 0.4 while any active shot has audio); `transitionVisual(id, progress)` returns opacity/transform/veil for all six transitions; `pickMediaKind(asset, quality, canPlayOriginal)` chooses Draft = proxy (original fallback while proxy builds), Full = original when decodable (proxy fallback). Tests cover overlap source times, speed, end clamp, ducking on outgoing audio, fadeblack/slide, proxy/full choices.
- **Controller (`web/src/lib/player.ts`):** framework-free `PlayerController` owns two pooled `<video>` slots (assigned by `shotIndex % 2`) and one `<audio>` element + rAF master clock (`time` advanced by capped frame delta, 30 fps clock semantics). `setProject/setQuality/setComparing/seek/play/pause/destroy`. Per tick `reconcile()` resolves the playback frame, ensures proxy/file URLs via `?token`, swaps slots at cuts, preloads the next shot into the idle slot within 1.1 s of a cut, syncs `currentTime`/`playbackRate`/`preservesPitch`/volume/drift tolerance, applies `lookCssFilter` + vignette variable, applies transition opacity/transform + black veil while playing both slots, updates the music element and pause state. Media errors force a proxy fallback when available; unavailable sources publish a preparing/unsupported status for the poster skeleton.
- **DOM time subscribers:** `subscribePlayerTime` lets `Timeline` move the playhead, `Transport` update timecode and `Viewer` update text/caption visibility/text with zero React state updates per frame. React only re-renders for play/pause, compare and structural state.
- **Playback helpers (`web/src/lib/playback.ts`):** `seekPlayhead` (pauses, updates store, seeks controller), `togglePlayback`, `startCompare`/`stopCompare`, `toggleFullscreen`, `playbackTime`. Timeline scrub, frame step, cut jumps and editor clamp all seek through this helper.
- **UI:** `Viewer` now renders two video slots + audio + poster fallback until active frame is ready, vignette/veil layers, live overlays, stage-foot source/approximation note; compare button holds original look/vignette by pointer or `\`; `Transport` has working play/pause (`Space`), timecode, previous/next cut, Draft/Full quality switch and fullscreen (`F`); `Editor` handles `Space`, `F`, `\` keydown/keyup plus blur cancel; Sound tab explains the fixed 40% preview dip; shortcuts card marks Space/`\`/F live.
- **Verification at M6 (#):** `pnpm check`, `pnpm build`, **256 tests / 29 files** (137 shared, 98 server, 21 web). Browser smoke on the isolated prod build with a 5.4 s two-shot fixture (Night + Vivid looks, crossfade, music, text, captions, ducking): proxy loaded (Range 206) and poster yielded; play advanced clock/video/music with music volume 0.24 under ducking and caption/text DOM timing; crossfade at 2.4–3.0 s showed both slots playing with incoming opacity 0.23 → 0.67, outgoing paused/hidden at the cut; 2× speed made timeline advance 0.64 s while source advanced ~1.28 s at `playbackRate 2`; Draft used proxy, Full used original `/file`; Night vignette 0.44 became 0 on hold-to-compare (pointer and `\`) and restored after; Space toggled play/pause; fullscreen entered/exited; pause cleared `data-playing`; reload preserved the 2× cut (total 03.90).
- **Known deliberate limits:** preview transitions/ducking are approximate (listed in the stage note; export is exact); look/sound/text/caption *controls* and ratio switch arrive in M7 (M6 previews the existing doc values); no frame-accurate browser seek caching beyond media element tolerance.

### 7.9 M7 as built (inspector wired + captions import)

- **Store actions (`stores/project.ts`, tested by `web/test/inspectorActions.test.ts`):** `setRatio` (validates `RATIO_IDS`, keeps `ratioChanged = ratio !== '16:9'`), look controls `setLookPreset` / `setLookValue` / `resetLook` (shot or all shots, schema-range clamping, `presetMatches` yields Custom on fine-tune), sound controls `setOriginalVolume` / `setMusicVolume` / `setDucking` / `setNormalize`, text `addText` / `setTextContent` / `setTextStyle` / `setTextSize` / `setTextColor` / `setTextPosition` / `removeText`, captions `importCaptions` (fits to cut) / `setCaptionStyle` / `setCaptionText` / `removeCaptionCue` / `clearCaptions`. All go through history labels.
- **Caption parser (`web/src/lib/captions.ts`, 5 tests in `web/test/captions.test.ts`):** `parseCaptionFile` handles SRT (multiline, tags stripped, CRLF), WebVTT (header, NOTE, identifiers, cue settings, `MM:SS.mmm`), BOM; `fitCuesToCut` sorts, clamps to the cut, drops outside/empty/zero cues and resolves overlaps.
- **UI wiring:**
  - **Ratio:** `Viewer` ratio chip is live and opens `RatioMenu` (four shapes + sizes); `ProjectInspector` has the `.ratio-grid` buttons; frame geometry and overlay font scale follow the new canvas immediately; status bar and player video cover fit update.
  - **Look tab:** preset strip rendered with current-shot sprite thumbnails filtered by `lookCssFilter`, Reset, This shot / All shots scope (`editor.lookScope`, resets when selection changes), five fine-tune sliders with drag gestures collapsed into one history entry, current look readout, compare hint.
  - **Sound tab + Music inspector:** live original-volume and music-volume sliders (gesture-aware), ducking and normalize checkboxes; preview music element volume reacts immediately (ducking ×0.4 approximation noted).
  - **Text:** Library "Add text" row creates an overlay at the playhead; inspector edits words (focus gesture), style, size, palette color, shows timing, removes with Undo toast. Overlay on the frame is draggable with a single "Moved text overlay" history entry and arrow-key nudging (Shift = 5%). Preview font size now uses `text.size × frameHeight / 720` and Tape forces white text, matching the export builder.
  - **Captions:** Library "Import captions" row (SRT/VTT hidden file input; "Generate captions" honestly disabled, v1.1) and Captions inspector with Import, four style tiles (Clean/Bold/Tape/Box previews), per-line editable inputs with remove button, Clear captions with Undo toast. Caption overlay previews the style and updates on the playback clock. Import clamps to cut; a 5-cue SRT imports cleanly.
- **Preview edit stability:** `PlayerController.setProject` only force-seeks on project switch, so text drag/overlay edits don't jitter playback.
- **Verification at M7 (#):** `pnpm check`, `pnpm build`, **267 tests / 31 files** (137 shared, 98 server, 32 web across 7 web test files). Browser smoke on the isolated prod fixture (2 shots at 2×, crossfade, 9:16 after ratio switch, Night/Vivid looks, music, text, captions): ratio chip and Project grid changed 16:9 → 9:16 → 4:5 → 9:16 and saved `ratioChanged: true`; look Golden hour on this shot, Cool on all shots, Exposure fine-tune to Custom with live filtered video; sound sliders and ducking toggled music volume 0.24 → 0.20 → 0.50 → 0.20 and saved; Add text → edited to "M7 words" → Tape → size 60 → color → dragged to x .629 / y .699 → saved; SRT import created 5 cues, Caption 1 edited, style Box, line 2 removed → 4 cues saved; history popover showed every labelled action; reload restored all values; visual check caught and fixed vertical-canvas text scaling/Tape color.
- **Known deliberate limits:** transition animation style, fixed 40% ducking and caption preview wrapping/sizing remain approximations vs. the export renderer (export is exact); speech-to-text is v1.1; text start/end timing handles are read-only (T1 block placement is M5 selection only); canvas ratio change re-frames preview instantly, export applies it in M8.

### 7.10 M8 as built (export & under the hood)

- **Bundled font:** `server/assets/fonts/onest-semibold.ttf` (static weight-600 instance derived with FontTools from the official OFL Fontsource Onest Latin variable source — true TTF glyf, 223 glyphs) + `OFL.txt`. `config.FONT_FILE` resolves it (override `PINCER_FONT_FILE`). The export service copies it into the job dir as `font.ttf` when `project.text` is set; `pnpm smoke:ffmpeg` now uses it, so **all 5 smoke exports pass** (`full-mp4`, `clean-fast`, `muted-silence`, `full-gif`, `full-mp3`).
- **Server (`services/exportService.ts`, `services/exportProgress.ts`, `routes/exports.ts`, `services/ffmpeg.ts`):**
  - **Single global slot:** `POST /api/projects/:id/exports { presetId }` (201 `{ jobId }`) checks a starting/active guard → **409 `export_running`** ("An export is already running"). Requires the saved project with ≥1 shot (`400 empty_project`), resolves preset by overriding `project.export.presetId` for the build, validates every referenced asset exists inside the project folder (`400 missing_media`), checks font presence when text is set.
  - **Build + staging:** `buildExportCommand` output is staged in `.cache/exports/<jobId>/` (stale dirs cleared when slot idle): `extraFiles` written, `concat.txt` file paths rewritten to absolute project media paths for the fast path, asset-relative args rewritten to absolute inputs, `font.ttf` copied for text, staged output then **atomically renamed** into `exports/<slug>[-N].<ext>` (unique naming never overwrites). Job dir and any partial are removed on completion/failure/cancel.
  - **Runner:** `runBinary` now supports `onStderrLine`; ffmpeg runs with args (no shell), `-progress pipe:1` stdout feeds `createExportProgressParser`. **Video (`mp4`/`gif`): progress uses monotonic `frame ÷ output fps` (30 / 12)** because ffmpeg on this filter graph emits an inconsistent first `out_time` and `N/A` mid-export blocks; **audio (`mp3`): `out_time`**. `out_time_us/out_time_ms/out_time`, `fps`, `speed`, `N/A` handling, 100% clamp. Stderr log lines stream throttled to **≤4/s**; last 50 lines kept for error tail (last 40 in SSE `error`).
  - **Events / reconnect:** SSE `GET /exports/:jobId/events` (query `?token=` allowed by the existing rule) writes `data: {type:progress|log|done|error|cancelled}`; subscribe immediately replays the current snapshot (done/error/cancelled or latest progress); keepalive `: ping` at 15 s; terminal events end the stream. `GET /exports/:jobId` returns a status snapshot; `POST .../cancel` aborts the process tree (Windows `taskkill /T /F`, else SIGKILL), deletes the partial output, returns `{ ok, state }`. App `onClose` cancels active export + media queue.
  - **Tests (server):** `exportProgress.test.ts` (4), `exportService.test.ts` (7 real-ffmpeg: 3-shot 720p MP4 with look/Tape text/Box captions/music and ffprobe 1280×720, unique `-2/-3` naming, slot conflict + cancel cleanup, empty/unknown errors, fast stream-copy stays at 320×180, MP3/GIF), `exportsRoutes.test.ts` (validation/404s). Real service tests run on system ffmpeg.
- **Web (`lib/exportMath.ts`, `components/Export/{ExportSheet,ExportConfig,ExportProgress,ExportDone}.tsx`, `components/HoodPopover.tsx`, `stores/project.ts`, `stores/editor.ts`, `lib/api.ts`):**
  - `stores/project.setExportPreset` persists format picks through history (`Export format: …`); `stores/editor.exportOpen` controls the sheet. Top bar gets the live cost chip and **Export** button (`sheet-open` state); `Ctrl/⌘E` opens, `Esc` closes; close/Escape while running cancels and toasts “Export canceled — nothing was written”.
  - **Sheet (locked CSS):** format cards with estimated size, fast eligible row or re-encoding reasons list, trims-only hint, summary (`Length`, `Canvas`, `Time estimate`, `File size`). **Fast exports show `Source size · stream copy` rather than the selected canvas**, because stream copy keeps source resolution (browser fixture: source 640×360, correctly labeled; done meta “Source resolution”). Config disables cards while starting; first card focused on open.
  - **Start:** flushes autosave and refuses if still dirty; POST start, opens `EventSource` on the SSE URL (token query); handles progress/log/done/error/cancelled, reconnect by status snapshot + resubscribe (600 ms). Progress view shows animated bar/percentage (real, monotonic), frames `frame / totalFrames`, speed, ETA, output resolution, Show/Hide log (up to 160 stderr lines) and Cancel. Error view shows message + tail + Back to options/Try again.
  - **Done:** real filename, full display path, real size (`fmtBytes`), duration, output label; **Show in folder** calls `/api/system/reveal` on `<folder>/exports/<file>` (selects the file); **Done** closes. No fake Open-file button.
  - **Under the hood:** status-bar button (disabled empty) opens a 680 px popover (`max-width: min(680px, 100vw - 16px)` override of the base 420 cap) showing `toShellCommand(buildExportCommand(project))` with Copy command (clipboard + fallback) and the honesty note; refreshes with the doc.
  - **Estimates:** `exportMath.ts` exports `exportResolution()` (true `frameSize` per ratio/preset, MP3 label, GIF 12 fps label), `exportSizeMb()` (static prototype factor), `exportEstimate()` (fast path `total×0.12+1.2`; otherwise prototype effort formula using encode reasons and per-preset time factor), `formatEstimateSeconds()`; tests in `web/test/exportMath.test.ts` (4 incl. store preset). **Deliberate limit:** estimates use fixed prototype factors, not yet calibrated from the last real export; UI labels them approximate.
- **Verification at M8 (#):** `pnpm check`, `pnpm build`, **283 tests / 35 files** (137 shared, 98 server, 48 web; 11/16/8 test files), `pnpm smoke:ffmpeg` **5/5 pass**. Browser (isolated prod fixture, persisted 9:16/text/captions/look/music): Under the hood showed the 12-line real command, 680 px wide, Copy toast; export sheet listed all re-encode reasons and 4 format cards; picking MP4 720p updated summary 720×1280/cost 4 s and saved `export.presetId`; real export finished with `m6-smoke.mp4` (**702 KB**, ffprobe h264 720×1280 + aac, 3.90 s), done path + Show in folder; unique naming verified through -4; second 1080p export `-2`; **cancel test** observed monotonic 0→9% frame 11 speed 0.82× ETA 4 s, clicked Cancel export → config + toast, exports stayed at four files, `.cache/exports` empty; trim-only fixture showed fast row, source-size canvas, exported in **0.15 s** (`fast-fixture.mp4`, ffprobe 640×360, 1.21 s), second fast export labeled `Source resolution`; `Ctrl+E` opened and `Esc` closed sheet. Progress bug found/fixed from raw stdout (`frame=9/out_time=3.85`, `N/A` mid blocks).

### 7.11 M9 as built (hardening + Playwright e2e)

- **E2E harness (`scripts/e2e.mjs`, `scripts/playwright.config.mjs`, `scripts/e2e/`):** `pnpm e2e` builds the prod web app, generates 3 fixture files with real ffmpeg (`sample-a.mp4` 3 s, `sample-b.mp4` 2 s, `music.m4a` 4 s), starts `server/src/index.ts --prod --no-open` on isolated `PINCER_PROJECTS_DIR` / APPDATA / XDG config and port 5191, launches the installed Chrome/Edge via Playwright (`@playwright/test` devDependency, no browser download, `E2E_BROWSER_PATH` override), then kills the process tree and removes temp dirs. `E2E_GREP` filters specs through config (no shell-quoted regex). Specs (JS, linted by Biome; serial, 1 worker, 1440×900):
  1. `01-empty-errors`: empty picker copy, disabled Export/Under-the-hood + empty Viewer on an empty project, missing-media start error toast (`400`), then a corrupt source failing inside ffmpeg → error view with message, non-empty stderr tail, Back to options / Try again, back to config; only the expected HTTP 400 console entry tolerated.
  2. `02-happy`: create project in UI → import 2 videos + music → add shots/music → Look Warm film → drag right trim → Add text + Tape → Export 1080p → done path + ffprobe assert (h264 1920×1080 + aac, duration within 0.15 s of doc total) → Done/picker/reopen persists clips, music, text, look dot, doc.
  3. `03-fast`: trim-only project shows fast row / `Source size · stream copy` / Fast export, done meta `Source resolution`; ffprobe confirms 640×360 source kept (not 1920×1080) and duration/copy matches.
  4. `04-cancel`: 5 shots + look → 15 s 1080p export → Cancel export while progress is visible → config + toast, no files in `exports/`.
  5. `05-a11y`: selected format radio receives focus; Arrow keys move selection/focus through 1080p→720p→mp3→720p; Esc closes and returns focus to `#export-trigger`; Under-the-hood opens, focuses inside, Esc closes and returns focus to `.hood-btn`; in-page audit finds no unnamed interactive controls, duplicate IDs, unlabeled inputs or missing `img alt`; one `<main>`, Export aside labeled.
  6. `06-perf`: API-seeds a 100-shot project (real media file copied, docs via PUT); project open → editor ready budget <1500 ms, 5× project GET median <300 ms; drag first clip across ≥42 pointer steps while sampling rAF (**138.9 fps** measured, ≥50 asserted), clip order changes, 1 autosave PUT within ~1 s; playback wait then 600 ms shows zero editor/timeline/viewer React renders (test-only `window.__pincerPerf` counters via `lib/perf.ts`); no console errors.
- **Bugs the e2e pass caught and fixed:**
  - **Viewer player never started for a brand-new project:** the controller effect ran once while there were 0 shots (no `<video>` refs) and never re-ran after adding the first clip. Effect now keys on shot presence, so preview and playback start immediately.
  - **Popover focus return:** passive cleanup ran after focus fell to `<body>`; Popover now keeps `onClose` in a ref, depends only on `anchor`, and always returns focus to a connected anchor.
  - **Dense timeline clips couldn’t be dragged:** fixed-width trim grips and invisible transition “+” chips covered tiny 100-clip blocks. Trim grips are now `22%` width (max 12 px, min 2 px) and gap chips scale with neighboring clip density, so the center stays draggable at fit while zoom still gives comfortable grips.
  - **Autosave rejected after add-text on a trimmed cut:** `addText` rounded `end` up to 3 decimals, overshooting the fractional total by ~0.0005 s; end is now floored and clamped, with a Vitest regression for a 6.8095 s cut.
- **Accessibility/error hardening:** `ErrorBoundary` recovery screen for interface errors with Reload; `<main class="workspace">` landmark; Export format cards in a labeled `radiogroup` with roving `tabIndex` and Arrow/Home/End selection + focus; selected-card focus on open; Done/Error action focus; focus return to the Export trigger on close/cancel/Esc; error-state body is `role="alert"`; Under-the-hood focus return; boot/picker error copy remains announced.
- **Docs/tests:** Vitest **284 tests / 35 files** (new `inspectorActions` fractional-text test); Playwright **6 specs**; `pnpm e2e` runs in ~31 s on this machine after a ~2 s build. `test-results/` + `playwright-report/` ignored. Deliberate limits: e2e uses installed branded Chrome/Edge (not a downloaded Playwright Chromium) and real-time FPS budgets are machine-dependent (asserted at ≥50, measured ~139 headless here).


### 7.12 Waves B + C as built (timeline v2 + unified interactions, v0.3.0)

- **Schema + layout v2:** `Shot.start` is absolute; `audioClips[]` holds `{ id, assetId, role: 'source' | 'music', start, srcIn, srcOut, speed, pitch, volume, muted, linkedShotId }`; `project.music` is gone; v1 projects are migrated on read (`shared/src/migrate.ts`, `safeParseProject`). `layout()` is pure absolute geometry (`total = max end` across shots, audio clips, text, captions; no implicit packing/ripple), and transitions exist only between touching shots. Stills default to 4 s (max 300 s), images are cover-cropped; linked source audio mirrors its shot and is removed with it; linked audio itself cannot be deleted until **Unlink audio** (v0.3.1).
- **Editing + export:** shared helpers cover `addShotToProject`, `addMusicClipToProject`, `addSourceAudioClipToProject`, `trimAudioClip`, `moveShotTo`, `moveAudioClipTo`, `unlinkAudio`, `muteAudioClip`, `setAudioClipVolume`, `moveTextTo`, `trimText`, `moveCaptionCue`, `trimCaptionCue`, and the existing shot/split/speed/pitch helpers. `buildExportCommand` builds per-clip audio chains with `adelay`/`apad`/mix/ducking/loudnorm/limiter, black `color` gap segments, `-loop 1 -t` still inputs, MP3 audio-only output, and black-canvas rendering for non-visual timelines. The fast path is narrowed to contiguous touching 16:9 mp4-1080 video shots starting at 0 with untouched speed/look/audio/normalize (reasons include `Still image(s)`, `Timeline gap`, `Separate audio`, `Music track`, `Muted audio`). Preview uses pooled video + image slots and per-clip `<audio>` voices, with black frame + silence in gaps and `hasContent` gating everywhere.
- **Timeline zoom/scroll:** `editor.zoom: number | null`; `null` = stable **24 px/s**. Explicit slider 4–240, −/×1.3/+ buttons and **Fit** (`(viewWidth − 24) / total`), lane width `max(total × px + 80, viewWidth)`, horizontal scroll; project switch resets to default. Editing never auto-rescales; `data-pps`/`data-total` are set on `.timeline` for tests. (The old Fit-by-default 1–3 zoom is gone.)
- **Unified timeline gestures:** 5 px pointer threshold on shots, audio clips, text blocks and caption cues; `.tl-move-ghost` + `.tl-drag-tip` timecode tooltip; snap candidates include every other edge, playhead and 0, with a 7 px magnet then 0.1 s grid; drop commits one labelled history action; **Esc**/pointercancel cancels; edge auto-scroll; grab/grabbing cursor + `touch-action: none`; linked audio has no independent trim handles until Unlink. Trim handles for video/stills (both edges, stills up to 300 s)/unlinked audio/text/captions run inside one labelled gesture. `Shift+←/→` nudges the selected clip/audio/text by 0.1 s (`Alt` = 1 s), documented in `ShortcutsModal`. Still clips retain the look dot even when compact.
- **Media → timeline drag/drop (`web/src/lib/mediaDrag.ts`):** pointer drag from a library row (excluding `+`) after 6 px, with a floating thumbnail/name/planned-duration chip; Timeline resolves the lane under the pointer, snaps the drop time, shows a valid or `.invalid` ghost (collision = no marker + no change), auto-scrolls near edges, and commits `addShotAt`/`addAudioAt` (one history entry + toast; video drops create linked source audio; audio-lane drops accept audio and video-with-audio as unlinked source clips; stills use the 4 s default). Esc cancels without mutation. `Viewer` overlay visibility comparisons use a 1 ms epsilon so ruler-seek + Add text never hides a freshly added overlay by rounding. Server atomic JSON writes (`server/src/fsAtomic.ts`) retry transient Windows replace locks and `handleJobEvent` now reports non-404 failures instead of swallowing them.
- **Verification:** `pnpm check` clean; **298 Vitest tests / 38 files** (shared editing/migration/layout/snapshots, server assets/exports/reveal, web stores/history/gestures/timeline math/player/export); **8/8 Playwright specs** (~1–2 min; new `08-wave-c` covers drag/drop validity, Esc, unified drag/trim, snapping, unlink-follow, single undo, zoom overflow + wheel + Fit; perf measured 52 ms editor ready, 6.2 ms GET median, 144.3 fps 100-clip drag, 1 autosave PUT; 07 timeline v2 passes; full suite exit 0 in 2.4 min); **8/8 real-ffmpeg smoke**; local desktop installer `desktop/release/Pincer-Setup-0.3.0.exe` (175.1 MB, 183,608,828 bytes) + `SHA256SUMS.txt` built on this machine and `pnpm desktop:smoke` verified 1920×1080 H.264 + AAC, 2.00 s, 1,132,937 bytes with bundled ffmpeg/ffprobe.



### 7.13 v0.3.1 patch as built (delete coverage + media scaling)

- **Linked audio rule:** `removeAudioClipFromProject` refuses linked clips (`linkedShotId !== null`); `removeAudioClip` returns `boolean` and records no history on refusal. Shot removal still calls `removeShotFromProject` and cascades its linked audio. Inspector hides **Remove audio clip** for linked clips (only **Unlink audio** remains); unlinked/music clips keep Remove + Undo toast.
- **Delete key:** `deleteSelected()` in `web/src/lib/editingCommands.ts` dispatches by selection: `shot` → existing remove flow (cascade + Undo), unlinked/music `audio` → remove clip + Undo, linked `audio` → blocked with “Unlink this audio first…” toast (no mutation, selection kept), `text` → remove overlay + Undo. Captions remain intentionally deferred because `Selection` carries no cue index. `Editor.tsx` calls `deleteSelected()` on Delete and prevents default when handled; `ShortcutsModal` copy is “Remove selected shot, audio clip or text”.
- **Unified media geometry:** `mediaTrackGeometry({assetDuration, srcIn, srcOut, speed, pxPerSec})` (`web/src/lib/timelineMath.ts`) returns `sourceScale = pxPerSec / speed`, `trackWidth = assetDuration × sourceScale`, `trackOffset = srcIn × sourceScale`, `visibleWidth = (srcOut − srcIn) × sourceScale`. Video sprites use `backgroundSize: trackWidth px 100%`, `backgroundPosition: -trackOffset px 50%`, `backgroundRepeat: no-repeat` (replacing the old fixed `auto 100%` tiling). Audio waveforms render in `.music-wave-window` (`overflow: hidden`) with a full-source `.music-wave-track` at `left: -trackOffset`, `width: trackWidth`. Zoom changes `pxPerSec` → both stretch/squish; right trim changes only `srcOut` → clip narrows, track fixed, end crops; left trim changes `srcIn` → offset shifts, start crops. Audio labels use the same `<92 px` compact rule as video clips.
- **Desktop smoke isolation:** `desktop/src/main.ts` honours `PINCER_USER_DATA_DIR` (sets Electron `userData`/`sessionData` before `requestSingleInstanceLock`); `desktop-smoke.mjs` points it at its temp profile so smoke can run while an installed Pincer is open.
- **Verification:** `pnpm check` clean; **301 Vitest tests / 38 files**; **9/9 Playwright tests across 8 specs** (1.5 min; new second test in `08-wave-c.spec.mjs` covers linked-audio block, shot cascade + single Undo, unlinked audio/music/text Delete, zoom scaling and trim crop geometry for video + audio; perf 62 ms editor ready, 11.2 ms GET median, 143.0 fps 100-clip drag, 1 autosave PUT); **8/8 smoke:ffmpeg**; local `desktop/release/Pincer-Setup-0.3.1.exe` (175.1 MB, 183,609,095 bytes) built and `pnpm desktop:smoke` passed (1920×1080 H.264 + AAC, 2.00 s, 1,132,937 bytes, bundled binaries).


### 7.14 Post-v0.3.1 polish shipped in v0.4.0 (caption Delete, Fit, Close gap, calibration)

- **Caption-cue Delete:** `Selection` caption is `{ kind: 'caption'; cueIndex: number }`. Timeline highlights/selects only that cue (drag/trim/click use the index); Inspector row focus selects it and row removal clears/adjusts selection; stale indexes prune in `Editor`; `deleteSelected` removes the cue via `removeCaptionCue` with one labelled Undo entry; `importCaptionFile` selects cue 0. Shortcut copy: “Remove selected shot, audio, text or caption”.
- **Per-image Fit/letterbox:** `Shot.fit?: 'cover' | 'contain'` (optional; default cover, rejected on video shots). Shared `setShotFit` (still-only, no-op guard) + store action; Inspector Trim → Picture fit segmented buttons **Fill · crop** / **Fit · letterbox**; `PlayerController` image `objectFit` switches with the shot; Timeline still background uses `contain` + black when fitted; builder emits `force_original_aspect_ratio=decrease,pad=...color=black`; smoke adds `fit-letterbox-mp4` (9/9).
- **Close gap:** shared `gapBeforeShot` / `closeGapBeforeShot` (+ store action, 'Closed gap' history). Timeline `.gap-close` buttons sit in leading/middle visual gaps (`data-gap-close`). Closing shifts that shot and all later shots left by the gap, syncs linked audio, and pulls unlinked audio/text/caption cues anchored at/after that shot left too; clips inside/spanning the gap stay. A caption crossing the gap is refused (`blockedBy: 'caption'`) with a toast; validation failure restores the whole snapshot. Caption-cue selection stays index-based, not stable IDs.
- **Export estimate calibration:** shared `ExportCalibrationSample`/`ExportCalibration`/`exportEffortFactor`; settings gains server-written `exportCalibration` (validated samples per preset); export service measures wall time/size on success (`onExportDone`), app normalizes by duration + full effort and persists; `exportEstimate`/`exportSizeMb` use a matching fast/full sample when present else benchmark-tuned fallbacks (`TIME_FACTORS` 1.05/0.53/0.04/1.07, fast `0.03×total + 0.15`, size factors 0.73/0.39/0.021/0.82); `ExportSheet` refreshes `/api/system` when done; TopBar/cards/sheet pass calibration; footer copy says estimates tune from the last real export. 6 s 720p benchmark: 1080p 8.01 s / 5.01 MB, 720p 4.05 s / 2.67 MB, MP3 0.29 s / 0.15 MB, GIF 8.96 s / 5.66 MB, fast copy 0.16 s / 5.82 MB.
- **Verification:** `pnpm check` clean; **313 Vitest tests / 39 files** at the polish stage; `pnpm e2e` **10/10 tests across 9 specs** (~1.6 min; perf 64 ms editor ready, 7.2 ms GET median, 144.0 fps 100-clip drag, 1 autosave PUT; `02-happy` asserts calibration via `/api/system`; new `09-followups` covers caption Delete, Close gap ripple/Undo, Fit preview/art/toggle); **9/9 real-ffmpeg smoke**. Shipped in v0.4.0 with the packaging work in §7.15.


### 7.15 v0.4.0 as built (portable exe + Linux AppImage/deb + docs/plans)

- **Windows portable (`desktop/electron-builder.yml`, `desktop/src/paths.ts`, `desktop/src/main.ts`):** `win.target` now builds both `nsis` (assisted installer, unchanged artifact `Pincer-Setup-${version}.exe`) and `portable` (`Pincer-Portable-${version}.exe`). At startup, `PORTABLE_EXECUTABLE_DIR` (set by electron-builder's portable launcher) resolves `resolvePortableLayout()` → `PincerData/{AppData, config.json, Projects}` beside the exe. `main.ts` sets Electron `userData`/`sessionData` to `PincerData/AppData` **before** `requestSingleInstanceLock`, passes `settingsFile: PincerData/config.json` and `defaultProjectsDir: PincerData/Projects` to `createApp`; the server resolver gains a lowest-priority `fallback` (explicit > env > settings > fallback > `~/Pincer`), so change-project-folder still works and portable does not force a `PINCER_PROJECTS_DIR` env var. `PINCER_USER_DATA_DIR` still wins for smoke isolation and disables portable mode. If the folder beside the exe is unwritable, portable setup fails cleanly and normal paths are used. Installer data (`~/Pincer`, `%APPDATA%\Pincer`) and its single-instance lock are untouched — portable and installed can run side by side. Help → About names the portable data folder in portable mode. Unit coverage: `desktop/test/paths.test.ts` portable layout + `server/test/settings.test.ts` fallback precedence.
- **Portable standalone smoke (`scripts/desktop-smoke.mjs --portable`):** copies the portable exe into a clean temp folder, launches it normally (real NSIS portable wrapper, not `win-unpacked`) with `--remote-debugging-port` + `--no-sandbox`, and attaches via Playwright `chromium.connectOverCDP` after polling `/json/list` (Playwright `_electron.launch` cannot attach through the NSIS stub — it timed out waiting for the inspector). The same UI flow runs (create → import → text → 1080p export → bundled-ffprobe check); assertions confirm export under `PincerData/Projects`, config at `PincerData/config.json` and Electron data under `PincerData/AppData`, then close and confirm the port is gone; record written to `desktop/release/desktop-smoke-portable.json`. `pnpm desktop:build` emits `SHA256SUMS.txt` with both Windows artifacts.
- **Linux packages:** `desktop/electron-builder.yml` adds `linux.target: [AppImage, deb]` (x64), `icon: build/icon-512x512.png` (512×512 rendered from the 256 brand icon), `category: AudioVideo`, `executableName: pincer`, `maintainer: Radin Ravankhah <radin1383rvn@gmail.com>`, description, `syncDesktopName: true` + `desktopName: "pincer.desktop"` in `desktop/package.json` (fixes Electron app_id/WM_CLASS warning), and `artifactName: Pincer-${version}-linux-x64.${ext}` (literal `x64`: `${arch}` expands to `x86_64` for AppImage). `scripts/fetch-ffmpeg-linux.mjs` downloads/extracts/caches pinned FFmpeg `9.1-58-gdc3fa0e87b-linux64-gpl` from FFmpeg-Builds autobuild `2026-12-24-14-01` (SHA-256 `7c59…df35`), copies archive `LICENSE.txt`, writes source info, chmod 755; handles Windows GNU tar via relative paths + explicit `xz.exe`. `scripts/desktop-build.mjs` is platform-aware (`--linux`; stages `ffmpeg[.exe]`/`ffprobe[.exe]`, checks MZ/ELF magic, runs Linux binaries' `-version` only on a Linux host, emits `SHA256SUMS-linux.txt`). electron-builder cannot build Linux targets from this Windows host (AppImage packaging looked for a Darwin `mksquashfs`); Linux packages are built on the Ubuntu CI job.
- **CI (`.github/workflows/desktop-release.yml`):** two jobs. `windows-x64` builds Setup + Portable, runs `desktop:smoke` and `desktop:smoke:portable`, uploads all artifacts/checksum/records, attaches Setup + Portable + `SHA256SUMS.txt` on tags. `linux-x64` (`ubuntu-latest`) caches the Linux FFmpeg archive, installs `xvfb` + `libarchive-tools`, runs `pnpm desktop:build:linux`, checks the AppImage is executable and `dpkg-deb --info/--contents` lists metadata + bundled `resources/bin/{ffmpeg,ffprobe}` + font, runs `xvfb-run -a pnpm desktop:smoke`, uploads artifacts, and attaches AppImage + deb + `SHA256SUMS-linux.txt` on tags. Both jobs verify `v*` tag equals `desktop/package.json`.
- **Plans + decisions:** `docs/plans/README.md` indexes three parked plans — `auto-update.md` (electron-updater + GitHub Releases, public releases-only repo recommended because the source repo is private, PAT secret in CI, no token in app, unsigned caveats, portable excluded), `macos-build.md` (CI macOS runner, platform FFmpeg, Gatekeeper unsigned reality), `v1.1-product-backlog.md` (parked product features). Code signing is explicitly dropped (not a prerequisite); v1.1 is not started.
- **Version/release:** all packages + `shared/src/version.ts` + health test bumped to **0.4.0**; local `pnpm desktop:build` produces `Pincer-Setup-0.4.0.exe` + `Pincer-Portable-0.4.0.exe` + two-line `SHA256SUMS.txt`; local `pnpm desktop:smoke` and `pnpm desktop:smoke:portable` both pass; release notes in `docs/RELEASE_NOTES_v0.4.0.md`; pushed `main` + tag `v0.4.0` with Windows and Linux assets from the two CI jobs.


---

## 8. Milestones

Each milestone ends with: `pnpm check && pnpm test` green, a short demo note, and one commit (or a small PR-style series). Sizes are effort hints, not calendar promises.

| # | Milestone | Size | Deliverables | Done when |
|---|---|---|---|---|
| **M0** ✅ | Repo scaffold & tooling | S | Move prototype (Paper Studio `index.html` + variant entries, `styles.css`, `themes/`, `scenes.js`, `app.js`) → `prototype/`; pnpm workspace (`web`, `server`, `shared`); tsconfig base; Biome; Vitest; scripts (`dev`, `build`, `start`, `check`, `test`, `smoke:ffmpeg`, `e2e`); placeholder web shell using `tokens.css` (Paper Studio tokens); `.gitignore`; `.npmrc` (fetch timeouts) | **✅ done** — `pnpm dev` boots Vite + Fastify with a token-checked `/api/health`; `pnpm check` green |
| **M1** ✅ | Shared core | M | Zod schemas, `layout()`, look/transition/preset tables, `buildExportCommand()`, fast path, time helpers; tests incl. snapshots + edge cases | **✅ done** — 5 snapshots + explicit cases pass (128 Vitest tests total); `pnpm smoke:ffmpeg` passes on system ffmpeg 9.0.2; server + web both import `@pincer/shared` |
| **M2** ✅ | Server foundation | M | config/paths, security (token, origin, confinement), project store (atomic, rev, 409), projects CRUD, health/system, settings file, static serving | **✅ done** — route tests with temp dirs cover create/list/get/put(rev conflict)/delete, system settings, confined reveal; global `/api` guard + SSE-query token rule; 57 server tests green |
| **M3** ✅ | Assets & media services | M | multipart streaming import, ffprobe, asset CRUD, proxy/sprite/waveform builders, serial job queue, range serving, cancel; ffmpeg-generated test fixtures | **✅ done** — import of a generated 1080p clip reaches `ready` for proxy + sprite (audio reaches `ready` for waveform); Range/416 verified; mid-build delete cancels jobs and leaves no partial files; real-HTTP prod smoke green. Open: bundle ffmpeg/ffprobe + Onest font (see §0) |
| **M4** ✅ | Web shell & project lifecycle | M | App shell from tokens (TopBar/Library/Viewer/Timeline/Inspector/StatusBar), project picker + first-run, create/open/rename, library with real sprites + waveform, timeline renders from `layout()`, autosave + save pill, selection + inspector skeleton | **✅ done** — reload restores the last project; a name edit autosaves ~0.56 s after the last keystroke (500 ms debounce); a stale-rev save shows “This project changed on disk — reloaded” and adopts the server doc; picker create/open/delete, import (real sprites + waveform), add-to-cut (shot/music), asset remove incl. `asset_in_use`, shot remove, Draft/Full setting persistence all verified in the browser on the prod build. Extras beyond the shell: library “+” adds a shot / music bed, inspector remove-shot & remove-clip, timeline hover-scrub filmstrip, zoom/fit |
| **M5** ✅ | Timeline editing + history | L | Trim handles, reorder drag, split, ripple delete, speed, zoom/fit, ruler, playhead scrub, music/text/caption blocks, transition chips + picker; undo/redo + history popover; hotkeys part 1 | **✅ done** — 249 tests / 28 files; shared editing invariants + web history/gesture/action/pointer tests; browser-verified: scrub + `S` split, one-entry trim gesture, drag reorder, crossfade overlay changing total via `layout()`, 2× speed, Ctrl+Z undo, history jump, Delete + undo, shortcuts card, reload persistence; saved doc matched after each step. Playback/compare remain M6; block placement/look/sound remain M7 |
| **M6** ✅ | Preview player | L | `PlayerController`: pooled video playback, proxy use, cut swaps, transitions (2-pool), look CSS + vignette, text/caption overlays, music + approximated ducking, hold-to-compare, draft/full, transport, frame-step, cut-jump | **✅ done** — 256 tests / 29 files (pure frame/transition/ducking/media-pick + web history/action tests); browser-verified on isolated prod fixture: 2 videos + music play, poster yields, crossfade uses both slots (incoming opacity 0.23→0.67), 2× source at playbackRate 2, Draft proxy vs Full original, hold-to-compare strips/restores look + vignette by pointer and `\`, captions/text follow the clock, Space play/pause, fullscreen enter/exit, reload preserves cut. Preview approximation is labeled; controls remain M7 |
| **M7** ✅ | Inspector wired + captions import | M | Trim/Speed/Look/Sound/Text/Captions/Project panels; text drag on frame; SRT/VTT import → cues; caption style tiles; ratio switch | **✅ done** — 267 tests / 31 files; browser-verified on isolated prod fixture: ratio chip/grid switch (saved ratioChanged), look presets + scope + fine-tune with live filter, sound sliders/checkboxes with live music volume, Add/edit/style/size/color/drag text, 5-cue SRT import → edit/style/remove cues, history labels, reload persistence; vertical text scaling/Tape color parity with export fixed |
| **M8** ✅ | Export & under the hood | M | Export sheet states; estimates; fast path + hint; job start via API; SSE progress/cancel/log; done state with real file + reveal; command popover from shared builder | **✅ done** — 283 tests / 35 files; real 3-shot MP4 720×1280 verified by ffprobe, MP3/GIF, unique names, cancel removed partial; fast copy stays source 640×360 in 0.15 s browser / 320×180 service test; all 5 ffmpeg smoke cases pass with bundled Onest TTF; browser-verified export sheet, SSE progress, cancel, Under the hood + copy. Estimates use static prototype factors (calibration is a known follow-up) |
| **M9** ✅ | Hardening & polish | M | Playwright smoke (import → trim → look → text → export → ffprobe assert); empty/error states; a11y pass; performance pass; README run docs; final DESIGN.md sync | **✅ done** — `pnpm e2e` **6/6 green in 31 s** on Windows (system Chrome, isolated project dir/auth): 01 empty/missing-media/corrupt-export errors, 02 create+import+trim+look+text+export 1080p+ffprobe+reopen, 03 fast copy source resolution, 04 cancel writes nothing, 05 keyboard/focus/a11y audit, 06 100-clip drag **138.9 fps**, editor ready **45 ms**, project GET median **25.9 ms**, **1** autosave PUT, **zero** editor/timeline/viewer renders on playhead ticks; no console errors on happy path. Unit suite 284 tests / 35 files |
| **v0.3.0** ✅ | Timeline v2 + Wave C interactions release | L | Schema/layout v2 migration; stills, gaps, linked source audio + music clips; gap-aware preview/export + narrowed fast path; zoom/scroll model; unified drag/trim gestures for shots/audio/text/captions; media→timeline drag/drop; docs + local installer + CI release | **✅ done** — **298 tests / 38 files**, **8/8 e2e**, **8/8 smoke:ffmpeg**, local `Pincer-Setup-0.3.0.exe` built + `desktop:smoke` OK; see §7.12 for contracts, `docs/FEEDBACK.md` Wave C notes, `docs/RELEASE_NOTES_v0.3.0.md` |
| **v0.3.1** ✅ | Delete coverage + media zoom/trim patch | S | Selection-aware Delete for audio/text; linked-audio removal guard + Inspector link UI; unified video/audio track geometry; compact audio labels; isolated desktop smoke profile | **✅ done** — **301 tests / 38 files**, **9/9 e2e tests**, **8/8 smoke**, local `Pincer-Setup-0.3.1.exe` built + `desktop:smoke` OK; notes in `docs/RELEASE_NOTES_v0.3.1.md` |
| **post-v0.3.1** | Caption Delete + still Fit + Close gap + estimate calibration | S–M | Cue-indexed caption selection + Undo; optional shot fit cover/contain with pad export; gap-close rules + timeline buttons; export measurement persisted in settings + calibrated estimator/fallbacks | **✅ shipped in v0.4.0** — **313 tests / 39 files** at that stage, **10/10 e2e tests (9 specs)**, **9/9 smoke**; see §7.14 |
| **v0.4.0** ✅ | Windows portable + Linux AppImage/deb + docs/plans release | M | `portable` target with self-contained `PincerData`; Linux AppImage + deb with pinned static FFmpeg; portable smoke via CDP; Linux Xvfb CI job; auto-update/macOS/v1.1 plan files; code signing dropped | **✅ done** — **314 tests / 39 files**, **10/10 e2e**, **9/9 smoke**, local `Pincer-Setup-0.4.0.exe` + `Pincer-Portable-0.4.0.exe` built and both desktop smokes pass; Linux packages built + smoked in Ubuntu CI; notes in `docs/RELEASE_NOTES_v0.4.0.md` |

**Ordering note:** M0–M9 are complete and v0.4.0 ships the latest editor polish + Windows portable + Linux packages. Remaining work is parked in `docs/plans/` (auto-update, macOS, v1.1 product backlog); code signing is dropped.

---

## 9. Testing & quality gates

- **Unit (Vitest):** `layout()` edge cases (transition overlap chain, single shot, speed extremes); command-builder snapshots (8+ scenarios); look tables; `cssFilter` ↔ ffmpeg param parity table; progress-parser fixtures; path-confinement helper.
- **Server integration (Vitest + real ffmpeg):** routes against a temp `projectsDir`; fixtures generated on the fly with `ffmpeg -f lavfi -i testsrc2=… -f lavfi -i sine=…` (no binary media committed); proxy/sprite/waveform/export jobs; 409 rev conflict; 401/403 security cases; cancel.
- **E2E (Playwright, Chromium):** one smoke path — create project → import fixture → trim → look → add text → export 1080p → assert the file with ffprobe (duration within 0.15 s, video + audio streams present) → reopen project and confirm it persisted. Plus a fast-path export and a cancel case.
- **Performance budgets:** editor interactive < 1.5 s after load; project load < 300 ms; playhead tick causes zero React commits; 100 clips + drag ≥ 50 fps; no autosave write more than twice a second.
- **Gates:** `pnpm check` (Biome + `tsc -b`) and `pnpm test` must pass at every milestone; `pnpm e2e` at M9+. Current suite: **314 Vitest tests / 39 files** (shared core, server stores/routes/ffmpeg/assets/exports/reveal/settings, web history/gesture/action/pointer/timeline math/player/parser/inspector/export/calibration/delete commands, desktop paths/portable layout) plus **9 Playwright specs / 10 tests** in `scripts/e2e/` (`pnpm e2e`). `pnpm e2e` builds, generates ffmpeg fixtures, starts an isolated production server, launches installed Chrome/Edge (`E2E_BROWSER_PATH` override), and tears down. Packaged desktop gates: `pnpm desktop:smoke` (unpacked app) and `pnpm desktop:smoke:portable` (clean-folder portable exe + `PincerData` isolation); Linux CI additionally builds AppImage/deb and runs the smoke under `xvfb-run`.

---

## 10. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Preview differs from export (transitions, ducking) | Trust | Shared builder is the only source of truth; parity gaps listed in UI; parity checked by e2e export + ffprobe; optional server-rendered "final preview" in v1.1 |
| Browser can't decode imported codec (HEVC, ProRes) | Can't preview | Proxy pipeline normalizes to H.264/AAC; before proxy is ready, show skeleton; import message explains |
| xfade + acrossfade frame/timing drift | A/V sync | One `layout()`; builder normalizes fps/size/pix_fmt before chaining; export verified with ffprobe in tests |
| Large uploads / disk pressure | Crashes, full disk | Streamed multipart to disk, size cap, free-space check before export, never buffer in RAM |
| Localhost API abused by another web page | Security | Token + Host/Origin checks + 127.0.0.1 + path confinement |
| Port already in use | App won't start | Pick next free port; single-instance lock re-opens existing instance |
| Windows quirks (paths, kill tree, open folder) | Dev friction | `path`/`fileURLToPath` everywhere, arg arrays not shell strings, `taskkill /T /F`, test on Windows first (dev machine is Windows) |
| ffmpeg binary missing / licensing | Can't export / legal | Pinned `ffmpeg-static`; `FFMPEG_PATH` override; health check surfaces version; NOTICE file + GPL note before distribution |
| Timeline UI slows at many clips | "Feels cheap" | Imperative playhead/timecode DOM updates (zero React renders on ticks), CSS transforms; dense clips get adaptive trim grips/gap chips; M9 e2e budgets: 100-clip drag 138.9 fps, editor ready 45 ms, 1 autosave PUT |
| Autosave races (two tabs, slow writes) | Lost edits | Server `rev` + 409 + reload toast; flush before export; atomic writes |
| Scope creep (Whisper, multi-track) | Never ships | Explicit non-goals (section 2); v1.1 backlog (section 11) |

---

## 11. v1.1 backlog (parked)

The detailed v1.1 product backlog is parked in [`docs/plans/v1.1-product-backlog.md`](plans/v1.1-product-backlog.md) and is intentionally **not** started.

Summary of candidates: Generate captions (local `whisper.cpp` sidecar), hardware encoding, transition duration picker (0.3 / 0.6 / 1.0 s), audio fades/per-shot volume/waveform scrub preview, server-rendered transition preview, Ken Burns stills, look presets + LUT import, LAN review link, desktop maintenance (auto-update in [`auto-update.md`](plans/auto-update.md), macOS build in [`macos-build.md`](plans/macos-build.md), crash logs), Tauri experiment. No commitments or dates.

---

## 12. Your checklist

- [ ] **#1 Captions:** v1 imports/edits SRT/VTT; Whisper *Generate captions* waits for v1.1 — OK?
- [ ] **#2 Fast export:** trim-only stream copy allowed with the keyframe-snap hint — OK?
- [ ] **#3 Projects folder:** `~/Pincer/<slug>-<shortid>/` — OK?
- [ ] **#4 Import:** files are copied into `project/media/` in v1 (reference-in-place comes with the desktop wrapper) — OK?
- [ ] **#5 Backend:** Fastify + pnpm workspaces — OK?
- [ ] **#6 Prototype files:** move to `prototype/` at M0 — OK?
- [ ] **#7 Milestones:** M0–M9 order is fine (or interleave M4 earlier?) — OK?
- [ ] **#8 Anything missing from the v1 scope, or anything in it you want cut?**

When these are settled, say **"begin"** and I'll start at M0.


---

## 13. Desktop delivery — Electron (v0.2)

- **Shape:** new `desktop/` workspace (`@pincer/desktop`). Electron main bundles to `dist/main.cjs`; `desktop/src/server-entry.ts` bundles Fastify/shared to `dist/server.cjs` and runs in-process. Packaged resources (`resources/`): `web/`, `bin/ffmpeg.exe`, `bin/ffprobe.exe`, `assets/fonts/onest-semibold.ttf` + OFL, `licenses/` (FFmpeg GPL text + source info). App asar holds only main/server bundles + package.json.
- **Runtime:** single-instance lock; ephemeral loopback port + random 32-byte token; `FFMPEG_PATH`/`FFPROBE_PATH`/`PINCER_FONT_FILE` set before loading server; BrowserWindow 1440×900 (min 960×640), `contextIsolation`, `nodeIntegration: false`, `sandbox: true`, no packaged DevTools; navigation/window-open restricted to loopback with external http(s) links sent to the default browser; pre-quit closes Fastify (`exports.shutdown()` + `queue.shutdown()`), cancels exports, exits.
- **Data:** installed/desktop shares `~/Pincer` projects and `%APPDATA%\Pincer\config.json` (Windows) / `~/.config/pincer/config.json` (Linux) with source runs (no migration). Windows portable mode keeps Electron userData/sessionData, `config.json` and default projects under `PincerData/` beside the exe; `PINCER_USER_DATA_DIR` isolates smoke runs.
- **Build (`pnpm desktop:build`):** Windows target on Windows x64 (also buildable on Linux via `--linux` / `pnpm desktop:build:linux`). Runs web build → esbuild CJS bundles → fetch/copy pinned FFmpeg (Windows: 9.1 essentials from gyan.dev, SHA-256 `b9bbbb3a…`, env override `PINCER_FFMPEG_WIN_EXE`/`PINCER_FFPROBE_WIN_EXE`; Linux: static 9.1 GPL from FFmpeg-Builds autobuild-2026-12-24-14-01, SHA-256 `7c59de20…`, env override `PINCER_FFMPEG_LINUX_EXE`/`PINCER_FFPROBE_LINUX_EXE`, cached in `desktop/vendor/`) → stage resources → electron-builder. Windows targets: NSIS assisted installer (`oneClick: false`, `allowToChangeInstallationDirectory`, per-user default + elevation for protected folders) + `portable`, giving `Pincer-Setup-<version>.exe`, `Pincer-Portable-<version>.exe` and `SHA256SUMS.txt`. Linux targets: `AppImage` + `deb` x64, giving `Pincer-<version>-linux-x64.AppImage`, `Pincer-<version>-linux-x64.deb` and `SHA256SUMS-linux.txt`. `--dir` builds the unpacked app for smoke. Electron-builder cannot package Linux targets from this Windows checkout (AppImage tooling resolves a Darwin `mksquashfs`), so Linux packages build on Ubuntu CI.
- **CI:** `.github/workflows/desktop-release.yml` has `windows-x64` (`windows-latest`) and `linux-x64` (`ubuntu-latest`), Node 22, pnpm 12. Both verify `v*` tag == package version, cache their FFmpeg archive, build and smoke (Linux under `xvfb-run` after installing `xvfb` + `libarchive-tools`, plus `dpkg-deb` checks for bundled ffmpeg/ffprobe/font). Manual dispatch uploads workflow artifacts; `v*` tags attach Setup + Portable + `SHA256SUMS.txt` (Windows) and AppImage + deb + `SHA256SUMS-linux.txt` (Linux) to the GitHub Release.
- **Versioning:** v0.2.0 adds the desktop app; v0.2.1 (Wave A) adds the library redesign, reveal fixes and assisted installer; **v0.3.0 (Waves B + C)** adds Timeline v2 and unified timeline/media interactions; **v0.3.1** patches Delete-key coverage, linked-audio deletion policy, unified media zoom/trim scaling and isolated desktop smoke; **v0.4.0** adds caption-cue Delete, per-image Fit/letterbox, Close gap, export-estimate calibration, Windows portable exe and Linux AppImage/deb. Bump root/shared/server/web/desktop packages and `APP_VERSION`; v0.1.0 remains the initial source milestone release.
- **v0.2.1 (Wave A):** media library v2 (288 px rail, sticky header with search + type filters, independently scrolling grouped compact rows, pinned Text & captions), Show in folder fixed (server-resolved project reveal, Windows `/select,"<path>"`, Electron native shell reveal, real errors), NSIS directory page, local-build-first release process; preview in `docs/mockups/library-v2.png`.
- **Verification:** unit tests cover packaged vs staging path resolution, portable layout, server projects-dir fallback precedence and free-port allocation; `pnpm desktop:build` / `desktop:smoke` / `desktop:smoke:portable` checklist in `docs/DESKTOP.md`. Source/CLI gates unchanged (`pnpm check`, `pnpm test`, `pnpm build`, `pnpm e2e`, `pnpm smoke:ffmpeg`).
- **Not shipped / parked:** code signing is dropped; auto-update, macOS build and the v1.1 product backlog are parked in `docs/plans/`; macOS/Linux auto-update, ARM builds, Snap/Flatpak are not planned yet.
- **v0.3.0 (Waves B + C):** includes the Timeline v2 + Wave C interaction release; local `Pincer-Setup-0.3.0.exe` built + packaged smoke verified, CI tag workflow produces release assets, notes in `docs/RELEASE_NOTES_v0.3.0.md`.
- **v0.3.1 (patch):** Delete key removes unlinked audio/music and text, blocks linked audio until unlinked (shot delete cascades linked audio); video sprites and audio waveforms share `mediaTrackGeometry()` so both scale with zoom and crop on trim; desktop smoke uses `PINCER_USER_DATA_DIR`; local `Pincer-Setup-0.3.1.exe` built + smoked; notes in `docs/RELEASE_NOTES_v0.3.1.md`.
- **v0.4.0:** ships the post-v0.3.1 polish + Windows portable + Linux AppImage/deb; local Setup & Portable built/smoked on Windows, Linux artifacts built/smoked in Ubuntu CI, plans added under `docs/plans/`; **314 tests / 39 files**, 10 e2e tests / 9 specs, 9 smoke cases; notes in `docs/RELEASE_NOTES_v0.4.0.md`.
