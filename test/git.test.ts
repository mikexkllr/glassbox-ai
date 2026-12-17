import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { computeDiff, listBranches, showFile } from '../src/main/git/diff'

const root = mkdtempSync(join(tmpdir(), 'glassbox-git-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' }).toString()
function write(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
}
function commit(dir: string, files: Record<string, string>) {
  write(dir, files)
  git(dir, 'add', '-A')
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'change')
}
function repo(name: string, branch = 'main') {
  const dir = join(root, name)
  mkdirSync(dir)
  git(dir, 'init', '-q', '-b', branch)
  return dir
}

describe('a change is read the same way in every repository', () => {
  const dir = repo('change')
  commit(dir, { 'src/übersicht.ts': 'eins\n', 'a/first.ts': 'one\n', 'my dir/plain file.ts': 'x\n' })
  git(dir, 'checkout', '-qb', 'feature')
  commit(dir, { 'src/übersicht.ts': 'zwei\n', 'a/first.ts': 'two\n', 'my dir/plain file.ts': 'y\n', 'b/empty.ts': '' })

  const paths = ['a/first.ts', 'b/empty.ts', 'my dir/plain file.ts', 'src/übersicht.ts']
  const changed = async () => {
    const diff = await computeDiff(dir, 'main', 'feature')
    return { diff, paths: diff.files.map((f) => f.path).sort() }
  }

  it('with umlauts, spaces and folders named like a diff prefix', async () => {
    const { diff, paths: found } = await changed()
    expect(found).toEqual(paths)
    expect(await showFile(dir, diff.featureSha, 'src/übersicht.ts')).toBe('zwei\n')
  })

  it.each([
    ['diff.noprefix', 'true'],
    ['diff.mnemonicPrefix', 'true'],
    ['diff.external', 'echo'],
    ['color.ui', 'always']
  ])('with %s set to %s', async (key, value) => {
    git(dir, 'config', key, value)
    const { diff, paths: found } = await changed()
    git(dir, 'config', '--unset', key)
    expect(found).toEqual(paths)
    expect(diff.totalAdditions).toBe(3)
  })
})

describe('the branch a course starts from', () => {
  it("is the project's default branch, whatever it is called", async () => {
    const upstream = repo('upstream', 'production')
    commit(upstream, { 'a.ts': '1\n' })
    git(upstream, 'checkout', '-qb', 'colleague/wip')
    commit(upstream, { 'b.ts': '2\n' })
    git(upstream, 'checkout', '-q', 'production')
    git(root, 'clone', '-q', upstream, 'clone')
    const clone = join(root, 'clone')
    expect((await listBranches(clone, false)).defaultBase).toBe('production')

    git(clone, 'checkout', '-q', 'colleague/wip')
    git(clone, 'branch', '-qD', 'production')
    expect((await listBranches(clone, false)).defaultBase).toBe('origin/production')
  })
})
