# Pincer — DESIGN.md

**Theme (locked):** *Paper Studio* — warm paper chrome, ink type, one cobalt accent, and the footage sitting in a dark neutral monitor.
**Product idea:** the quiet cutting room — a project is just a folder, the footage is the only colour on screen, and a single accent marks the one thing you're doing.
**Surface mode:** Operate (a tool you finish a task in). Precision and restraint over expression; the brand lives in the details.
**Brand:** Pincer — named for the crab mark (red pincers, blue filmstrip body, white play button). The shaded crab alone is the app mark/favicon (`web/public/`); the README lockup pairs that crab with the flat Pincer wordmark cropped from the user-supplied artwork (`assets/brand/`).

---

## 1. Theme & colour

Light editorial chrome on a warm-paper ground, flat layers, 1px hairlines, soft shadows only on floating layers (popovers, sheet, toasts). The viewer is a dark neutral monitor framed into the paper desk. A 3% SVG grain sits over the chrome and never over the footage.

| Token | Value | Job |
|---|---|---|
| `--board` | `#E9E6DF` | App ground — "the desk" (also summary/reason blocks, input wells) |
| `--panel` | `#F7F5F0` | Library, inspector, timeline chrome, top/status bar |
| `--raised` | `#FEFDFB` | Cards, inputs, popovers, toasts |
| `--raised-2` | `#EDEAE3` | Hover / active raised |
| `--line` | `#DAD5CA` | Hairline dividers, input borders |
| `--line-strong` | `#B3AC9E` | Hover borders, dragged edges, structure outlines |
| `--paper` | `#1E1C19` | Primary ink text |
| `--paper-dim` | `#403C35` | Secondary ink, labels |
| `--mute` | `#5C574E` | Metadata, placeholders (~5.8:1 on panel) |
| `--tape` | `#2B4BDB` | **The only accent — cobalt**: primary action, selection, focus, playhead, slider fill, active tab |
| `--tape-hi` | `#1F3AC2` | Primary hover (darker) |
| `--tape-ink` | `#FFFFFF` | Text on cobalt (~6.8:1) |
| `--tape-wash` | `rgba(43,75,219,.13)` | Selection glow / washes |
| `--tape-wash-2` | `rgba(43,75,219,.07)` | Soft active tint |
| `--studio` | `#111214` | Viewer matte — deliberately **neutral**, never warm |
| `--danger` | `#C8372B` | Destructive only (`Remove shot`, `Clear captions`) |
| `--ok` | `#1E8E5A` | Exported check only |
| `--shadow` | `0 16px 42px rgba(45,37,20,.17), 0 2px 6px rgba(45,37,20,.08)` | Floating layers only |

**Stage geometry:** `.viewer` sits on `--panel` with a 10px paper gutter; the stage is a rounded dark monitor — `border-radius: 12px`, `border: 1px solid #24252A`, `box-shadow: 0 8px 22px rgba(45,37,20,.16)`.

**Rules**
- Cobalt is never decoration. If it isn't the primary action, the selection, the focus ring, or the playhead, it's ink on paper.
- **Everything inside the stage is light-on-dark.** Inverting the tokens turns stage text to ink; scope these overrides: stage-corner chips charcoal `rgba(40,42,48,.94)` / light text / `rgba(255,255,255,.26)` border; empty-state card dark `rgba(30,32,37,.94)` with light heading, `#93ACFF` kicker and a dark-glass secondary button; the synthetic-footage note `rgba(236,233,226,.68)` and hidden when the project is empty. Text/caption overlays on footage keep their dark scrims (Box / Tape styles).
- **Disabled ≠ invisible.** Disabled icons use `#A6A095` at full opacity; disabled primary uses `--raised-2` + `--mute`.
- No gradients in chrome, no glass/blur, no neon. Vignette and fade veils inside the frame are content, not chrome.
- Semantic colour always pairs with an icon/text cue (never colour alone). Active transition rows get a `✓` as well as cobalt.

## 2. Typography

- **UI — Onest** (OFL): friendly humanist, large x-height, reads like plain speech. One family carries headings, labels, buttons, body — correct for a tool.
- **Numbers — Geist Mono** (OFL): functionally justified. Timecode stays column-aligned while the playhead runs; values and the ffmpeg peek are tabular.

| Role | Spec |
|---|---|
| Empty-state headline | 28 / 34, 600, −0.02em |
| Sheet title | 18 / 24, 600, −0.015em |
| Panel / project title | 16–17 / 1.3, 600, −0.01em |
| Inspector section | 15 / 22, 600 |
| Body / control label | 14 / 20, 450 |
| Secondary / metadata | 12.5 / 17, 450 |
| Eyebrow label | 10.5 / 14, 600, uppercase, +0.07em |
| Timecode / values | 13–14 Geist Mono 500, tabular |
| Micro (ticks, badges) | 9.5–10.5 Geist Mono |

Fixed rem scale — no fluid headings in product UI. Nothing below 9.5px; body copy never below 11.5px. Sliders show their value beside the label in mono. Self-host both families (Fontsource packages; woff2 fallback) so the app works offline.

## 3. Layout

Three-zone shell, one screen, no page scroll.

```
┌────────────────────────────────────────────────────────────────────┐
│ top bar 52px   brand · project ▾ ······ history · undo/redo · ≈45s · Export │
├──────────────┬───────────────────────────────────┬─────────────────┤
│ library 272  │ viewer = panel + framed dark      │ inspector 304   │
│ (spans both  │ monitor (stage + 46px transport)  │                 │
│  rows)       ├───────────────────────────────────┴─────────────────┤
│              │ timeline 232px (272px with a captions track)        │
├──────────────┴────────────────────────────────────────────────────┤
│ status bar 28px  Saved · ~/Pincer/untitled-cut ····· Under the hood │
└────────────────────────────────────────────────────────────────────┘
```

- Desktop first: comfortable at 1280×800, tighter columns at ≤1180 (232 / 276), friendly gate below 900 ("Phones are for watching the cut, not cutting it").
- Timeline = **a measuring tape**: 1px ticks with labels at a step that stays ≥ 62px apart, half-step minor ticks. Tracks: recessed `#E4E0D8` scroll bed, `#EFECE5` sticky track heads, 2-second ruler, V1 / A1 / T1 (+ C1 when captions exist). Not sprockets, not film-strip kitsch.
- The viewer frame is sized inside the stage with 38px side / 39px top-bottom breathing room and animates width/height over 260ms when the canvas shape changes.
- Export is a **right-side sheet** (384px) that replaces the inspector, not a modal; while open the top-bar Export trigger de-emphasises.
- A project is a folder (`~/Pincer/<slug>-<shortid>/` with `media/`, `exports/`, `.cache/`). The path is always in the status bar — the beginner's "where are my files?" answered permanently.

## 4. Component vocabulary

- **Buttons:** primary (cobalt fill, white text, 7px radius, 32px; 38px in sheet footers; hover `--tape-hi`) · secondary (white raised, hairline `--line`) · quiet (text only) · danger (brick outline `#C8372B`) · icon-btn 30×30, hover `--raised-2`.
- **Segmented control:** recessed `#E2DED5` container; active = white pill + inset 1px dark-alpha ring + 1px shadow. Used for `This shot | All shots`, `Draft | Full`, speed presets, text/caption styles.
- **Sliders:** 3px track (`--line-strong` remainder, cobalt fill), 14px **white knob with a 1.5px cobalt ring** (+ soft shadow); on hover the knob fills cobalt. Value readout lives in the field header in mono.
- **Preset strip:** 82px cards with live-filtered thumbnails on white; selected gets a 1px cobalt ring and 600-weight label. Caption styles use a 4-up grid with dark preview chips.
- **Timeline blocks:** filmstrip background (6 real frames), name + duration, badges for speed and a dot for a look; trim handles only on hover/selection (cobalt bars with a white halo). Selected = cobalt border + 1px ring + 5px wash glow.
- **Badges & audio:** clip badges are dark translucent chips; the speed badge is solid cobalt + white text. Music block is a light `#EFECE5` lane with a **cobalt waveform** (full-body alpha 1) and a white badge pill; text clip is a cobalt wash (`rgba(43,75,219,.22)`, 62–70% cobalt border, 3px cobalt left bar, 600 weight) so it reads as a text layer, not a washed accent.
- **Captions:** neutral blocks; `.on` (active at playhead) gets a cobalt border; selected gets the cobalt ring.
- **Cut chips:** 22px white raised circles centered on a boundary. Cobalt border + dot when a transition is set; `+` appears on lane hover/focus. Clicking opens the transition picker — single column, 7 rows, ✓ on the active one.
- **Fields:** 34px inputs on `--board`, cobalt border on focus, 10px radius inside popovers; textareas resize.
- **Popovers / toasts / menus:** white raised fill, `--line-strong` border, 10px radius, `--shadow`, 14ms pop-in, viewport-clamped with flip; toasts bottom-centre with a cobalt action ("Undo"). Code peek (*Under the hood*) sits on `--board` with ink text.
- **Export sheet:** white format cards with `#CEC8BC` borders; selected = cobalt border + inset ring + filled radio dot; reasons/summary blocks on `--board` with defined borders; cobalt progress bar; done state centred with green check ring and footer actions.
- **Empty states teach:** each timeline lane has one ghost line (500 weight, `--mute`), the first-run card sits on the dark stage with drop-zone copy and one cobalt primary action.

## 5. UX principles

1. **Verbs, not ffmpeg concepts.** Trim, Speed, Look, Sound, Words, Export. No `setpts`, no `sidechaincompress`, no codec menus in the flow.
2. **Nothing is destructive.** Every edit is a snapshot; delete is undoable from a toast. No "Are you sure?" dialogs anywhere.
3. **One primary action per screen.** Cobalt is scarce: Export in the top bar, one CTA in the sheet footer, Play in transport.
4. **Honest numbers.** Export sheet shows real length, canvas, estimated time and size; reasons for re-encoding are listed; fast path (trims only → stream copy) is offered only when actually available.
5. **Transparency on demand, not by default.** *Under the hood* shows the exact command for the current edit, with Copy — education and a power-user exit door without cluttering the task.
6. **Preview cost** in the top bar updates as the cut changes (speed, looks, text, ratio).
7. **Hold to compare** (`\` or the button) shows the ungraded original in place.
8. **Plain language with one sentence of consequence.** "2× also speeds up the sound." "The music dips whenever someone is speaking." "It never leaves your computer."
9. **Context over completeness.** Transitions live on the cut, text lives on the frame, captions live on the block. No 300-item effects browser.
10. **Say what's real.** Synthetic sample footage is labelled in the viewer; preview approximations (transition motion, ducking envelope) are named in the export sheet; export is exact.

## 6. Motion

- 140–260ms, `cubic-bezier(.2,.7,.2,1)`. State only: selection, hover, popovers, sheet slide (240ms), frame aspect change (260ms), toast (200ms), slider fill.
- The timeline never animates during playback; scrubbing and the playhead are frame-true.
- Playback is real: 30fps timecode, frame stepping, cut-to-cut jumps.
- `prefers-reduced-motion` collapses all transitions/animations.

## 7. Accessibility

- Full keyboard map (`Space`, `S`, `I`, `O`, `[`, `]`, `←/→`, `\`, `Delete`, `Ctrl/⌘ Z`, `Shift Ctrl/⌘ Z`, `Ctrl/⌘ E`, `F`, `?`, `Esc`), documented in the `?` card.
- 2px **cobalt** `:focus-visible` ring with 2px offset on everything interactive; clip blocks, chips, text blocks and music blocks are focusable and operable by Enter/Space.
- Focus management: the Export sheet focuses the selected format card on open, treats format cards as a labeled `radiogroup` with roving `tabIndex` and Arrow/Home/End selection, moves focus to the Done/Back action on completion/error, and returns focus to the top-bar Export trigger on close/cancel/`Esc`; popovers return focus to their trigger on close/`Esc`.
- Every state has a non-colour cue: text labels, checkmarks, icons, borders, radio dots.
- Sliders are native range inputs with labels and formatted value text; progress exposes `role="progressbar"` + `aria-valuenow`; export failures use `role="alert"` and boot/picker errors stay announced.
- One `<main>` landmark wraps the editor workspace (library, stage/timeline, inspector); the Export sheet is a labeled complementary aside, and an ErrorBoundary recovery screen catches interface errors with a Reload action.
- Measured contrast on light chrome: ink on panel ~15:1, secondary ~9.6:1, mute ~5.8:1; cobalt on panel ~6.2:1; white on cobalt ~6.8:1; brick danger ~5.8:1. Stage content is light-on-dark (note `rgba(236,233,226,.68)` on `#111214`).
- Target sizes: 30–32px controls, 38–40px in sheets; timeline transition chips are up to 22px on normal cuts and scale down (min 6px) with clip density so 100-clip cuts remain draggable; trim grips use 22% of clip width (max 12px, min 2px), keeping the clip centre draggable at fit and comfortable when zoomed.
- `prefers-reduced-motion` respected; live caption region is `aria-live="off"` so playback doesn't spam screen readers.

## 8. Deliberately out of v1

Keyframed effects/animation, multi-cam, curves/colour wheels, LUT import, plugins, cloud sync, collab, mobile editing. (A LAN "scan to watch it on your phone" preview is the right v1.1 feature, not v1.)

**North star:** a first-timer imports, trims, adds captions and exports a correct 9:16 Reel in under five minutes without opening help — and can say where the file went.

---

## Prototype & theme history

- **Locked default:** `index.html` is Paper Studio (base `styles.css` + `themes/paper-studio.css` override). Token values above are the source the build's `tokens.css` copies.
- **Archived variants** (kept for reference, not part of this spec): `index-warm.html` (the original amber "Quiet Cutting Room"), `index-blue-hour.html` (navy + sea glass), `index-pine.html` (forest + cream + clay). `index-paper-studio.html` duplicates `index.html`.
- **Canvas-generated visuals** (sample scenes, waveform) read live tokens: `app.js` uses `--tape`, optional `--wave-color`, optional `--wave-alpha`; generated assets must never hard-code a theme colour.
- **What's simulated:** sample footage is canvas-drawn and labelled synthetic in the viewer (the note is hidden on an empty project); export progress, size/time estimates and log lines are simulated (~4s); the ffmpeg command string is generated for real from the edit state; Import / Open file / Show in folder are honest prototype toasts.
