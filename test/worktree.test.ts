import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'glassbox-worktree-'))
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
vi.mock('electron', () => ({ app: { getPath: () => join(root, 'profile') } }))

const { ensureWorktree, cleanupWorktrees } = await import('../src/main/git/worktree')

it('leaves no checkout behind in any repository when the app quits', async () => {
  const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' }).toString()
  const repos = ['one', 'two', 'three'].map((name) => {
    const dir = join(root, name)
    mkdirSync(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'first')
    return dir
  })
  const trees = await Promise.all(repos.map((dir) => ensureWorktree(dir, 'main')))
  expect(trees.every((t) => t.startsWith(join(root, 'profile')) && existsSync(t))).toBe(true)

  // The process ends right after this call, so nothing may be left for later.
  cleanupWorktrees()
  expect(trees.filter((t) => existsSync(t))).toEqual([])
  for (const dir of repos) expect(git(dir, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
})
