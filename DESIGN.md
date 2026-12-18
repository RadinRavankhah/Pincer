# Roughcut — DESIGN.md

**Direction:** *The Quiet Cutting Room* — a cutting desk under a warm lamp. The room goes quiet, your footage is the only colour on screen, and tape-amber marks the one thing you're doing.

**Surface mode:** Operate (a tool you finish a task in). Precision and restraint over expression; brand lives in the details.
**Working name:** Roughcut — a real editing term for a first assembly.

---

## 1. Theme & colour

Warm graphite, not blue-black. Flat layers, 1px hairlines, soft shadows only on floating layers (popovers, sheet, toasts). A 2.5% SVG grain sits over the chrome and never over the footage.

| Token | Value | Job |
|---|---|---|
| `--board` | `#141210` | App ground — "the desk" |
| `--panel` | `#1A1815` | Library, inspector, timeline chrome, top/status bar |
| `--raised` | `#22201B` | Cards, inputs, track lanes, popovers |
| `--raised-2` | `#2A2620` | Hover / active raised |
| `--line` | `#322E27` | Hairline dividers, input borders |
| `--line-strong` | `#4B4439` | Hover borders, dragged edges |
| `--paper` | `#F2ECDF` | Primary text |
| `--paper-dim` | `#B4AB9B` | Secondary text, labels |
| `--mute` | `#918879` | Metadata, placeholders (≥ 4.5:1 on panel) |
| `--tape` | `#F2C14E` | **The only accent**: primary action, selection, focus, playhead, slider fill |
| `--tape-hi` | `#FFD066` | Primary hover |
| `--tape-ink` | `#1A1509` | Text on amber (~11:1) |
| `--tape-wash` | `rgba(242,193,78,.14)` | Selected clip glow / amber tints |
| `--studio` | `#0C0B0A` | Viewer stage + matte — deliberately **neutral**, never warm |
| `--danger` | `#F0644E` | Destructive only (`Remove shot`, `Clear captions`) |
| `--ok` | `#86C08A` | Exported check only |

**Rules**
- Amber is never decoration. If it isn't the current task, the selection, or the playhead, it's a warm neutral.
- The viewer matte is neutral so skin tones and grades aren't biased by the UI's warmth.
- No gradients, no glass/blur, no neon. Vignette/transition veils inside the frame are content, not chrome.
- Semantic colour always pairs with an icon/text cue (never colour alone). Active transition rows get a `✓` as well as amber.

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

Fixed rem scale — no fluid headings in product UI. Nothing below 9.5px; body copy never below 11.5px. Sliders show their value beside the label in mono.

## 3. Layout

Three-zone shell, one screen, no page scroll.

```
┌────────────────────────────────────────────────────────────────────┐
│ top bar 52px   brand · project ▾ ······ history · undo/redo · ≈45s · Export │
├──────────────┬───────────────────────────────────┬─────────────────┤
│ library 272  │ viewer (stage + 46px transport)   │ inspector 304   │
│ (spans both  ├───────────────────────────────────┴─────────────────┤
│  rows)       │ timeline 232px (272px with a captions track)        │
├──────────────┴────────────────────────────────────────────────────┤
│ status bar 28px  Saved · ~/Roughcut/untitled-cut ····· Under the hood │
└────────────────────────────────────────────────────────────────────┘
```

- Desktop first: comfortable at 1280×800, collapses side panels at ≤1180 (232 / 276), friendly gate below 900 ("Phones are for watching the cut, not cutting it").
- Timeline = **a measuring tape**: 1px ticks with labels at a step that stays ≥ 62px apart, half-step minor ticks. Not sprockets, not film-strip kitsch.
- The viewer frame is sized to the stage with 38px side / 39px top-bottom breathing room and animates width/height over 260ms when the canvas shape changes.
- Export is a **right-side sheet** (384px) that replaces the inspector, not a modal.
- A project is a folder (`~/Roughcut/<project>/` with exports). The path is always in the status bar — the beginner's "where are my files?" answered permanently.

## 4. Component vocabulary

- **Buttons:** primary (amber fill, ink text, 7px radius, 32px; 38px in sheet footers) · secondary (raised, hairline) · quiet (text only) · danger (outline only) · icon-btn 30×30.
- **Segmented control:** `This shot | All shots`, `Draft | Full`, speed presets, text/caption styles. One shape everywhere.
- **Sliders:** 3px track, amber fill left of the thumb, 14px paper knob (amber on hover), value bubble is text in the field header.
- **Preset strip:** 82px cards with live-filtered thumbnails; selected gets a 1px amber ring + paper label. Caption styles use a 4-up grid with live `Aa` previews.
- **Timeline blocks:** filmstrip background (6 real frames), name + duration, badges for speed and a dot for a look; trim handles only on hover/selection; 6px radius; selected = amber border + 1px ring + 5px wash glow.
- **Cut chips:** 22px circle centered on a boundary. Amber border + diamond when a transition exists; `+` appears on lane hover/focus. Clicking opens the transition picker (single column, 7 rows, checkmark on the active one).
- **Fields:** 34px dark inputs, amber border on focus, 10px radius inside popovers.
- **Popovers:** hairline border, raised fill, 10px radius, 14ms pop-in, positioned with viewport clamping and flip.
- **Empty states teach:** each timeline lane has one ghost line describing what lives there; the first-run card sits in the frame with drop-zone copy and one primary action.

## 5. UX principles

1. **Verbs, not ffmpeg concepts.** Trim, Speed, Look, Sound, Words, Export. No `setpts`, no `sidechaincompress`, no codec menus in the flow.
2. **Nothing is destructive.** Every edit is a snapshot; delete is undoable from a toast. No "Are you sure?" dialogs anywhere.
3. **One primary action per screen.** Amber is scarce: Export in the top bar, one CTA in the sheet footer.
4. **Honest numbers.** Export sheet shows real length, canvas, estimated time and size; reasons for re-encoding are listed; fast path (trims only → stream copy) is offered only when actually available.
5. **Transparency on demand, not by default.** *Under the hood* shows the exact command for the current edit, with Copy — education and a power-user exit door without cluttering the task.
6. **Preview cost** in the top bar updates as the cut changes (speed, looks, text, ratio).
7. **Hold to compare** (`\` or the button) shows the ungraded original in place.
8. **Plain language with one sentence of consequence.** "2× also speeds up the sound." "The music dips whenever someone is speaking." "It never leaves your computer."
9. **Context over completeness.** Transitions live on the cut, text lives on the frame, captions live on the block. No 300-item effects browser.

## 6. Motion

- 140–260ms, `cubic-bezier(.2,.7,.2,1)`. State only: selection, hover, popovers, sheet slide (240ms), frame aspect change (260ms), toast (200ms), slider fill.
- The timeline never animates during playback; scrubbing and the playhead are frame-true.
- Playback is real: 30fps timecode, frame stepping, cut-to-cut jumps.
- `prefers-reduced-motion` collapses all transitions/animations.

## 7. Accessibility

- Full keyboard map (`Space`, `S`, `I`, `O`, `[`, `]`, `←/→`, `\`, `Delete`, `Ctrl/⌘ Z`, `Shift Ctrl/⌘ Z`, `F`, `?`, `Esc`), documented in the `?` card.
- 2px amber `:focus-visible` ring with 2px offset on everything interactive; clip blocks, chips, text blocks and music blocks are focusable and operable by Enter/Space.
- Every state has a non-colour cue: text labels, checkmarks, icons, borders.
- Sliders are native range inputs with labels and formatted value text; progress exposes `role="progressbar"` + `aria-valuenow`.
- Text contrast: paper on panel ~13:1, paper-dim ~7:1, mute ~4.7:1; amber on panel ~10:1; ink on amber ~11:1.
- Target sizes: 30–32px controls, 38–40px in sheets; 22px timeline chips are the floor (they sit in a 74px lane).
- `prefers-reduced-motion` respected; live caption region is `aria-live="off"` so playback doesn't spam screen readers.

## 8. Deliberately out of v1

Keyframed effects/animation, multi-cam, curves/colour wheels, LUT import, plugins, cloud sync, collab, mobile editing. (A LAN "scan to watch on your phone" preview is the right v1.1 feature, not v1.)

**North star:** a first-timer imports, trims, adds captions and exports a correct 9:16 Reel in under five minutes without opening help — and can say where the file went.

---

## Prototype notes (what's simulated)

- Sample footage is canvas-drawn and labelled synthetic in the viewer.
- Export progress, size/time estimates and log lines are simulated (~4s); the ffmpeg command string is generated for real from the edit state.
- Import / Open file / Show in folder are honest prototype toasts.
