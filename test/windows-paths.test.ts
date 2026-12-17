import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import type { DiffSummary } from '../src/shared/types'
import { buildInvestigation } from '../src/main/agent/tools'

// Windows hands out relative paths with backslashes. Faked here, so this runs on any machine.
vi.mock('node:path', async (original) => {
  const real = await original<typeof import('node:path')>()
  return { ...real, relative: (from: string, to: string) => real.relative(from, to).replaceAll('/', '\\') }
})

const repo = mkdtempSync(join(tmpdir(), 'glassbox-win-'))
afterAll(() => rmSync(repo, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
mkdirSync(join(repo, 'src', 'ui'), { recursive: true })
writeFileSync(join(repo, 'src', 'ui', 'card.ts'), 'const card = 1')

const { tools } = buildInvestigation({ diff: { repoPath: repo, files: [] } as unknown as DiffSummary, scope: 's', maxFiles: 20, emit: () => {} })
const use = (name: string, args: object): Promise<string> => tools.find((t) => t.name === name).invoke(args)

it('the model sees the same paths on Windows as everywhere else', async () => {
  expect(await use('repo_glob', { pattern: 'src/**/*.ts' })).toBe('src/ui/card.ts')
  expect(await use('repo_grep', { pattern: 'card', glob: 'src/ui/*.ts' })).toBe('src/ui/card.ts:1: const card = 1')
  expect(await use('repo_grep', { pattern: 'card' })).toBe('src/ui/card.ts:1: const card = 1')
})
