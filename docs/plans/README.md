# Pincer future plans

Parked work that is intentionally **not** part of the current release. Each item has its own plan file:

| Plan | Status | Summary |
|---|---|---|
| [Auto-update from GitHub Releases](auto-update.md) | 📋 planned, not implemented | In-app “Update vX.Y.Z available” button → download → restart/install, using `electron-updater` and a public releases-only repo (no backend server). Needs a repo-visibility decision. |
| [macOS build](macos-build.md) | 📋 planned, not implemented | DMG/ZIP from a `macos-latest` CI runner, Apple Silicon/Intel choice, mac FFmpeg bundle, Gatekeeper reality without signing. |
| [v1.1 product backlog](v1.1-product-backlog.md) | 📋 parked | Product features deliberately left out of v1 (Generate captions, hardware encoding, transition duration picker, audio fades, etc.). Not started. |

Related shipped work: see `docs/DESKTOP.md`, `docs/BUILD_PLAN.md` §7.14 and `docs/RELEASE_NOTES_v0.4.0.md`.

Decisions already recorded by the owner:

- **Code signing is dropped** — not a prerequisite or planned task.
- **Windows portable exe and Linux AppImage/deb are the current desktop packaging targets** (v0.4.0).
- **macOS and auto-update wait** until the plans above are picked up.
- **v1.1 product backlog stays parked** for now.
