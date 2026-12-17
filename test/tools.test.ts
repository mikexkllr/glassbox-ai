import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { DiffSummary } from '../src/shared/types'
import { buildInvestigation } from '../src/main/agent/tools'

const root = mkdtempSync(join(tmpdir(), 'glassbox-tools-'))
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const repo = join(root, 'repo')
mkdirSync(join(repo, 'src'), { recursive: true })
mkdirSync(join(root, 'private'))
writeFileSync(join(root, 'private', 'key.txt'), 'SECRET')
writeFileSync(join(repo, 'src', 'real.ts'), 'const inside = 1')

const { tools } = buildInvestigation({ diff: { repoPath: repo, files: [] } as unknown as DiffSummary, scope: 's', maxFiles: 20, emit: () => {} })
const use = (name: string, args: object): Promise<string> => tools.find((t) => t.name === name).invoke(args)

describe('the file tools stay inside the repository', () => {
  it('refuses a path that climbs out', async () => {
    expect(await use('repo_read_file', { path: '../private/key.txt' })).toMatch(/^Refused/)
  })

  // Creating links needs extra rights on Windows.
  it.skipIf(process.platform === 'win32')('refuses a link that leads out, and follows one that stays in', async () => {
    symlinkSync(join(root, 'private', 'key.txt'), join(repo, 'src', 'key.ts'))
    symlinkSync(join(root, 'private'), join(repo, 'linked'))
    symlinkSync('real.ts', join(repo, 'src', 'alias.ts'))
    expect(await use('repo_read_file', { path: 'src/key.ts' })).toMatch(/^Refused/)
    expect(await use('repo_read_file', { path: 'linked/key.txt' })).toMatch(/^Refused/)
    expect(await use('repo_ls', { dir: 'linked' })).toMatch(/^Refused/)
    expect(await use('repo_read_file', { path: 'src/alias.ts' })).toContain('const inside')
  })
})

describe('searching the repository', () => {
  it('understands the globs models write', async () => {
    mkdirSync(join(repo, 'src', 'ui'), { recursive: true })
    writeFileSync(join(repo, 'src', 'ui', 'card.tsx'), 'const inside = 2')
    writeFileSync(join(repo, 'src', 'unreal.ts'), '')
    for (const glob of ['*.ts', '**/*.{ts,tsx}', 'src/**/*.{js,ts}']) {
      expect(await use('repo_grep', { pattern: 'inside', glob }), glob).toContain('src/real.ts:1')
    }
    expect(await use('repo_grep', { pattern: 'inside', glob: '*.{ts,tsx}' })).toContain('src/ui/card.tsx:1')
    // A whole name, not just how it ends.
    expect(await use('repo_glob', { pattern: '**/real.ts' })).toBe('src/real.ts')
    expect(await use('repo_glob', { pattern: 'src/*.tsx' })).not.toContain('card')
  })
})
