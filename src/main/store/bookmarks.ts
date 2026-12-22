import { app } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * Keeps hold of the folders the reader opened, across restarts — in the Mac App
 * Store build only.
 *
 * That build runs in the App Sandbox: it may touch a folder only after the reader
 * picked it in the open dialog, and only until the app quits. Resuming a saved
 * course opens its repository again without the dialog, so for every folder
 * picked we keep a security-scoped bookmark (the sandbox's token for "the reader
 * chose this") and redeem it the next time something reads that repository.
 *
 * Everywhere else this module does nothing: the app can read any folder anyway.
 */

type Stored = Record<string, string> // folder → base64 bookmark

const active = new Set<string>()
let cache: Stored | null = null

function enabled(): boolean {
  return process.mas === true
}

function file(): string {
  return path.join(app.getPath('userData'), 'bookmarks.json')
}

function load(): Stored {
  if (cache) return cache
  try {
    cache = JSON.parse(fs.readFileSync(file(), 'utf8')) as Stored
  } catch {
    cache = {}
  }
  return cache
}

/** Remember the bookmark the open dialog handed back for `folder`. */
export function rememberFolder(folder: string, bookmark: string | undefined): void {
  if (!enabled() || !bookmark) return
  const stored = load()
  stored[folder] = bookmark
  try {
    fs.writeFileSync(file(), JSON.stringify(stored), { mode: 0o600 })
  } catch (e) {
    console.warn(`[glassbox] could not save folder access: ${(e as Error).message}`)
  }
  // The dialog itself already opened the folder for this run.
  active.add(folder)
}

/**
 * Make `folder` readable again if the reader picked it in an earlier run. Cheap
 * after the first call; access lasts until the app quits. A folder we hold no
 * bookmark for is left alone, and git then reports it can't read it.
 */
export function ensureFolderAccess(folder: string): void {
  if (!enabled() || active.has(folder)) return
  const bookmark = load()[folder]
  if (!bookmark) return
  try {
    // The returned stop function is never called: we read the folder for as long
    // as the app runs, and macOS releases it when the process exits.
    app.startAccessingSecurityScopedResource(bookmark)
    active.add(folder)
  } catch (e) {
    console.warn(`[glassbox] could not reopen ${folder}: ${(e as Error).message}`)
  }
}
