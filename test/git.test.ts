import { execFileSync } from 'node:child_process'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeDiff, computeTopicSnapshot, FETCH, listBranches, showFile } from '../src/main/git/diff'

const root = mkdtempSync(join(tmpdir(), 'glassbox-git-'))
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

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

describe('a remote that takes the call and never answers', () => {
  const calls: Socket[] = []
  const server = createServer((s) => void calls.push(s.on('error', () => {})))
  const limits = { ...FETCH }
  const dir = repo('silent')
  commit(dir, { 'a.ts': '1\n' })
  const head = git(dir, 'rev-parse', 'HEAD').trim()

  beforeAll(async () => {
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
    git(dir, 'remote', 'add', 'origin', `git://127.0.0.1:${(server.address() as AddressInfo).port}/x.git`)
    Object.assign(FETCH, { limit: 2500, patience: 300 })
  })
  afterAll(() => {
    Object.assign(FETCH, limits)
    calls.forEach((s) => s.destroy())
    server.close()
  })

  it('does not keep a course from starting, nor the list of branches from settling', async () => {
    const list = listBranches(dir)
    expect(await computeTopicSnapshot(dir, 'How?', 'main')).toMatchObject({ featureSha: head, localOnly: true })
    expect(await computeDiff(dir, 'main', 'main')).toMatchObject({ featureSha: head, localOnly: true })
    expect(await list).toMatchObject({ fetched: false, fetchError: expect.stringContaining('did not answer') })
    expect(calls).toHaveLength(1) // one fetch between the three of them
  })

  it('is asked again next time', async () => {
    git(dir, 'remote', 'remove', 'origin')
    expect(await computeTopicSnapshot(dir, 'How?', 'main')).toMatchObject({ localOnly: false })
  })
})
