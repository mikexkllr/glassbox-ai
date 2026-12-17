import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type DiffSummary, type Settings } from '../src/shared/types'

const root = mkdtempSync(join(tmpdir(), 'glassbox-grading-'))
const repoPath = join(root, 'repo')
let settings: Settings
vi.mock('electron', () => ({ app: { getPath: () => join(root, 'profile'), getLocale: () => 'en-US' } }))
vi.mock('../src/main/store/settings', () => ({ getSettings: async () => settings }))

const { assessFinding, scoreAnswer } = await import('../src/main/agent/agent')

const VERDICT = { score: 85, verdict: 'Real bug.', reasoning: 'It divides by zero.', severity: 'bug' }
const PROSE = 'Looks fine to me.'
/** What the stand-in model does: submit this verdict, or just talk. */
let submits: object | null = null

const server = createServer((req, res) => {
  req.resume()
  if (req.url === '/v1/models') return void res.end(JSON.stringify({ data: [{ id: 'm' }] }))
  const call = { index: 0, id: 'c1', type: 'function', function: { name: 'submit_finding_assessment', arguments: JSON.stringify(submits) } }
  const chunk = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.write(chunk({ role: 'assistant', content: submits ? '' : PROSE, ...(submits ? { tool_calls: [call] } : {}) }, null))
  res.end(chunk({}, submits ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n')
})

let diff: DiffSummary
beforeAll(async () => {
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' }).toString().trim()
  git('init', '-q', '-b', 'main', repoPath)
  writeFileSync(join(repoPath, 'a.ts'), 'export const half = (n: number) => n / 0\n')
  git('-C', repoPath, 'add', '.')
  git('-C', repoPath, 'commit', '-q', '-m', 'first')
  const sha = git('-C', repoPath, 'rev-parse', 'HEAD')
  diff = { repoPath, base: 'main', feature: 'main', baseSha: sha, featureSha: sha, mergeBase: sha, files: [], totalAdditions: 0, totalDeletions: 0 }
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  settings = { ...DEFAULT_SETTINGS, provider: 'splash', model: 'm', baseUrls: { splash: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` } }
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

const flag = () => assessFinding(diff, { file: 'a.ts', startLine: 1, endLine: 1 }, 'divides by zero', () => {})

it('passes on the verdict the model gave on a flag', async () => {
  submits = VERDICT
  expect(await flag()).toEqual(VERDICT)
})

it('makes up no grade when the model only talks', async () => {
  submits = null
  await expect(flag()).rejects.toThrow(`The model did not submit a verdict. It said:\n${PROSE}`)
  await expect(scoreAnswer(diff, 'q', 'a', 'mine', () => {})).rejects.toThrow('The model did not submit a score.')
})
