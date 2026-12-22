import { app, shell, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { registerIpc } from './ipc.js'
import { setupAutoUpdater } from './updater.js'
import { purgeWorktreeRoot, cleanupWorktrees } from './git/worktree.js'
import { getSettingsSync } from './store/settings.js'
import { SENTRY_DSN, SENTRY_RELEASE } from '@shared/sentry-config'
import * as Sentry from '@sentry/electron/main'

// One Glassbox per profile: a second one would clear away the checkouts the first
// is reading (purgeWorktreeRoot) and overwrite its progress. It hands over instead.
const isOnlyInstance = app.requestSingleInstanceLock()
if (!isOnlyInstance) {
  console.log('[glassbox] already open, switching to that window')
  app.quit()
}

// Sentry's Electron SDK must be initialized before the app 'ready' event fires
// so it can hook into the main process lifecycle. Read consent synchronously
// since the async settings load wouldn't resolve in time.
if (isOnlyInstance && getSettingsSync().telemetry) {
  // sendDefaultPii stays off: no IP address, no username, no request bodies.
  Sentry.init({
    dsn: SENTRY_DSN,
    release: SENTRY_RELEASE,
    sendDefaultPii: false,
    // A minidump is a copy of the app's memory, and that can hold the reader's code or API keys.
    integrations: (defaults) => defaults.filter((i) => i.name !== 'SentryMinidump')
  })
}

function appIcon(): string | undefined {
  const p = join(app.getAppPath(), 'build', 'icon.png')
  return existsSync(p) ? p : undefined
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0a0c10',
    icon: appIcon(),
    // macOS keeps its inset traffic lights. Windows/Linux use a hidden title bar
    // with the native Window Controls Overlay, so the dark app extends to the top
    // edge instead of sitting under a clashing OS title bar (the "strange border").
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin'
      ? {}
      : { titleBarOverlay: { color: '#0a0c10', symbolColor: '#9aa4b2', height: 48 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true
    }
  })

  win.on('ready-to-show', () => win.show())

  win.webContents.setWindowOpenHandler((details) => {
    // Only the web: openExternal hands anything else (file:, custom schemes) to the OS.
    if (/^https?:\/\//i.test(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })
  // The app is one page. A link in generated text must not be able to replace it.
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return createWindow() // macOS keeps running without one
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

app.whenReady().then(() => {
  if (!isOnlyInstance) return
  // Register IPC handlers and open the window synchronously so the renderer
  // never fires an invoke before its handler exists.
  registerIpc()
  createWindow()
  setupAutoUpdater()
  void purgeWorktreeRoot() // reclaim disk from worktrees orphaned by a prior crash/force-quit

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Once the windows are gone, so nobody waits in front of a frozen one.
app.on('will-quit', () => {
  cleanupWorktrees() // remove the feature-branch worktrees we created this run
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
