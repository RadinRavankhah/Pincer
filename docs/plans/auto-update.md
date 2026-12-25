# Auto-update from GitHub Releases — implementation plan

**Status:** 📋 planned, not implemented. Do not start without an explicit go-ahead and a decision on the public release repo.
**Goal:** When a newer Pincer release exists on GitHub, the installed Windows app shows an **Update vX.Y.Z** button. Clicking downloads the release, then changes to **Restart to update** and installs/restarts the app — no backend server.
**Owner decisions:** code signing is dropped; portable and installed builds are both shipped; auto-update is for the installed NSIS build only (portable exe cannot self-update).

---

## 1. Current context

- Source repo: `RadinRavankhah/Pincer`, **private**.
- Desktop: Electron 45, electron-builder `26.18.0`, Windows NSIS x64 (`desktop/electron-builder.yml`).
- Releases: `.github/workflows/desktop-release.yml` creates a GitHub Release on `v*` tags and uploads `Pincer-Setup-<version>.exe`, `Pincer-Portable-<version>.exe` and `SHA256SUMS.txt`.
- UI is a local Fastify + React app loaded over `http://127.0.0.1:<port>/?token=…` in a BrowserWindow (`desktop/src/main.ts`, `web/src/components/TopBar.tsx`).
- No `electron-updater` dependency, no preload/IPC bridge, no publish provider configured yet.
- The app is **unsigned** by choice. Current electron-builder 26.18.0 installs unsigned NSIS updates; newer v27+ fails closed unless `win.verifyUpdateCodeSignature: false` or a signed update manifest key is configured. Keep this in mind before upgrading electron-builder.

## 2. Recommended architecture — public releases-only repo, no server

GitHub Releases becomes the update feed. Because the main repo is private, `electron-updater`’s public GitHub provider cannot read its releases without a token. Embedding a token in the app is readable by anyone and is **not acceptable**.

**Recommended option (needs owner approval):**

1. Create a separate **public** repository, e.g. `RadinRavankhah/Pincer-releases`, containing only releases (installers, `latest.yml`, blockmaps, `SHA256SUMS.txt`). Main source repo stays private.
2. Add a repository secret `PINCER_RELEASES_TOKEN` in `RadinRavankhah/Pincer`: a **fine-grained PAT** with `Contents: Read and write` limited to `Pincer-releases` only. CI uses it to create/upload releases in the public repo; the shipped app needs **no token** (public feed).
3. `desktop/electron-builder.yml` gains a GitHub publish provider pointing at `owner: RadinRavankhah`, `repo: Pincer-releases` (the generated `app-update.yml` inside the installed app only contains public owner/repo, no secret).
4. Release workflow builds in Pincer, then uploads `Pincer-Setup-<version>.exe`, `Pincer-Setup-<version>.exe.blockmap`, `latest.yml`, `Pincer-Portable-<version>.exe`, `SHA256SUMS.txt` (and Linux assets when relevant) to the public release. Keep `latest.yml`/blockmap updated together with the exe; a release edited after publishing must not break the feed.

**Alternatives and why not:**

| Option | Verdict |
|---|---|
| Make `Pincer` repo public | Works with default `GITHUB_TOKEN` and no new secret, but exposes source. Only if owner decides source can be public. |
| Keep everything private + embed read-only token in app | ❌ rejected: token is extractable from the app; leaks read access to all private releases/code. |
| Require each user to set `GH_TOKEN` | Works technically but is not beginner-friendly; breaks “just works”. |
| Self-hosted update server / static feed | ❌ owner asked for no server; GitHub Releases already does this. |

If the owner refuses a public release repo **and** refuses making the source repo public, auto-update should be dropped (manual download only).

## 3. UX / state model

Top bar (near the export/history controls) or a small banner:

- `available`: **Update v0.5.0 available** button (version from release metadata; shown only when newer than `app.getVersion()`; respect a “Skip this version” if added later).
- `downloading`: **Downloading update… 42%** (non-blocking; progress from `download-progress`).
- `downloaded`: **Restart to update** → `quitAndInstall()`; if user ignores it, install on next normal quit optionally.
- `error`: keep quiet/inline tooltip; never block editing/export. Offline checks are silent.
- Check triggers: once shortly after startup (delayed 3–5 s so launch is not delayed), every 6 hours while running, and a **Help → Check for updates…** menu item. Main process owns timers/network; renderer only displays state.
- Show `Update` only for packaged apps (`app.isPackaged`) and not in portable mode; in portable mode show a menu item that opens the release page instead (portable exe cannot self-update).

## 4. Implementation tasks

### Task 1 — Release repo + metadata plumbing (no UI yet)
- Create public `Pincer-releases` repo with a README explaining it only hosts release artifacts.
- Add `PINCER_RELEASES_TOKEN` secret to `RadinRavankhah/Pincer` (fine-grained PAT, contents:write on the release repo only).
- Seed a test release in the release repo matching the installed test version, e.g. `v0.4.0` with the Windows exe, `latest.yml` and `.blockmap`.
- Add `publish` in `desktop/electron-builder.yml`:
  ```yaml
  publish:
    provider: github
    owner: RadinRavankhah
    repo: Pincer-releases
  ```
  Keep `artifactName` and NSIS config; do not add signing.
- Build locally and verify `desktop/release/latest.yml` and `desktop/release/Pincer-Setup-<version>.exe.blockmap` are generated. Inspect `latest.yml` (version, path, sha512, releaseDate) and confirm `resources/app-update.yml` inside `win-unpacked` points at the public release repo and **contains no token**.

### Task 2 — Main-process updater module
Files: `desktop/src/updater.ts` (new), `desktop/src/main.ts`, `desktop/package.json`.
- Add `electron-updater` to `desktop/package.json` `dependencies` (not just devDependencies). Keep esbuild config bundle/external choice explicit and verify the packaged app finds the module inside `app.asar`.
- `updater.ts`:
  - `type UpdateState = { state: 'idle'|'checking'|'available'|'downloading'|'downloaded'|'error'; version?: string; percent?: number; message?: string }`
  - `setupUpdater({ onState, onCheckResult? })` using `autoUpdater` from `electron-updater`; set `autoUpdater.autoDownload = false` and `autoUpdater.autoInstallOnAppQuit = true`.
  - Events: `checking-for-update`, `update-available`, `update-not-available`, `download-progress`, `update-downloaded`, `error` → map to state; keep last state for renderer re-subscribe.
  - `checkForUpdates()` catch/ignore offline errors; `downloadUpdate()`, `quitAndInstall()`.
  - Skip entirely when `process.env.PORTABLE_EXECUTABLE_DIR` is set; expose a `manualDownloadUrl` for portable.
  - Graceful shutdown before `quitAndInstall`: close embedded server (`serverApp.close()`) or let `before-quit` finish; test that update actually installs instead of hanging.
- `main.ts`: initialize updater after `createMainWindow`; schedule delayed check + 6-hour interval; add `Help → Check for updates…`; handle `before-quit` ordering with update install.

### Task 3 — Preload IPC bridge
Files: `desktop/src/preload.ts` (new), `desktop/src/main.ts`, `desktop/build`/esbuild in `scripts/desktop-build.mjs`.
- BrowserWindow uses `preload: join(__dirname, 'preload.cjs')` (preload path must be inside packaged app; in dev point to `desktop/dist/preload.cjs`; esbuild bundles `preload.ts` → `dist/preload.cjs`).
- `contextBridge.exposeInMainWorld('pincerUpdater', { getState(), onState(cb), check(), download(), install() })`; IPC channels `pincer:update:*`; validate sender is the main window; no arbitrary network actions.
- Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.

### Task 4 — Web UI update button
Files: `web/src/lib/updater.ts` (new), `web/src/components/TopBar.tsx` (or new `UpdateButton.tsx`), `web/src/types`/vite-env declaration, maybe CSS.
- Define `window.pincerUpdater` type; feature-detect so web-only dev and browser e2e keep working.
- Subscribe on mount; render compact button:
  - available: `Update v{version}`; click → `download()`.
  - downloading: `Updating… {percent}%`; disabled/spinner.
  - downloaded: `Restart to update`; click → `install()`.
  - idle/error: no noisy UI (tooltip/menu handles check).
- Update state must not cause playback/timeline rerenders per frame; updater state is low-frequency.

### Task 5 — CI release upload
File: `.github/workflows/desktop-release.yml`.
- In Windows job, after build/smoke, upload to `Pincer-releases` using `PINCER_RELEASES_TOKEN` and `gh release` (or `electron-builder --publish always` with `GH_TOKEN` pointing at the release repo). Ensure tag `vX.Y.Z` release in release repo is **published**, not draft.
- Assets to upload: `Pincer-Setup-<v>.exe`, `Pincer-Setup-<v>.exe.blockmap`, `latest.yml`, `Pincer-Portable-<v>.exe`, `SHA256SUMS.txt`.
- Existing main-repo release can stay as an archive or be skipped; document where downloads/updates actually live.
- Linux AppImage auto-update is a later optional addition (`latest-linux.yml`); do not scope it into the first pass unless tested.

### Task 6 — Verification
1. Unit: test state mapping/version newer logic if extracted; e2e unaffected (updater absent in web dev).
2. Packaged smoke: `pnpm desktop:build` + `pnpm desktop:smoke` + `pnpm desktop:smoke:portable`.
3. Real upgrade test (manual/scripted, needs a second version):
   - Build/sign? **no signing** — build installer 0.4.0 from current release; publish a test 0.4.1 to `Pincer-releases` with valid `latest.yml` + blockmap.
   - Install 0.4.0 into an isolated Windows user/test folder, launch it, confirm `Update v0.4.1` appears; click download; confirm progress and `Restart to update`; click; confirm app closes, NSIS installs 0.4.1, relaunches, About shows 0.4.1, projects/settings untouched.
   - Test offline/404: no crash, no toast spam, editing/export still work.
   - Test portable: no self-update attempt; menu action opens release page.
4. Upgrade note: if electron-builder is upgraded to v27+, re-check the unsigned update path (`win.verifyUpdateCodeSignature: false` or manifest signing key); do not silently break updates.

## 5. Files likely to change
- `desktop/package.json`, `pnpm-lock.yaml`
- `desktop/electron-builder.yml`
- `desktop/src/updater.ts` (new), `desktop/src/preload.ts` (new), `desktop/src/main.ts`
- `scripts/desktop-build.mjs` (bundle preload)
- `web/src/lib/updater.ts` (new), `web/src/components/TopBar.tsx` / `UpdateButton.tsx`, `web/src/styles/app.css`
- `.github/workflows/desktop-release.yml`
- `docs/DESKTOP.md`, `README.md`, `docs/BUILD_PLAN.md`, `docs/plans/README.md`
- Tests: `desktop/test/*`, optionally `scripts/e2e`/desktop smoke update stub.

## 6. Risks / open questions
- **Public artifact visibility:** a public `Pincer-releases` repo lets anyone download builds (source stays private). Owner must approve this.
- **Token secret:** a fine-grained PAT stored as `PINCER_RELEASES_TOKEN` must be rotated if leaked; it never goes into the app.
- **Unsigned updates:** without code signing, SmartScreen still warns on first install; update verification relies on electron-updater metadata/hash and latest.yml, not a publisher certificate. Keep electron-builder 26 or explicitly opt out on v27+.
- **Antivirus / blocked macros:** NSIS silent update can be blocked by security software; show a helpful error and keep manual download link.
- **GitHub API rate limits:** public release feed requests are low-volume; use delayed startup and long intervals; no per-user tokens.
- **Portable limitation:** portable exe cannot self-update; UI should only offer a manual release link.
- **Releasing:** auto-update requires published (non-draft, non-prerelease unless opted in) releases with consistent `latest.yml`; tag/version must match package version (already enforced).
