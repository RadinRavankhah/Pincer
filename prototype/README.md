# Roughcut — Paper Studio (design prototype)

A clickable design prototype for a **local, beginner-friendly video cutter built on ffmpeg**.
No accounts, no cloud, no timeline anxiety. A project is just a folder; the footage is the only colour on screen; one cobalt accent marks the thing you're doing.

This repo is the **design prototype**: real HTML/CSS/JS, no build step, no dependencies.
> Moved to `prototype/` in M0. This folder is the locked clickable design reference; the real app lives in `../web`, `../server`, `../shared` (see the root README). Nothing here is imported by the build.


> **Build phase:** stack chosen — React + TS + Vite (web) · Node + TS + Fastify (local server) · pnpm workspace. **Theme locked: Paper Studio** (see `DESIGN.md`). The full scaffold spec, data contracts, API surface and milestone plan are in **[../docs/BUILD_PLAN.md](../docs/BUILD_PLAN.md)** — waiting for your go-ahead; no app code written yet.

```
open index.html
```

That's it — double-click the file or drag it into Chrome, Edge or Firefox. (Google Fonts loads Onest + Geist Mono; offline it falls back to your system face.)

**Locked theme — Paper Studio.** `index.html` is warm paper chrome + ink type + one cobalt accent, with the footage in a dark neutral monitor (`styles.css` + `themes/paper-studio.css`). `index-paper-studio.html` is the same entry, kept as an alias.

**Archived variants** — same prototype, different palettes; kept for reference, not part of the design spec:

- `index-warm.html` — original warm *Quiet Cutting Room* (graphite + tape amber)
- `index-blue-hour.html` — ink navy + sea glass
- `index-pine.html` — deep forest + cream + clay (sage-cream waveform)

---

## What's clickable

| Area | Try this |
|---|---|
| **Media shelf** | Press `+` on a thumbnail to append that shot to the cut |
| **Timeline** | Click a clip to select · drag its **edges** to trim · drag the clip **body** to reorder |
| **Cut boundaries** | Hover a cut → `+` → pick a transition (Crossfade, Fade to black, Slide, Whip, Zoom) |
| **Playhead** | Click or drag on the ruler · `[` `]` jump cut to cut |
| **Split** | `S` or the Split button splits the shot under the playhead in two |
| **Look** | Click a preset thumbnail · drag Fine-tune sliders · toggle *This shot / All shots* · hold `\` (or the button) to compare with the original |
| **Speed** | Presets or slider — the cut and timeline re-time immediately |
| **Sound** | Original volume, music volume, *Lower music under voices*, *Match loudness* |
| **Text** | *Add text* → drag the words on the frame → restyle (Clean / Bold / Tape / Box), resize, recolour |
| **Captions** | *Generate captions* → five lines land on C1 → click a line to edit text; pick a caption style |
| **Canvas** | `16:9` chip → 9:16, 1:1, 4:5; every shot re-frames |
| **Export** | Presets + real size/time estimates · fast path when the cut is trims only · live progress + log · done state |
| **Under the hood** | The status-bar pill opens the exact `ffmpeg` command generated from your current edit — with Copy |
| **History** | Every edit is a snapshot. Undo/redo, or jump back to any state from the History popover |
| **First run** | Project menu → *New empty project* to see the drop-zone empty state |

### Keyboard

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `S` | Split at playhead |
| `I` / `O` | Trim start / end at the playhead |
| `[` / `]` | Previous / next cut |
| `←` / `→` | Step one frame |
| `\` (hold) | Compare with the original |
| `Delete` | Remove selected shot |
| `Ctrl/⌘ Z` · `Shift Ctrl/⌘ Z` | Undo / redo |
| `F` | Fullscreen viewer |
| `?` | Shortcut card |
| `Esc` | Close whatever is open |

---

## What is real and what is simulated

Being honest about the prototype line:

- **Real:** layout, interactions, selection, trim math, split, reorder, ripple delete, undo/redo history, look grading (CSS filters), speed re-timing, aspect-ratio re-framing, text drag/style, caption flow, timeline zoom/fit, keyboard map, ffmpeg command generation.
- **Synthetic:** the three sample clips (`coastline.mp4`, `boardwalk.mov`, `rooftop-dusk.mp4`) are drawn live on a `<canvas>` in `scenes.js` — the viewer labels them *"Sample clip · synthetic footage"* (hidden on an empty project). They stand in for real media so the prototype can play, scrub and grade with nothing but this folder.
- **Simulated:** export progress (runs ~4 s), the log lines, file sizes and time estimates. *Open file*, *Show in folder*, *Import* and drag-drop show honest "prototype" toasts.
- **Not in this repo yet:** the local server, real ffmpeg execution, real file I/O, local speech-to-text. Those are the build phase.

## Files

```
index.html               default entry — Paper Studio (base styles.css + themes/paper-studio.css)
index-paper-studio.html  alias of index.html (same content)
index-warm.html          archived variant — warm "Quiet Cutting Room"
index-blue-hour.html     archived variant — Blue Hour
index-pine.html          archived variant — Pine
styles.css               base tokens + every component
themes/paper-studio.css  LOCKED theme override (loaded after styles.css)
themes/blue-hour.css     archived variant override
themes/pine.css          archived variant override
scenes.js                three hand-drawn canvas scenes = synthetic sample footage
app.js                   state, rendering, interactions, ffmpeg command builder
DESIGN.md                Paper Studio design system: tokens, type, layout, components, motion, a11y
../docs/BUILD_PLAN.md       build plan + scaffold spec for the real app (waiting for go-ahead)
../docs/prototype.png       default hero (Paper Studio)
../docs/paper-studio.png    Paper Studio hero
../docs/pine.png            Pine variant hero
../docs/blue-hour.png       Blue Hour variant hero
```

Prototype files move into `prototype/` when build milestone M0 runs.

## Design direction in one breath

**Theme — "Paper Studio":** warm paper chrome, ink type, one cobalt accent, and a dark neutral monitor for the footage; 1px hairlines, 3% chrome grain, shadows only on floating layers.
**Type:** Onest for everything people say; Geist Mono only for timecode, numbers and the command peek.
**UX bet:** beginners don't need fewer features, they need fewer decisions. Five verbs — Cut, Look, Sound, Words, Export — with everything undoable (so there are zero "Are you sure?" dialogs) and an optional look under the hood.

See [../DESIGN.md](DESIGN.md) for the full token sheet and rules.
