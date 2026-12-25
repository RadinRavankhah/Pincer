# macOS build — future plan

**Status:** 📋 planned, not implemented. No macOS artifacts in v0.4.0.
**Owner decisions:** no code signing (so no Apple Developer ID / notarization); code signing is dropped globally. macOS is deprioritized until Linux/portable/auto-update plans are settled.

## Goal
Produce runnable unsigned macOS desktop artifacts (DMG and/or ZIP) from CI for both Intel and Apple Silicon (or a universal build), using the same Electron shell and bundled Onest font/FFmpeg, with a documented Gatekeeper workaround.

## Current constraints
- Local release builds happen on Windows; electron-builder cannot reliably build macOS DMGs on Windows. Needs a `macos-latest` GitHub Actions runner.
- Build pipeline (`scripts/desktop-build.mjs`) currently stages Windows `.exe` FFmpeg; Linux adds platform-aware staging; macOS needs its own `ffmpeg`/`ffprobe` binaries in `resources/bin/`.
- `desktop/src/paths.ts` already chooses `ffmpeg` vs `ffmpeg.exe` by platform (`platform === 'win32' ? '.exe' : ''`), and `main.ts` has macOS menu/activate/close branches. Reveal uses Electron `shell.showItemInFolder`/`openPath`, which works on macOS.
- `desktop-smoke.mjs` is Windows/Linux oriented; macOS smoke needs a GUI-capable runner and absolute executable inside `Pincer.app/Contents/MacOS/Pincer` (or `open`/Playwright `_electron.launch` against the unpacked app).
- **Unsigned build:** macOS Gatekeeper quarantines downloaded unsigned apps (`“Pincer” is damaged / cannot be opened` or unidentified developer). Users must right-click → Open or remove quarantine (`xattr -dr com.apple.quarantine /Applications/Pincer.app`). The app is still runnable locally when built on the Mac.

## Proposed approach
1. Extend the builder config with `mac.target: [dmg, zip]` and `mac.category: public.app-category.video`, `mac.icon: build/icon.icns` (generate `.icns` from the existing 512/1024 brand artwork; add to `desktop/build/`). Decide architecture: `universal` (simplest distribution, larger) or separate `x64` + `arm64` artifacts. Start with `arm64` + `x64` or universal after checking Electron 45 support.
2. Bundle macOS FFmpeg/FFprobe (unsigned static GPL builds, e.g. evermeet.cx or BtbN mac builds) under `desktop/vendor/ffmpeg-macos/`; add `scripts/fetch-ffmpeg-macos.mjs` pinned URL/SHA-256, mirroring the Windows/Linux scripts. Include license/source file; arm64 vs x64 binaries must match the chosen arch(es).
3. Make `scripts/desktop-build.mjs` platform-aware for `darwin`: stage web/font/licenses + `bin/ffmpeg` (no `.exe`) and run electron-builder `--mac --<arch> --publish never`; output to `desktop/release/`. Keep Windows/Linux builds untouched.
4. Add a `macos-latest` job to `.github/workflows/desktop-release.yml`:
   - install pnpm/Node 22, cache FFmpeg archive, verify tag/version,
   - `pnpm desktop:build` (or a `desktop:build:mac` script),
   - optionally run a smoke/verification (`desktop-smoke` or a lighter `Pincer --version`/launch check),
   - upload DMG/ZIP (+ `SHA256SUMS` or `SHA256SUMS-macos.txt`) and attach to the release for tags.
5. Docs: add macOS install instructions with explicit unsigned-app Gatekeeper steps, note no signing/notarization, and state ffmpeg versions used. Update `docs/DESKTOP.md`, README, `docs/plans/README.md`.
6. Tests: at minimum packaged launch + create project + import fixture + export MP4 verified with bundled ffprobe on a macOS runner (same flow as `desktop-smoke.mjs` adapted to the `.app` bundle); verify reveal/open folder behavior; verify bundled binaries are used with PATH stripped.

## Files likely to change
- `desktop/electron-builder.yml` (`mac` block, icon)
- `desktop/build/icon.icns` (new)
- `scripts/fetch-ffmpeg-macos.mjs` (new), `scripts/desktop-build.mjs`
- `.github/workflows/desktop-release.yml` (macOS job)
- `scripts/desktop-smoke.mjs` (platform paths)
- `docs/DESKTOP.md`, README, `docs/BUILD_PLAN.md`, `docs/plans/README.md`

## Verification checklist
- [ ] `pnpm check`, `pnpm test`, `pnpm e2e`, `pnpm smoke:ffmpeg` unchanged on Windows/Linux.
- [ ] CI macOS job produces DMG and ZIP for chosen arch(es), attaches them on `v*` tag.
- [ ] On a macOS machine (or runner): launch unsigned app, create project, import clip, export 1080p, verify with bundled ffprobe; reopen works; bundled FFmpeg used (PATH stripped).
- [ ] Document Gatekeeper bypass; no misleading claim that it installs warning-free.
- [ ] No code-signing work included.

## Open questions
- Apple Silicon only vs separate Intel/ARM vs universal.
- Whether to include macOS in the next minor release or keep it an optional artifact.
- Whether users accept right-click Open / `xattr` without signing; if not, revisit signing separately (currently dropped).
