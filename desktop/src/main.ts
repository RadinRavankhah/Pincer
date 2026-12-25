import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, Menu, type MenuItemConstructorOptions, shell } from 'electron'
import { findFreePort } from './net'
import {
  type DesktopPaths,
  type PortableLayout,
  resolveDesktopPaths,
  resolvePortableLayout,
} from './paths'

const APP_ID = 'com.radinravankhah.pincer'
const APP_HOST = '127.0.0.1'
const APP_TITLE = 'Pincer — Paper Studio'

function ensureDir(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true })
    return true
  } catch {
    return false
  }
}

// Test/portable hook: keep smoke runs (and other isolated profiles) out of the
// installed app's userData/sessionData so single-instance locks do not collide.
const userDataOverride = process.env.PINCER_USER_DATA_DIR?.trim()
// Portable builds must not share the installed app's data. If the folder next
// to the exe is not writable (e.g. read-only USB), fall back to normal paths so
// the app still starts.
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR?.trim()
const portableCandidate =
  !userDataOverride && portableDir ? resolvePortableLayout(portableDir) : null
const activePortable: PortableLayout | null =
  portableCandidate && ensureDir(portableCandidate.userData) ? portableCandidate : null
if (activePortable) ensureDir(activePortable.projectsDir)
const userDataDir = userDataOverride || activePortable?.userData
if (userDataDir) {
  app.setPath('userData', userDataDir)
  app.setPath('sessionData', userDataDir)
}

interface EmbeddedApp {
  listen(options: { host: string; port: number }): Promise<unknown>
  close(): Promise<void>
}

interface CreateAppOptions {
  token: string
  port: number
  staticDir: string
  fontFile: string
  ffmpegPath: string
  reveal: (target: string) => Promise<void>
  settingsFile?: string
  defaultProjectsDir?: string
}

type CreateApp = (options: CreateAppOptions) => Promise<EmbeddedApp>

interface EmbeddedServerModule {
  createApp: CreateApp
}

let mainWindow: BrowserWindow | null = null
let serverApp: EmbeddedApp | null = null
let serverClosing = false
let appOrigin = ''
let startUrl = ''
let windowPaths: DesktopPaths | null = null

function openExternal(url: string): void {
  try {
    const protocol = new URL(url).protocol
    if (protocol === 'https:' || protocol === 'http:') {
      void shell.openExternal(url).catch(() => undefined)
    }
  } catch {
    // Ignore malformed or non-web URLs.
  }
}

function createMainWindow(paths: DesktopPaths, url: string, origin: string): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#F7F5F0',
    title: APP_TITLE,
    icon: join(paths.web, 'favicon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  })
  mainWindow = window

  window.once('ready-to-show', () => {
    window.show()
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })

  window.webContents.setWindowOpenHandler(({ url: target }) => {
    openExternal(target)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, target) => {
    try {
      if (new URL(target).origin !== origin) {
        event.preventDefault()
        openExternal(target)
      }
    } catch {
      event.preventDefault()
    }
  })

  void window.loadURL(url).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('Pincer could not open its window', message)
    app.quit()
  })
}

function installMenu(): void {
  const viewItems: MenuItemConstructorOptions[] = [
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ]
  if (!app.isPackaged) {
    viewItems.push({ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' })
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [{ label: 'Exit', role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    { label: 'View', submenu: viewItems },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Pincer',
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: 'About Pincer',
              message: `Pincer ${app.getVersion()}`,
              detail: activePortable
                ? `A local, beginner-friendly video editor built on ffmpeg.\nPortable mode: projects and settings live in ${activePortable.root}.`
                : 'A local, beginner-friendly video editor built on ffmpeg.\nProjects live in ~/Pincer; app settings live in your user app-data folder.',
            })
          },
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerAppEvents(): void {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('activate', () => {
    if (!mainWindow && windowPaths && startUrl) {
      createMainWindow(windowPaths, startUrl, appOrigin)
    }
  })
  app.on('before-quit', (event) => {
    if (serverApp && !serverClosing) {
      event.preventDefault()
      serverClosing = true
      const current = serverApp
      serverApp = null
      void current
        .close()
        .catch((error: unknown) => {
          console.error('[pincer] server shutdown failed', error)
        })
        .finally(() => {
          app.quit()
        })
    }
  })
}

function requireFile(label: string, file: string): void {
  if (!existsSync(file)) {
    throw new Error(`Missing bundled ${label} at ${file}. Run "pnpm desktop:build" first.`)
  }
}

function loadEmbeddedServer(): EmbeddedServerModule {
  // main.cjs is CommonJS; the server bundle sits next to it in the asar/app folder.
  const requireFromMain = createRequire(__filename)
  return requireFromMain('./server.cjs') as EmbeddedServerModule
}

/** Native reveal: Explorer/Finder opens the folder or selects the file, with real errors. */
async function revealTarget(target: string): Promise<void> {
  const isDirectory = statSync(target).isDirectory()
  if (isDirectory) {
    const error = await shell.openPath(target)
    if (error) throw new Error(error)
    return
  }
  shell.showItemInFolder(target)
}

async function bootstrapDesktop(): Promise<void> {
  app.setAppUserModelId(APP_ID)
  registerAppEvents()
  await app.whenReady()

  const paths = resolveDesktopPaths({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    moduleDir: __dirname,
  })
  requireFile('web app', join(paths.web, 'index.html'))
  requireFile('ffmpeg', paths.ffmpeg)
  requireFile('ffprobe', paths.ffprobe)
  requireFile('Onest font', paths.font)

  // Resolve every binary before the server module is loaded and reads its env.
  process.env.FFMPEG_PATH = paths.ffmpeg
  process.env.FFPROBE_PATH = paths.ffprobe
  process.env.PINCER_FONT_FILE = paths.font

  const port = await findFreePort(APP_HOST)
  const token = randomBytes(32).toString('hex')
  const { createApp } = loadEmbeddedServer()
  const application = await createApp({
    token,
    port,
    staticDir: paths.web,
    fontFile: paths.font,
    ffmpegPath: paths.ffmpeg,
    reveal: revealTarget,
    ...(activePortable
      ? {
          settingsFile: activePortable.settingsFile,
          defaultProjectsDir: activePortable.projectsDir,
        }
      : {}),
  })
  serverApp = application
  try {
    await application.listen({ host: APP_HOST, port })
  } catch (error) {
    serverApp = null
    await application.close().catch(() => undefined)
    throw error
  }

  appOrigin = `http://${APP_HOST}:${port}`
  startUrl = `${appOrigin}/?token=${token}`
  windowPaths = paths
  installMenu()
  createMainWindow(paths, startUrl, appOrigin)
}

const isPrimaryInstance = app.requestSingleInstanceLock()
if (!isPrimaryInstance) {
  app.quit()
} else {
  bootstrapDesktop().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[pincer] desktop failed to start', error)
    dialog.showErrorBox('Pincer could not start', message)
    app.quit()
  })
}
