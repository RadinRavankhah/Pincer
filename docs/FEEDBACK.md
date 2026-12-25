# Pincer feedback — capture & solution plan

**Captured:** 2026-12-24, after trying the v0.2.0 Windows desktop build.
**Status:** All report items are delivered. **v0.2.1 (Wave A)** shipped **FB-01** library v2 and **FB-04** Show in folder; see [mockups/library-v2.png](mockups/library-v2.png). **Wave B** landed the timeline v2 foundation: **FB-02** still images, **FB-06** source-audio clips + link/unlink, **FB-07** absolute starts/gaps/non-video timelines. **v0.3.0 (Wave C)** shipped **FB-03** media→timeline drag/drop and **FB-05** unified drag/trim for every element plus the zoom/scroll model. **v0.3.1** fixed Delete-key coverage and media scaling. **v0.4.0** ships the post-v0.3.1 polish (caption-cue Delete, per-image Fit/letterbox, Close gap, export-estimate calibration) plus the Windows portable exe and Linux AppImage/deb. See the notes at the end of this file.

## Report summary

| ID | What the user reported | Area | Likely nature | Size | Priority |
|---|---|---|---|---|---|
| FB-01 | Media sidebar looks awful after importing a bunch of media | Library UI/CSS | Layout density + scroll structure | M | High |
| FB-02 | An imported image has no use — can't do anything with it | Media + timeline model + export | Feature is incomplete by design | M–L | High |
| FB-03 | Drag and drop from the media section to the timeline | Web interaction + timeline | Not implemented; needs pointer drag/drop | M | High |
| FB-04 | “Show in folder” never works, from any button | Reveal API + Windows shell | Multiple concrete bugs + silent failure | S | P0 |
| FB-05 | Drag/drop doesn't work even on timeline elements | Timeline gestures | Only a narrow shot-reorder gesture exists; most elements aren't draggable and layout repacks | M | High |
| FB-06 | Video audio should be its own timeline element, linked/moving with video, unlinkable | Data model + preview + export | Current model keeps audio inside shots; no audio clips/links | L | High |
| FB-07 | Timeline shouldn't squeeze everything together; blank gaps should be allowed | Timeline model + layout + export + zoom | Layout auto-packs every shot and UI auto-fits | L | High (foundation) |

FB-06 and FB-07 both require a **project timeline model v2** (absolute positions, audio clips, link groups). That model also unlocks FB-02/03/05 cleanly, so it should be designed once rather than patched around.

---

## FB-01 — Media library becomes a messy wall after many imports — ✅ implemented in v0.2.1

### What it does today (observed)
- `.library` is one tall flex/grid cell (`overflow-y: auto`) containing: header, upload status, the whole `.media-grid`, then Text & captions rows, then a tip.
- `.media-grid` is a fixed **2-column** grid inside a 272 px sidebar (`grid-template-columns: 1fr 1fr`). Cards are ~120 px wide.
- Card heights differ by media type: video thumbnail 16:10, audio thumbnail 16:7 with a waveform, images 16:10; long names truncate, but sub-labels and proxy/preview status change line height and wrap unpredictably.
- There is no search, filter, grouping, count, sort, or sticky action area. Everything scrolls together, so with 20+ items the Text & captions actions are buried far below the library and Import scrolls out of view.
- Upload status inserts above the grid and shifts everything; the waveform/dark thumbnails and inconsistent card chrome sit in the light paper panel.

### Likely causes
- Visual design is a prototype card grid scaled to a desktop sidebar; not a media library built for quantity.
- No bounded scroll region for media alone; no consistent row/card metrics.
- Mixed media types were added (audio, images now) without rethinking density.

### Proposed solution
1. **Three fixed regions** inside the sidebar:
   - sticky header: `Media (N)` + **+ Import** + compact filter/search row;
   - **one independently scrolling media list** (`flex: 1; min-height: 0; overflow-y: auto`);
   - pinned/footer section for **Text & captions** (collapsible if space is tight), so it never disappears under 50 clips.
2. **Compact row layout** as the default for large libraries (recommended over 2-col cards in a 272 px column):
   - 60–64 px row height, 64×40 thumbnail/waveform at left, name (ellipsis) + one meta line at centre, **+** action at right, small drag handle;
   - optional 2-column card view toggle only if desired; rows scale far better and keep thumbnails readable.
3. Group by **Video / Audio / Images** with counts, plus app-level filter chips (`All 48 · Video 12 · Audio 20 · Images 16`) and a search input filtering by filename. Keep grouping simple; no folders yet.
4. Give images a real action **(+ Add still)** once FB-02 exists, so every row has a consistent primary action.
5. Make selection/keyboard/focus states consistent; highlight the selected asset; make the whole row draggable (FB-03) without breaking click-to-select/+.
6. Keep uploads in a sticky slim progress strip with fixed height so the list does not jump.
7. Performance: plain list is fine for tens/hundreds with `content-visibility: auto`; add virtualization only if a metric shows a problem at 200+ items.
8. Consider widening the library rail slightly (272 → 288 px) as part of the paper layout pass; verify the centre stage still fits 1440×900 and the 900 px gate.

### Acceptance
- Import 30 mixed video/audio/image files at 1440×900: the media list scrolls independently, rows have uniform height/alignment, no wrapping jitter, Import stays visible, Text & captions stays reachable.
- Search/filter narrows rows; counts match; selected state is obvious; keyboard tab order is sane.
- The sidebar does not grow the page or push the timeline/status bar; stage width is unchanged (or intentionally adjusted).
- E2E/visual snapshot for a 30-asset library.

---

## FB-02 — Imported images are a dead end — ✅ stills implemented in Wave B

### What it does today (observed)
- The file picker accepts `image/*`; the server probes and stores `Asset.kind = 'image'` with width/height, duration 0, no proxy/sprite/waveform jobs.
- `MediaCard` renders an image thumbnail, but `addable = asset.kind === 'video' || asset.kind === 'audio'`; images get **no + button** and clicking only selects the card.
- `projectStore.makeShot()` returns `null` for any non-video asset.
- `ProjectSchema` superRefine rejects shots whose asset is not `video` (“Shots can only use video assets”).
- `layout()`, `PlayerController`, and `buildExportCommand()` assume every shot is a video input with source in/out; there is no image input handling in ffmpeg or the viewer.
- Result: the import works and shows a thumbnail, then the asset can never affect the cut.

### Proposed solution — stills as first-class timeline clips
1. **Model:** allow image assets in `Shot` (or a `StillClip` variant) in schema v2:
   - image shot uses `srcIn = 0`, `srcOut = displayDuration` (default **4.0 s**, min 0.3 s, configurable max e.g. 300 s); no source-duration cap for images;
   - speed/pitch not applicable (hide or lock Speed for stills);
   - look filters, transitions, text, captions, reorder, gap, trim/extend all work the same.
2. **UI:**
   - image rows get **+ Add still**; clicking adds at playhead (or appends at the end) like video; dragging to the video lane inserts a still of default duration at drop time;
   - timeline clip shows the image thumbnail (object-fit cover) + name; right inspector shows duration/trim; drag right edge to extend the still (it simply changes duration);
   - preview shows the image for its span (cover-fit into the canvas), with looks/vignette and text/captions; no audio from the image.
3. **Export builder:**
   - image input: `-loop 1 -t <outDuration> -framerate 30 -i image.jpg` (or feed a looped input into the existing trim/fps/scale/crop filter chain); `hasAudio=false` → `anullsrc` silence via the existing missing-audio path;
   - re-encode reasons gain `Still image` (or `N still images`); fast stream-copy path is never eligible when any still exists.
   - cover-fit behaviour matches video (`scale=W:H:force_original_aspect_ratio=increase,crop=W:H,format=yuv420p`); note aspect handling (e.g. 4:3 photo in 16:9 gets cropped, no letterbox in v1 unless we add Fit/Fill).
4. **Image probing:** keep PNG/JPG/WebP; handle EXIF orientation via ffmpeg decode or normalise orientation at import if needed; reject SVG/animated GIF as stills or treat as first frame (state in docs).

### Acceptance
- Import PNG/JPEG/WebP → add to cut → trim/extend → preview shows still → export MP4 1080p (ffprobe: H.264, correct duration, black/silence gaps, no crash) and GIF.
- CLI fast-path eligibility correctly says re-encode required (`Still image`).
- Existing projects without images are unchanged.

### Alternative if stills are not scheduled now
Remove `image/*` from the import accept list and show a clear “Images aren't supported yet” notice so imports aren't dead ends. But the product goal on the timeline makes true still support preferable.

---

## FB-03 — Drag from the media library to the timeline — ✅ implemented in v0.3.0

### What it does today (observed)
- `MediaCard` has **no** `draggable`, `onDragStart`, or pointer-drag handlers.
- `Library` only accepts **file drops from the OS** to import; cards can only be selected or added via the small **+** button.
- `Timeline` has no drop targets for library assets (or for files dragged from the OS).
- So media → timeline drag/drop does not exist at all.

### Proposed solution
1. Use **pointer events** (not HTML5 drag-and-drop) so behaviour is consistent with the existing trim/reorder gestures, works on touch/Windows, and is testable with real mouse events:
   - pointerdown on a library row (excluding **+**, buttons) → after a ~6 px threshold start drag; show a floating drag chip (thumb + name + planned duration/kind) and a `body.dragging-media` state; Esc cancels; click without movement still selects.
2. Drop targets on the timeline:
   - **Video lane:** dragging a video/image over the lane shows a ghost clip + insertion marker at the drop time (snap to playhead/neighbour edges/grid, e.g. 0.1 s or 1 frame); drop inserts a shot at that position/time. If dropped in a blank area inside the project or beyond the end, place it at the drop time; blank space stays blank (FB-07).
   - **Audio lane:** dropping audio creates/replaces an audio element at the drop time (music bed or standalone audio clip; with FB-06 model it is just an audio clip). Dropping a video on the audio lane adds its extracted/source audio only (nice-to-have).
   - While dragging, highlight the active lane; invalid drops show no marker and do nothing.
3. Auto-scroll the timeline when the pointer nears the left/right edge, so dropping at a distant time on a long cut works.
4. One history entry per drop (`Added sample.mp4 to the cut` / `Added still` / `Added music at 0:12`), with undo restoring previous timeline.
5. Optional: drop OS files directly on the timeline lane — import then add at the drop point (later increment; media→timeline is the request).
6. Keyboard/accessible alternative: existing **+** button adds at playhead/end; row action labelled clearly.

### Acceptance
- E2E: drag a video row to a specific time on the video lane → clip appears there, blanks stay blank, undo works; drag audio row to audio lane → audio appears at drop time; drag image row after FB-02 → still appears.
- Pointer drag threshold avoids accidental drags; click still selects; **+** button unaffected; Esc cancels with no mutation.
- Works in desktop Electron smoke too (same pointer events).

---

## FB-04 — “Show in folder” never works anywhere — ✅ implemented in v0.2.1

### What the code does today (observed)
- UI helper `revealFolder(folder)` calls `POST /api/system/reveal { path: folder }`; `ExportDone` calls `onReveal(`${displayFolder}/${done.file}`)` where `displayFolder = folder ?? slugify(projectName)` (a **display** fallback, not guaranteed to be the real folder name).
- Server route `POST /api/system/reveal` resolves the path inside `projectsDir`, 404s if missing, then calls `ctx.reveal(target)` and immediately returns `{ ok: true }`.
- `revealInFileManager(target)` on Windows:
  - file path → `spawn('explorer.exe', ['/select,', target], { detached: true, stdio: 'ignore', windowsHide: true })`
  - directory → `spawn('explorer.exe', [target], …)`
  - spawn errors are swallowed (`child.on('error', () => undefined)`), and Explorer's non-zero exit code is ignored (Explorer often returns 1 even when it opens). So a failed launch still shows **success** to the UI and no toast appears.
- Known concrete issues:
  1. **Windows file reveal syntax is wrong:** Explorer requires `/select,<path>` as one argument (or `/select,"C:\path\file"`), not `/select,` as a separate argument followed by the path. As written, files won't be selected/revealed correctly. This affects Export → Show in folder (and any future file reveal).
  2. **Export target can be wrong:** path is built from `displayFolder` (fallback `slugify(name)`) instead of the actual project folder returned by the server; when the real folder is `slug-id` or `folder` is unavailable, the route resolves to `<projectsDir>/<slug>/exports/...` → 404.
  3. **Silent failures:** server claims `{ok:true}` before/without verifying Explorer actually accepted the target; no error toast on UI if spawn fails.
  4. `ctx.reveal(target)` is called from an HTTP handler with no Electron-native integration; in the packaged app we can use Electron's `shell.showItemInFolder` / `shell.openPath`, which are designed for this.
  5. Lower-confidence suspects to verify on Windows: `windowsHide: true` on a detached Explorer spawn, and whether `explorer.exe` is resolved via PATH in the packaged app's environment (use `%SystemRoot%\explorer.exe` explicitly).

### Proposed solution
1. **Change the API to server-resolved targets** (avoid client string building):
   - `POST /api/projects/:id/reveal` with `{ target: 'folder' | 'asset' | 'export', name?: string }` (or `relativePath` relative to the project folder). Server looks up the actual project folder from the store and validates with `assertInside`; e.g. export `exports/foo.mp4`.
   - Keep the generic `/api/system/reveal` for the picker’s `projects` root (or add `/api/system/reveal-projects`). Never accept display-formatted folder names from the UI.
   - Or minimally: pass the project id + relative path from `project.folder` (store) and have server join; UI must use **actual** `folder`, never `displayFolder`.
2. **Fix Windows reveal implementation:**
   - file: `spawn(explorer, [`/select,${target}`], …)` or better spawn `explorer.exe` with one argument `/select,"..."` (Node quotes it);
   - directory: open the directory itself (`explorer.exe <dir>`) or `explorer.exe /select,<dir>` if selecting inside parent is desired; be intentional per button;
   - use `join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe')` (fallback `explorer.exe`);
   - remove `windowsHide` if testing shows it suppresses the window; wait for `spawn`/`error` only, not exit code; surface failure.
3. **Packaged Electron:** inject a reveal implementation from `desktop/src/main.ts` into `createApp({ reveal })` using `shell.showItemInFolder(target)` for files and `shell.openPath(target)` for folders. Keep the fixed server implementation for `pnpm start`/CLI mode. In Electron, `shell.showItemInFolder` is the canonical Windows reveal.
4. **UI feedback:** make `revealPath`/`revealFolder` await a result; show a toast on failure (“Couldn't open that folder — <reason>”); keep success silent. Remove `displayFolder` from any path sent to the API; keep it only for visual text.
5. **Tests:** route tests with injected reveal for each call site; a Windows integration check that the resolved path is correct; a manual/Electron smoke asserting `shell.showItemInFolder` was called with the exact absolute path (mock electron shell in a unit test; visually confirm Explorer opens during a manual run).

### Acceptance
- Pickers “Show folder”, top-bar Project menu “Show in folder”, Inspector “Show folder”, Export Done “Show in folder” all open Explorer, with the correct folder/file selected.
- No silent failure: a missing target produces a visible toast; root cause is logged server-side.
- Works identically in source `pnpm start`, dev server via `pnpm dev`, and the installed Electron app.
- Unit tests cover path resolution and failure responses; Windows smoke verified once manually (we won't rely on “returned ok”).

---

## FB-05 — Dragging elements on the timeline doesn't work — ✅ implemented in v0.3.0

### What the code does today (observed)
- `Timeline.tsx` has pointer gestures for:
  - ruler scrub,
  - trim in/out handles on **video clips**,
  - **shot reorder** only: `startClipPointer` on the clip button, threshold 7 px, computes `reorderTarget` from pointer time, calls `reorderShot(shotId, target)` on pointerup.
- There is **no drag handler** on music block, text overlay bar, captions, or transition chips (chips open a picker).
- Dragging a shot can only change its **order**; `layout()` immediately repacks every shot; if the pointer ends in the same slot, the computed target equals the original index and the drop is a no-op. There is no “move to time” operation and no blank-space destination.
- `reorderTarget` uses the layout's packed start/end; with `dropTarget` only showing between clips, user feedback is tiny and easy to miss.
- On touch/pen, timeline elements don't set `touch-action: none`, so the browser may scroll instead of dragging. The clip button also calls `preventDefault()` on pointerdown, which is fine for mouse but can interfere with native behaviours; no pointer capture is used.
- `test` coverage only verifies shot reorder via Playwright; not music/text/captions/move-in-time.

### Likely causes
- Feature is deliberately narrow (M5 only needed shot reorder).
- The packed, zero-gap layout model has nowhere to move a clip to; moving within a slot is quantised to “insert before X”.
- Different timeline circles (shot vs music vs text/caption) were built as static blocks; no shared drag controller.

### Proposed solution — one timeline drag system
1. Build a small shared pointer-drag controller for the timeline (`beginTimelineDrag`) that:
   - uses pointer events + `setPointerCapture` (or window listeners) and `touch-action: none`;
   - starts after a 5–6 px movement so simple clicks still select; Esc cancels; pointercancel reverts;
   - emits a single history transaction (`beginGesture`/`endGesture`) so one drag = one undo step;
   - renders a ghost outline + a time tooltip (e.g. `00:07.50`) and drop target highlighting.
2. Make **all** timeline elements draggable with the v2 timing model:
   - **Video/image shots:** drag horizontally to move to any `start` time; snapping to playhead, neighbouring edges, 0, and a 0.1 s grid; no auto-closing; drops can land in blank space. Reordering is just moving past another clip (no separate reorder concept).
   - **Linked audio:** moving the video moves its linked audio by the same delta; audio can be dragged alone only after **Unlink** (FB-06).
   - **Audio clips / music:** drag to move `start`; drag edges to trim; non-linked audio can overlap/duck; linked source audio follows its video.
   - **Text overlay:** drag bar to move `start`/`end`; edge handles to trim; same for caption blocks (moving cue timing or ranges); if captions are individual cues, move the selected cue bar.
   - **Trim handles:** keep current behaviour but route through the shared gesture, with touch support.
   - **Gap/transition chips:** keep click-to-transition; drop targets must not be obscured by the 22 px transition chip (hit-test only on the chip when zoomed in; hide/scale on dense timelines).
3. Cursor/affordance: `grab` on movable bodies, `grabbing` while dragging, cursor time pill; hover outline.
4. **Zoom that preserves the view:** fixed minimum pixels-per-second + horizontal scroll; optional “Fit” button; do not auto-shrink to fit the whole project by default (FB-07).
5. Keyboard alternative: when a clip is selected, Left/Right arrow nudges start (existing arrows may seek/trim; define shortcuts, e.g. Shift+Left/Right nudge clip by 0.1 s / 1 s; document in shortcuts card) for accessibility.
6. Tests: Playwright real pointer drags for video, linked pair, music, text, and snap/cancel; assert undo entry count and project doc `start`s; screenshot for drag ghost.

### Acceptance
- Drag a clip left/right to any time (including into blank space); drop shows exactly where it lands; no auto-repack.
- Drag music and text blocks; trim their edges; linked audio moves with video; after unlink audio moves independently.
- One undo reverts the entire drag; Esc cancels mid-drag; dragging is smooth (no React render storms — update via CSS transform/ref during drag and commit on drop if needed).
- Touch/pen and mouse both produce the same result.

---

## FB-06 — Video audio as its own timeline element (linked by default) — ✅ implemented in Wave B

### What the code does today (observed)
- The audio of a video is embedded inside each `Shot`: `buildExportCommand()` decodes `[i:a]` for each shot and filters it with the same `srcIn/srcOut/speed/pitch/volume`; if a shot has no audio it synthesises `anullsrc`.
- `Project.music` is one global music bed object `{ assetId, volume }` that always starts at 0; there is no positioned audio-clip array and no arbitrary audio placement.
- Preview: `PlayerController` uses the `<video>` element's own audio for shots and one `<audio>` element for the music bed. There is no separate source-audio audio element.
- There is no link/unlink concept or UI; the timeline shows only one music row; video clips carry no audio indicator.
- `sound.originalVolume`, `ducking`, `normalize` are project-level settings applied to shot audio and music.

### Proposed solution — audio clip model + link groups
1. **Schema v2 audio elements** (in the same migration as FB-07):
   - `audioClips: AudioClip[]` with `{ id, assetId, role: 'source' | 'music' | 'audio', start, srcIn, srcOut, speed, pitch, volume, muted, linkId: string | null }`.
   - `shot` gains `linkId`? Simpler: a linked pair is when an audio clip's `linkId` equals a video shot's `linkId` (or `audioClip.shotId` while linked; `linkId` survives splits? Use a group id shared by one shot + its source audio). For a video with audio added to the cut, create **both** a shot and an audio clip with the same `linkId`; the audio clip sits directly below the video in an **Original audio** lane with a link/chain icon.
   - A video with `hasAudio=false` has no audio clip.
   - Audio-only assets dropped on the timeline become `role:'audio'` clips; the music bed becomes `role:'music'` clip(s) (migrate old `project.music` to a clip at `start: 0`), still subject to `sound.ducking/normalize`.
   - Keep `sound` settings for global volume/ducking/normalize; per-clip `volume` overrides/initializes from them.
2. **Linked behaviour (default):**
   - Add video → shot + source audio clip share `linkId`, same `start`, same `srcIn/srcOut`; moving either moves both by the same delta; deleting either deletes the whole link group by default (or show a choice; default delete both, Unlink first to keep one).
   - Trim in/out on a linked video trims the linked audio to the same source range; speed/pitch changes apply to linked audio with the video; split splits both at the same time and assigns new link pairs; text/overlay unaffected.
   - Moving video into blank space moves its linked audio identically (keeps relative sync); audio can only be dragged separately after unlink.
   - **Unlink** action on either element (inspector button / context menu / chain icon) clears `linkId` for the pair into independent clips; from then on they move, trim, split, delete independently; can overlap freely on the audio lane. Re-link is not required in v1 (nice-to-have: if start/source align, offer Link).
3. **Timeline UI:**
   - Add a dedicated **Original audio** lane row under Video (or a single Audio lane with stacked original + music; recommend separate sub-rows so overlap is readable), plus the existing Music lane and Text/Captions row. Increase timeline height a little; lanes scroll horizontally together.
   - Linked audio clips show waveform + chain badge; unlinked ones show a plain badge; muted shows slashed speaker; inspector shows “Linked to <clip>” + **Unlink audio** button.
4. **Preview (`PlayerController`):**
   - Mute video elements' embedded audio when using the separate audio clips; play source-audio clips through dedicated pooled `<audio>` elements (or hidden `<video>` audio elements if MP4 audio via `<audio>` is inconsistent), with the same master clock/reconcile logic; music cycles through its `<audio>` element; handle multiple clips from the same asset with different offsets.
   - Volume/ducking approximation uses the active source-audio (or “voice”) clips and music clips; `muted` respected; linked clips follow the shot's timing.
   - Alternative short-term preview: keep video element audio for linked pairs only, and use separate audio elements when unlinked; but this creates divergent paths; prefer one audio path from the start.
5. **Export (`buildExportCommand`):**
   - Build the audio graph from audio clips, not from `[i:a]` inside shots: per clip `atrim` source range → `asetpts` → speed/pitch filters if changed → volume/mute → `adelay=<start_ms>|<start_ms>` → `amix=inputs=N:duration=longest:normalize=0` (or pad to absolute times), then ducking/normalize/limiter only on music+voice as designed;
   - silence for gaps comes naturally (`apad`/mix duration); if no audio clips → anullsrc to total;
   - video clip inputs no longer contribute `[i:a]` in full graph (video can be decoded video-only `-an` input or ignore audio stream).
6. **Fast path eligibility:**
   - Stream copy remains valid only when all video clips are contiguous MP4-compatible with no gaps, no image clips, no unlinked/split audio, no edits needing re-encode; otherwise add reasons `Separate audio` / `Timeline gap` / `Still image` (and keep the fast hint honest). If uncertain, restrict fast path to v1-compatible projects after migration where audio remains linked and contiguous; tests must lock that.
7. **Migration:** for every v1 project, create source-audio clips for shots whose asset has audio (using the same linkId as the shot), convert `project.music` if present into a music clip at start 0, preserve `sound` settings; keep old doc `version: 1` loading through migration to v2; backup/round-trip tests.

### Acceptance
- Add a video with sound → timeline shows video + a separate aligned audio clip with waveform; moving the video moves both; trim/split keep sync; export includes audio in sync (ffprobe + audible check).
- Unlink audio → move audio 1 s later → video audio is silent before its new start and plays 1 s late; export reflects exactly that; undo/redo handles both.
- Add a video without audio → no audio element, silence exported.
- Music as a positioned clip; audio overlaps allowed on separate audio elements; volume/ducking still work.
- Existing v1 projects open, migrate, preview and export identically (automated migration snapshot + a real-ffmpeg smoke).

---

## FB-07 — Timeline auto-packs; blank space should be allowed — ✅ model, builder & preview in Wave B

### What the code does today (observed)
- `shared/src/layout.ts` computes every shot's `start` sequentially: `start = previous end − overlapBefore`; `total = last end`. There is no `start` field in `ShotSchema`; shots are always adjacent except a fixed 0.6 s transition overlap.
- `trimShotAt` / `splitShotAt` / `removeShot` ripple: removing or shortening a shot immediately closes the gap and changes total duration.
- `Timeline` derives px/sec by fitting the whole total into the available lane width (`fit`), so adding/removing length rescales everything; there is no horizontal scroll model or minimum readable zoom (the viewport tries to squeeze everything into the visible lane).
- `buildExportCommand` concatenates clips back-to-back (`concat`/`xfade` chain); there is no black/silence padding for gaps.
- Text/captions already have absolute start/end; only video/music are packed.

### Proposed solution — Timeline v2 (absolute timing, gaps allowed)
1. **Data model:**
   - `Shot` gains `start: number` (seconds, ≥ 0, 1 ms/1 frame precision); `srcOut − srcIn / speed` remains its duration.
   - `AudioClip` gains `start` (FB-06).
   - `layout()` becomes a pure geometry pass over absolute positions: for each shot `start = shot.start`, `end = start + duration`, `total = max(end of all shots, audio clip ends, text/caption ends)` (and at least e.g. 0.3 s if any content); no implicit packing, no implicit ripple; removing/trimming/moving an element does not move others.
   - Stop deriving `start` from order; order is just sort by `start` (tie-break by id/lane).
   - `ProjectSchema` version → 2 with migration from v1 (walk v1 `layout()` to assign each shot's `start`, create linked audio clips as FB-06). Existing projects must load intact; keep the v1 migration branch forever.
2. **Blank space semantics (proposal to confirm):**
   - Gaps between video clips export as **black video + silence** for the gap duration.
   - A gap before the first clip / after the last clip is allowed if something else (audio/text) occupies it; otherwise trim total to content end. Dropping at a time beyond the current end extends the project to that element's end.
   - Video clips on the same lane may not overlap unless a transition is explicitly used (see below); moving a clip into another shows a collision/invalid drop and it returns on release (or swaps? TBD—default no overlap).
   - Audio clips may overlap other audio clips (source + music); ducking handles voice bed; multiple music/audio clips allowed.
   - Trimming a shot does not ripple; removing it leaves a gap (Delete leaves blank; optional “Close gap” command shipped in v0.4.0).
3. **Transitions vs gaps:** transitions attach to cuts between **touching** shots. If a gap exists, the seam has no crossfade; the transition chip is only available on touching seams. If two shots overlap intentionally, define that as a transition region (x = previous end − next.start ≤ 0.6 s) rather than arbitrary overlap; keep `transition` data semantics or move to explicit overlap; decide in implementation with tests. Keep transition duration fixed 0.6 s for now.
4. **Export with gaps:** build full timeline as an ordered segment graph:
   - video: for each shot, its normalized `[vN]` at its duration; insert black gap segments (`color=c=black:s=WxH:r=30:d=<gap>`) between clips / at boundaries as needed, then `concat=n=...:v=1:a=0` or `xfade` for touching transitions;
   - audio: build absolute mix (FB-06) with silence in gaps + `adelay` for starts; video audio clips already encoded with delay;
   - total duration rounds to max end; add trailing black/silence if audio/text extends beyond video; MP4 faststart as before.
   - fast path eligibility requires no gaps, no stills, no split/unlinked audio, no audio-only clips; otherwise re-encode with new reasons `Timeline gap`, `Still image`, etc.
   - smoke tests for leading gap, middle gap 1.5 s, trailing audio-only tail, gap + transition boundary; ffprobe duration/streams + frame colour check at gap (black).
5. **Timeline UI / zoom:**
   - Compute `pxPerSec` from explicit zoom, **not** auto-fit; default e.g. 16–24 px/s (or “fit if short, else minimum readable + scroll”), with zoom −/+/Fit controls and horizontal scroll; minimum readable zoom never shrinks a 2-minute cut to a sliver just to fit the window.
   - Render clips at `left = start * pxPerSec`, width = duration * pxPerSec; blank areas stay blank paper/dark lane; allow dropping into empty space.
   - Scrub/ruler/timeline scrub time math uses same absolute mapping; updating total extends scroll area; playhead/timecode reflect real output time including gaps.
   - When dragging/trimming/splitting, snap to 0.1 s grid, playhead, and edges (configurable); screenshots/e2e cover a project with gaps.
6. **Preview:** playhead in a gap shows black viewer + silence (or music if playing); PlayerController reconciles to silence/black; captions/text still render by absolute time.
7. **Migration and history:** migrate on load (store migration before parse); history snapshots v2; save/undo fine; all existing fixtures/e2e updated via migration test, keeping v1 parse tests.

### Acceptance
- Create 3 clips, move clip 3 to start at 8 s (gap 2 s from clip 2), trim clip 1 shorter → gap stays; total = 8 + clip3 duration; export MP4 has black + silence for the gap(s), ffprobe duration matches; preview shows black/silence in gaps.
- Move a clip left to start 0; no auto-repack; undo one entry; split at playhead keeps both start times; remove leaves gap.
- Timeline zoom: 3-minute project at default zoom scrolls horizontally; Fit button fits; labels/ruler remain legible; no tiny-clip fit-by-default.
- v1 project opens and exports unchanged after migration; tests for both versions.

---

## Root-cause confidence & dependencies

| Finding | Confidence | Evidence |
|---|---|---|
| Images are an intentional stub (no add path, schema rejects, builder lacks image inputs) | Confirmed | `MediaCard` addable, `projectStore.makeShot`, `ProjectSchema` refine, `layout`/builder |
| Media → timeline drag is not implemented | Confirmed | no drag handlers in `MediaCard`, no drop handlers in `Timeline` |
| Timeline drag is reorder-only and quantised to slots | Confirmed | `startClipPointer`/`reorderTarget`; no handlers on music/text/caption; layout packs |
| Layout has no gaps (starts auto-computed, ripple edits) | Confirmed | `shared/src/layout.ts`, no `start` in `ShotSchema` |
| Video audio is embedded in shots; music is a single global bed | Confirmed | `Shot` schema, `buildExportCommand` `[i:a]`, `project.music`, PlayerController `<video>` audio |
| Reveal is broken on Windows file paths (`/select,` split arg) | High | `reveal.ts` spawn args; known Explorer syntax |
| Export-done reveal path can be wrong (`displayFolder` fallback) | High | `ExportDone.tsx` `onReveal(`${displayFolder}/${done.file}`)` vs actual folder |
| Reveal failures are silent; route returns ok regardless | High | swallowed spawn error + immediate `{ok:true}` |
| Library ugliness is layout/density, not broken data | High (UX) | fixed 2-col 120px cards in 272px column, mixed heights, no scroll region/grouping |

**Dependency:** FB-06 and FB-07 are the foundation; FB-02 needs image support in builder/player and `layout`; FB-03 and FB-05 need absolute timeline positions; FB-04/FB-01 are independent.

---

## Proposed delivery order

1. **Wave A — quick wins (independent, low risk)**
   - FB-04 reveal fixes on server + Electron (`shell.showItemInFolder`), fix ExportDone path, add tests; verify on Windows source + packaged app.
   - FB-01 library: **first produce a static Paper Studio mockup for approval** (no app code) showing the compact single-column rows, sticky header, scroll region, grouping/filter/search and pinned Text & captions with the rail possibly widened to 288 px; then implement it.
   - Confirm the local desktop build path still works (`pnpm desktop:build` + `pnpm desktop:smoke`); rebuild the local installer at each release.
2. **Wave B — timeline v2 model (the big one, should be designed/reviewed first)**
   - Schema v2: absolute `start`, `audioClips`, link groups, migration v1→v2, layout, transition/gap rules.
   - Builder gap/audio graph update + new re-encode reasons + fast-path gating; preview audio pool + black/silence in gaps.
   - Tests + real-ffmpeg smoke + migration fixtures; update BUILD_PLAN §5 contracts before coding.
3. **Wave C — timeline & library interactions**
   - FB-05 unified drag/trim gestures for shots, linked audio, music, text/captions, zoom/scroll (no auto-fit).
   - FB-03 media → timeline pointer drag/drop (video, audio, images), OS file drops optional.
   - FB-02 images as still clips (builder/player/timeline/inspector) — can land with Wave B builder support, UI in this wave.
4. **Wave D — hardening & release**
   - Playwright e2e for 30-item library, media-drop, timeline move/gap, link/unlink audio, image export; desktop smoke.
   - Build the Windows installer **locally** (`pnpm desktop:build`) and verify with `pnpm desktop:smoke`; optionally publish the same commit via CI/tag.
   - Bump versions/release notes; update README/DESKTOP docs; leave the local installer + checksum in `desktop/release/`.

This likely spans more than one release: **v0.2.1** can ship FB-04 (and FB-01 if ready), while **v0.3.0** is the Timeline v2 + audio links + images + drag/drop release.

## Confirmed decisions (2026-12-24) — Wave B / C requirements

1. **Gaps and non-video timelines:** gaps export as **black video + silence**; trim/delete never ripple-close gaps; an optional Close gap command (shipped in v0.4.0) pulls later clips in only when invoked. The timeline may also contain **muted video**, **audio-only (non-visual) clips**, and even **just text or captions**. A project with no video shots is valid: preview and MP4/GIF export render a black canvas with text/captions and any audio; MP3 exports when there is audio; the old “shots required” gate is removed in v2.
2. **Deletion and links:** deleting a linked video removes its linked audio too. **Deleting linked audio directly is blocked until Unlink audio** (Inspector hides Remove for linked clips; Delete shows an Unlink prompt); once unlinked, only the audio clip can be deleted on its own. The same cascade applies when the video has no audio (only the shot exists). *Superseded 2026-12-25 by v0.3.1 — earlier v0.3.0 let deleting linked audio remove the video; that path is now refused.*
3. **Image stills:** default **4.0 s**; extend/shorten by dragging **either edge** (left edge moves start ± duration; right edge changes duration; no source limit); no Speed/Pitch; fit is **cover-cropped** (see definition below).
4. **Transitions:** only between touching clips; a gap disables the transition at that seam. Intro/outro effects will be designed later as a separate feature.
5. **Library:** compact single-column rows as the default; produce a **static visual mockup first** so the user can see it before implementation; rail may widen to 288 px.
6. **Fast export:** narrower special case only (no gaps, no stills, no unlinked/split audio); everything else re-encodes with clear reasons.
7. **Music:** becomes a normal positioned audio clip on the audio track (can start/move anywhere); `sound.ducking/normalize` stay global.

**Cover-cropped (cover/fill):** scale the image proportionally until it covers the whole canvas, then crop the overflow, centered. No stretching and no black bars. Example: a 4:3 photo in a 16:9 canvas is scaled to fill the frame and loses some top/bottom; a portrait photo in 9:16 loses some sides. (Per-image **Fit · letterbox** ships in v0.4.0; default stays cover.)

**Local build requirement:** the Windows installer (and portable exe) must also be built on this machine (`pnpm desktop:build`), leaving the runnable artifacts at `desktop/release/Pincer-Setup-<version>.exe` + `Pincer-Portable-<version>.exe` + `SHA256SUMS.txt`, verified with `pnpm desktop:smoke` and `pnpm desktop:smoke:portable`. Do not require downloading the app from GitHub; GitHub Releases/CI remain the secondary CI publishing path. Linux AppImage/deb are built by the Ubuntu CI job because electron-builder cannot package them from this Windows checkout.

---

## Wave B implementation notes (2026-12-24)

- **Schema v2 (`shared/src/project.ts`, `shared/src/migrate.ts`):** `Shot.start` is absolute seconds; `audioClips[]` holds `{ id, assetId, role: 'source' | 'music', start, srcIn, srcOut, speed, pitch, volume, muted, linkedShotId }`; old `music` is migrated to a music clip at 0; every v1 video shot with `hasAudio` becomes a shot + linked source clip with deterministic id `src<hash>`/`mus<hash>`. v1 projects are migrated on read by `safeParseProject` in the project store (server + client); `parseProject` accepts v1 once via migration; v2 re-parse is a no-op.
- **Layout (`shared/src/layout.ts`):** pure absolute geometry; `total = max end` across shots, audio clips, text and captions (no implicit packing, no ripple). Transition overlap only when the incoming shot starts before the previous end; a gap disables the transition.
- **Editing (`shared/src/editing.ts`):** `addShotToProject` (stills default 4 s, source video shot + linked source clip), `addMusicClipToProject`, `moveShotTo`, `moveAudioClipTo`, `unlinkAudio`, `muteAudioClip`, `setAudioClipVolume`, `setShotPitch`, `removeShotFromProject` (cascades linked audio), `removeAudioClipFromProject`, `trimShot` (stills trim either edge, right edge fixed/right edge duration), speed/pitch only on video, split mirrors linked audio.
- **Builder (`shared/src/ffmpeg/command.ts`):** per-clip audio inputs/chains; linked source chains join with `acrossfade` on touching transitions or `concat` otherwise; music and unlinked source clips are positioned with `adelay` + `apad`/`atrim` to the full total; ducking applies sidechain compression only to music under unmuted source clips; normalize runs on the combined mix before the limiter. Video gaps/trailing blanks become `color=c=black` segments; stills loop from the image (`-loop 1 … -t duration -i`) and are cover-cropped by the shared `scale=…:force_original_aspect_ratio=increase,crop=…` chain; non-visual timelines use a black canvas. MP3 needs at least one unmuted audio clip; GIF still needs a visual (shot, text or caption).
- **Fast path (`shared/src/ffmpeg/reasons.ts`):** `mp4-1080`, 16:9 unchanged, contiguous touching video shots starting at 0, speed 1, no looks/stills/transitions/text/captions, original volume 1, normalize off, and audio only as exact linked source clips (one per audio-bearing shot, volume 1, unmuted). Anything else re-encodes; reasons include `Still image(s)`, `Timeline gap`, `Separate audio`, `Music track`, `Muted audio`.
- **Preview (`web/src/lib/playerMath.ts`, `player.ts`):** pooled video + image slots (`image` assets render `<img>` cover), audio-voice pool keyed per clip (`<audio>` per active source/music clip, muted source vids, linked chains join by active windows, `volume` / `originalVolume` / `music × 0.4` ducking approximation, mute respected), gaps/non-visual cuts show a black frame with `--preview` status, text-only timelines preview text over black.
- **UI:** Timeline V1 renders stills with image art, transitions only on touching seams, A1 renders all audio clips positioned with waveform + `Music`/`Source` + volume/mute badges; basic drag-to-position for shots and audio clips; Inspector has a Clip inspector (unlink, volume, mute, remove) and image-specific shot tabs (no Speed/Sound); Library offers `+`/still add for images; export/under-the-hood/status/transport gates accept any timeline content.
- **Verification:** shared 119, server 127, web 42 tests; `pnpm smoke:ffmpeg` 8/8 real exports (incl. gap + still, audio-only, text-only, muted, fast copy); `pnpm e2e` 7 specs incl. new `07-timeline-v2` (stills preview, linked/unlinked audio, delete cascade, black gap, mixed 720p export, audio-only MP3, text-only MP4).

---

## Wave C implementation notes (v0.3.0)

- **Shared edit rules (`shared/src/editing.ts`):** `trimAudioClip` trims unlinked source/music clips on either edge (source bounds + 0.3 s minimum, linked clips refuse independent trims); `addSourceAudioClipToProject` adds a video's audio-only clip (`role:'source'`, `linkedShotId:null`); `moveTextTo` / `trimText` move or trim the text overlay (0.1 s minimum); `moveCaptionCue` / `trimCaptionCue` move or trim a single cue while staying inside its neighbours. Web store adds matching labelled actions (`moveText`, `trimText`, `moveCaptionCue`, `trimCaptionCue`, `trimAudioClip`, `addShotAt`, `addAudioAt`) and the snap helper `snapTimelineTime` (edges/playhead/0 first, 7 px magnet, otherwise 0.1 s grid).
- **Zoom/scroll model (`components/Timeline.tsx`, `stores/editor.ts`):** default is a stable **24 px/s**; `zoom: number | null` (`null` = default, explicit slider 4–240, −/×1.3/+ and **Fit** = `(viewWidth − 24) / total`). The lane is `max(total × px + 80, viewWidth)` wide and scrolls horizontally; edits never rescale under the pointer, and switching projects returns to default. Empty timeline shows lane hints; ruler/timecode/lane all use the same absolute mapping (`data-pps`, `data-total` e2e hooks).
- **Unified gestures:** every movable block (shot, audio clip, text block, caption cue) drags horizontally with a 5 px threshold, grab cursor, `.tl-move-ghost` outline and `.tl-drag-tip` timecode tooltip; snapping uses the shared snap candidates (all other starts/ends, playhead, 0, grid); drop commits one labelled action (one undo); **Esc**/pointercancel cancels without mutation; edges near the scroll area auto-scroll. Trim handles on video, stills (both edges, extending up to 300 s), unlinked audio, text, and caption cues run inside `beginGesture/gestureEdit/endGesture`; linked source audio intentionally has no separate handles until **Unlink audio**. Text/caption blocks stay clamped to neighbouring cues. Shift+←/→ nudges the selected clip/audio/text by 0.1 s and Alt+Shift+←/→ by 1 s (shortcuts card updated). Still clips keep their look dot even in compact widths.
- **Media → timeline drag/drop (`lib/mediaDrag.ts` + Timeline):** pointer drag starts from a library row (not the `+` button) after 6 px, with a floating chip (thumbnail/kind glyph, name, planned duration/kind) and `body.dragging-media`. Drops resolve the lane under the pointer: the video lane accepts video/images (`DEFAULT_STILL_DURATION` for images), the audio lane accepts audio and video-with-audio (as an unlinked source clip). Drop time snaps to edges/playhead/0.1 s; a valid drop shows `.media-drop-ghost`, a collision shows `.media-drop-ghost.invalid` and commits nothing; Esc cancels by emitting a cancel event; drops commit `addShotAt` / `addAudioAt` (single history entry, toast, linked audio created for video shots) and blank space beyond the end becomes a gap. Edge auto-scroll runs during library drags.
- **Overlay visibility fix:** adding text at a ruler-placed playhead could produce `playheadSec = 4.199997…` vs rounded `text.start = 4.2` and hide the overlay; Viewer comparisons (text, captions, subscription updates) now allow a 1 ms epsilon.
- **Verification:** shared `editing.test.ts` adds freeform-edit cases; web `editingActions.test.ts` + `timelineMath.test.ts` cover store actions and snapping; `scripts/e2e/08-wave-c.spec.mjs` drives real pointer drag/drop (valid, invalid, Esc), media/SRT fixtures, unified drags/trims, snapping, unlink-follow behaviour, Esc cancel, single undo, zoom-in overflow + wheel scroll + Fit; `06-perf` asserts default 24 px/s overflow and 100-clip drag; `07-timeline-v2` uses `data-pps` for ruler seeks. Final gates: `pnpm check` clean, **298 tests / 38 files**, **8/8 e2e**, **8/8 smoke:ffmpeg**; local `Pincer-Setup-0.3.0.exe` (175.1 MB) + `SHA256SUMS.txt` built, `pnpm desktop:smoke` OK (1920×1080 h264+aac, 2.00 s, bundled binaries).

---

## v0.3.1 patch notes (2026-12-25)

- **Delete key coverage:** `deleteSelected()` in `web/src/lib/editingCommands.ts` dispatches on selection: shot → existing remove-shot flow (cascade linked audio, Undo toast); unlinked source/music audio → remove clip with Undo toast; linked audio → refused with “Unlink this audio first…” toast and no mutation; text overlay → remove with Undo toast. Captions stay deferred (no cue index in selection yet). The Inspector hides **Remove audio clip** for linked clips and keeps **Unlink audio**; `removeAudioClipFromProject` refuses linked clips and `removeAudioClip` returns a boolean. The shortcuts card and docs now say “Remove selected shot, audio clip or text”.
- **Unified timeline media mapping (`mediaTrackGeometry` in `web/src/lib/timelineMath.ts`):** computes `sourceScale = pxPerSec / speed`, full-source track width and `srcIn` offset. Video clips size their sprite-sheet background to the full asset duration and offset it by `srcIn` (no-repeat) instead of fixed `auto 100%` tiles; audio clips render the waveform inside a clipped `.music-wave-window` with a full-source `.music-wave-track` at the same geometry. Zoom changes `pxPerSec` → both video filmstrips and audio waveforms stretch/squish together. Right trim changes only `srcOut` (clip width shrinks; track width/offset fixed) → crops the end. Left trim changes `srcIn` (track offset shifts) → crops the start. Audio labels now use the same `<92 px` compact rule as video clips.
- **Desktop smoke isolation:** `desktop/src/main.ts` accepts `PINCER_USER_DATA_DIR` (sets Electron `userData` + `sessionData` before the single-instance lock); `scripts/desktop-smoke.mjs` points it at a temp profile, so smoke can run while the user's installed Pincer is open.
- **Verification:** `pnpm check` clean; **301 Vitest tests / 38 files**; **9/9 Playwright tests across 8 specs** (~90 s; new follow-up test covers linked-audio block, shot cascade + single Undo, unlinked audio/text/music Delete, zoom scaling and trim cropping for video and audio); **8/8 smoke:ffmpeg**; local `Pincer-Setup-0.3.1.exe` (175.1 MB) built + `pnpm desktop:smoke` OK (1920×1080 H.264 + AAC, 2.00 s, bundled binaries).

---

## Post-v0.3.1 polish notes (shipped in v0.4.0, 2026-12-25)

- **Caption-cue Delete:** selection is now `{ kind: 'caption', cueIndex }`; Timeline highlights/selects only the exact cue, Inspector caption-row focus selects it, Inspector remove clears/adjusts the index, stale indexes prune, and Delete removes the cue with one Undo entry. `ShortcutsModal` copy now says “Remove selected shot, audio, text or caption”.
- **Per-image Fit/letterbox:** optional `Shot.fit: 'cover' | 'contain'` (default cover, rejected on video shots). Inspector Trim gets **Picture fit** → **Fill · crop** / **Fit · letterbox**; preview uses `objectFit`, timeline still art uses `contain` + black, export uses `scale=…:force_original_aspect_ratio=decrease,pad=…color=black`. Cover remains the default and existing projects need no migration.
- **Close gap:** shared `gapBeforeShot` / `closeGapBeforeShot`; Timeline shows `.gap-close` buttons in leading/middle visual gaps. It shifts that shot and later shots left by the gap, syncs linked audio and pulls unlinked audio/text/caption cues anchored at/after the shot; clips inside/spanning the gap stay. A caption crossing the gap blocks the command with a toast; one Undo restores everything. Gaps still never close automatically on trim/delete/move.
- **Export estimate calibration:** every successful export now records elapsed time + output size per preset in `settings.exportCalibration` (normalized by duration and full-export effort, fast/full kept separate); the UI uses a matching sample and falls back to benchmark-tuned factors (6 s 1280×720 fixture: 1080p 8.01 s, 720p 4.05 s, MP3 0.29 s, GIF 8.96 s, fast copy 0.16 s).
- **Verification:** `pnpm check` clean; **313 Vitest tests / 39 files** at the polish stage; `pnpm e2e` **10/10 tests across 9 specs** (~1.6 min; `02-happy` checks calibration persists via `/api/system`, `09-followups` covers caption Delete, Close gap ripple/Undo and Fit preview/art/toggle; perf 64 ms editor ready, 7.2 ms GET median, 144.0 fps 100-clip drag, 1 autosave PUT); **9/9 real-ffmpeg smoke** (new letterbox still case). Shipped in v0.4.0 with the packaging below.

---

## v0.4.0 packaging notes (2026-12-25)

- **Windows portable exe:** `Pincer-Portable-0.4.0.exe` (no-install) now builds alongside the assisted NSIS installer. Portable runs keep `PincerData/{AppData, config.json, Projects}` beside the exe, set before the single-instance lock, with a server-side lowest-priority projects fallback so changing the folder in settings still works. Installer data and lock are untouched; both can run side by side. If the folder is unwritable, portable falls back to normal user paths. Help → About names the portable folder.
- **Portable smoke:** `pnpm desktop:smoke:portable` copies the exe to a clean temp folder, launches it through the real NSIS portable wrapper with a remote-debugging port, attaches via Playwright `chromium.connectOverCDP`, runs the create → import → text → 1080p export flow and asserts export/config/AppData under `PincerData`; writes `desktop/release/desktop-smoke-portable.json`.
- **Linux AppImage + deb (x64):** pinned static FFmpeg 9.1 GPL build bundled (`fetch-ffmpeg-linux.mjs`), 512px Linux icon, `desktopName: pincer.desktop` + `syncDesktopName`, executable `pincer`, artifacts `Pincer-0.4.0-linux-x64.AppImage` / `.deb`, checksums in `SHA256SUMS-linux.txt`. Linux packages cannot be packaged on Windows; the Ubuntu CI job builds them, checks `dpkg-deb` contents, and runs the packaged smoke under `xvfb-run`.
- **Docs/plans:** `docs/plans/auto-update.md` (planned in-app GitHub update button, public releases-only repo, no server; not implemented), `docs/plans/macos-build.md` (future macOS build; not implemented), `docs/plans/v1.1-product-backlog.md` (parked product backlog). **Code signing is dropped** by owner decision; builds remain unsigned.
- **Verification:** **314 Vitest tests / 39 files** (adds portable layout + projects-dir fallback tests), **10/10 e2e tests across 9 specs**, **9/9 smoke:ffmpeg**, local Windows Setup + Portable built and both desktop smokes passed (`desktop/release/desktop-smoke.json` + `desktop-smoke-portable.json`); Linux AppImage/deb built and smoked in the `v0.4.0` Ubuntu CI job; release notes in `docs/RELEASE_NOTES_v0.4.0.md`.
