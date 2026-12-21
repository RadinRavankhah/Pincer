# Roughcut

A local, beginner-friendly video cutter built on ffmpeg — no accounts, no cloud, no timeline anxiety.
**Design locked: Paper Studio** — warm paper chrome, ink type, one cobalt accent, and the footage sitting in a dark neutral monitor.

This repo is in the build phase: **M0–M3 are done** — scaffold, shared core, server foundation, and assets/media services (upload → probe → proxy/sprite/waveform → range serving). The real editor UI arrives in M4.

## Quickstart

Needs **Node ≥ 22**, **pnpm 12**, and **ffmpeg + ffprobe** on PATH (override with `FFMPEG_PATH` / `FFPROBE_PATH`). Importing clips and building proxies/sprites/waveforms call the system binaries today; bundling ffmpeg/ffprobe and the Onest font is an open follow-up (see Status).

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
| `pnpm test` | Vitest: 224 tests — shared core (schema, layout, looks, command builder + snapshots) and server (stores, routes, security, ffmpeg runner, real-ffmpeg builders + asset pipeline with generated fixtures) |
| `pnpm smoke:ffmpeg` | runs the builder's exact args through real system ffmpeg on generated clips (5 cases; full-mp4/full-gif need a font file in the job dir — open item) |
| `pnpm e2e` | placeholder until M9 |

## Repo map

```
shared/     @roughcut/shared — Zod Project schema, layout() timing, look/transition/export tables,
            frame sizes, ffmpeg command builder + fast path, reasons, caption ASS, naming/time helpers
server/     @roughcut/server — Fastify 5 local API: health, system/settings/reveal, projects CRUD with rev checks,
            multipart asset import, ffprobe, serial media queue, proxy/sprite/waveform builders, Range streaming
web/        @roughcut/web — React 19 + Vite 7 placeholder shell on Paper Studio tokens (editor in M4)
prototype/  locked clickable design prototype (open prototype/index.html) + archived theme variants
docs/       BUILD_PLAN.md (contract + milestones), hero screenshots
scripts/    dev launcher, real-ffmpeg smoke test, e2e placeholder
DESIGN.md   Paper Studio design system (tokens, type, layout, components, motion, a11y)
```

The build contract, data shapes, API surface and milestone plan are in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).
The design system is in [DESIGN.md](DESIGN.md). The design reference itself is [prototype/index.html](prototype/index.html).

## Ground rules already enforced

- **127.0.0.1 only.** Every `/api/*` request needs the per-launch token (`x-roughcut-token`); foreign `Origin` and `Host` headers get a 403.
- **Dev token:** stable across restarts, stored in `.roughcut-dev-token` (gitignored); the Vite proxy injects it. **Prod token:** random per launch; `pnpm start` opens `http://127.0.0.1:<port>/?token=…`.
- **Timing truth:** `layout()` is the only place shot timing and transition overlaps live (`total = Σdur − Σoverlaps`).
- **Command truth:** `buildExportCommand()` returns `{ presetId, outputName, fast, args, filterGraph, extraFiles }`. The job dir must receive `extraFiles` before spawn — and `font.ttf` (bundled Onest SemiBold in M3) whenever `project.text` is set (drawtext uses `fontfile=font.ttf` + `textfile=title.txt` + `expansion=none`, no inline escaping, no fontconfig).
- **Fast path:** trim-only cuts (16:9, MP4 1080p, no music, original volume 100%, no normalize, speed 1, no looks/transitions/text/captions) stream-copy through the concat demuxer — source resolution stays as-is and cuts snap to the nearest keyframe.

## Status

- ✅ **M0** scaffold & tooling — pnpm workspace (`shared`, `server`, `web`), TS 5.9, Biome 2, Vitest 4, Vite 7, placeholder web shell on Paper Studio tokens, prototype moved to `prototype/`
- ✅ **M1** shared core — schema + invariants, layout, looks (`lookCssFilter` parity), transitions, frames, exports, reasons, fast path, full builder, caption ASS; 128 Vitest tests incl. 5 snapshots
- ✅ **M2** server foundation — settings store (atomic app-data config), project store (folders as projects, atomic writes, server-side `rev`, 409 with current doc), `/api/projects` CRUD, `/api/system` + settings + confined reveal, global token/Origin/Host guard, JSON error codes, static serving in prod
- ✅ **M3** assets & media services — multipart streaming import (20 GB cap, unique names, temp cleanup), ffprobe classification (video/audio/image), serial media job queue (dedupe, cancel, shutdown), proxy builder (1280 box H.264/AAC), 10-frame filmstrip sprite, 400-bin waveform, lazy re-queue with `202 { state: "building" }`, Range/206/416 streaming, asset delete guarded by `asset_in_use`; verified by real-ffmpeg route tests and a real-HTTP prod smoke (upload 1080p → proxy+sprite ready, waveform peaks, Range checks)
- ⬜ **M4** web shell & lifecycle · **M5** timeline + history · **M6** preview player · **M7** inspector + captions import · **M8** export + under the hood · **M9** hardening

**Open items carried forward:** bundle `ffmpeg`/`ffprobe` binaries + Onest TTF (exports need `font.ttf`); `pnpm smoke:ffmpeg` full-mp4/full-gif fail on Windows until the job dir has a font file (pass/fail cases listed in BUILD_PLAN §0).

Progress is tracked in the tables at the top of [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).
