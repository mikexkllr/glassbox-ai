import { app } from 'electron'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { simpleGit, type SimpleGit, type SimpleGitOptions } from 'simple-git'
import { ensureFolderAccess } from '../store/bookmarks.js'

/**
 * Which git Glassbox runs.
 *
 * Normally the one on the PATH. The Mac App Store build runs in the App Sandbox,
 * where /usr/bin/git (Apple's xcrun shim) refuses to start ("cannot be used within
 * an App Sandbox"), so that build carries its own git in Resources/git — put there
 * by scripts/fetch-mas-git.mjs and the `mas` target's extraResources.
 *
 * GLASSBOX_BUNDLED_GIT=<dir> runs a bundled git outside the store build too
 * (e.g. build/mas-git), so the tests can exercise it.
 */
function bundledGitDir(): string | null {
  const override = process.env['GLASSBOX_BUNDLED_GIT']
  if (override) return override
  if (process.mas && app.isPackaged) return join(process.resourcesPath, 'git')
  return null
}

/** The bundled git's own environment, read once: these never change while the app runs. */
let bundled: { binary: string; env: Record<string, string> } | null | undefined

function bundledGit(): typeof bundled {
  if (bundled !== undefined) return bundled
  const dir = bundledGitDir()
  if (!dir) return (bundled = null)
  const execPath = join(dir, 'libexec', 'git-core')
  // Only what git needs. Passing all of process.env would also hand it whatever
  // GIT_* the shell that started the app happened to set (GIT_EDITOR, GIT_DIR…),
  // which simple-git rightly refuses.
  const env: Record<string, string> = {}
  for (const k of ['HOME', 'PATH', 'TMPDIR', 'LANG', 'LC_ALL', 'USER']) {
    const v = process.env[k]
    if (v !== undefined) env[k] = v
  }
  Object.assign(env, {
    // Where git finds its helpers (git-remote-https) and re-runs itself for subcommands.
    GIT_EXEC_PATH: execPath,
    // Its own defaults, which include /etc/gitconfig, in place of a compiled-in path.
    GIT_CONFIG_SYSTEM: join(dir, 'etc', 'gitconfig'),
    // Nobody can answer a password prompt from here: fail the fetch instead of hanging.
    GIT_TERMINAL_PROMPT: '0'
  })
  return (bundled = { binary: join(execPath, 'git'), env })
}

/** A simple-git instance for `repoPath` that runs the right git. */
export function gitFor(repoPath: string, options: Partial<SimpleGitOptions> = {}): SimpleGit {
  // Every read of a repository comes through here, so this is where a folder the
  // reader picked in an earlier run gets opened again (App Store build only).
  ensureFolderAccess(repoPath)
  const b = bundledGit()
  if (!b) return simpleGit({ baseDir: repoPath, ...options })
  return simpleGit({
    baseDir: repoPath,
    ...options,
    binary: b.binary,
    allowEnvironment: ['GIT_EXEC_PATH', 'GIT_CONFIG_SYSTEM', 'GIT_TERMINAL_PROMPT']
  }).env(b.env)
}

/** Runs git and waits for it, for when the app is quitting and promises no longer finish. Throws if it fails. */
export function gitSync(repoPath: string, args: string[]): void {
  ensureFolderAccess(repoPath)
  const b = bundledGit()
  execFileSync(b?.binary ?? 'git', args, {
    cwd: repoPath,
    env: b?.env ?? process.env,
    stdio: 'ignore',
    timeout: 10_000,
    windowsHide: true
  })
}
