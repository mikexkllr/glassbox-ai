import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DiffSummary, GlassboxApi, Overview, PersistedSession, WalkthroughSection } from '../src/shared/types'
import { sessionKeyOf } from '../src/shared/types'
import { overview, plan, section } from './fixtures'

/** A call the test answers by hand, the way a slow model would. */
function slow<T>() {
  const waiting: { resolve: (v: T) => void; reject: (e: Error) => void }[] = []
  return { call: () => new Promise<T>((resolve, reject) => waiting.push({ resolve, reject })), waiting }
}

const course = (repo: string): DiffSummary => ({
  repoPath: `/repos/${repo}`,
  mode: 'topic',
  topic: 'How does it work?',
  base: 'main',
  feature: 'main',
  baseSha: 'b1',
  featureSha: 'f1',
  files: [],
  totalAdditions: 0,
  totalDeletions: 0
})

const overviews = slow<Overview>()
const sections = slow<WalkthroughSection>()
const chats = slow<{ answer: string; trail: [] }>()
const branches = slow<{ branches: []; current: string; defaultBase: string; fetched: boolean }>()
const asked: string[] = []
const saved = new Map<string, PersistedSession>()

vi.stubGlobal('window', {
  glassbox: {
    generateOverview: overviews.call,
    generateSection: sections.call,
    chat: chats.call,
    listBranches: (repoPath: string) => (asked.push(repoPath), branches.call()),
    computeTopicSnapshot: async (repoPath: string) => course(repoPath.split('/').pop()!),
    loadSession: async (key: string) => saved.get(key) ?? null,
    saveSession: async (s: PersistedSession) => void saved.set(s.key, s)
  } as unknown as GlassboxApi
})

const { useStore } = await import('../src/renderer/store')
const store = useStore.getState

async function open(repo: string) {
  useStore.setState({ repoPath: `/repos/${repo}`, base: 'main', journeyMode: 'codebase' })
  void store().startTopicJourney()
  await vi.waitFor(() => expect(store().diff?.repoPath).toBe(`/repos/${repo}`))
}
const settle = () => new Promise((r) => setTimeout(r))
const titled = (title: string): Overview => ({ ...overview, title })

beforeEach(() => {
  store().backToOnboarding()
  saved.clear()
  overviews.waiting.length = sections.waiting.length = chats.waiting.length = 0
  useStore.setState({ toasts: [] })
})

describe('leaving a course while it is still being written', () => {
  it('does not replace the course opened next', async () => {
    await open('alpha')
    store().backToOnboarding()
    await open('beta')
    overviews.waiting[1].resolve(titled('Beta'))
    await settle()
    overviews.waiting[0].resolve(titled('Alpha'))
    await settle()
    expect(store().overview?.title).toBe('Beta')
    expect(saved.get(sessionKeyOf(course('beta')))?.overview?.title).toBe('Beta')
  })

  it('keeps its lessons and errors out of the course opened next', async () => {
    await open('alpha')
    overviews.waiting[0].resolve(overview)
    await settle()
    void store().ensureSection(plan)
    void store().ensureSection({ ...plan, id: 'sec-two' })
    store().backToOnboarding()
    await open('beta')
    overviews.waiting[1].resolve(overview)
    await settle()
    sections.waiting[0].resolve(section)
    sections.waiting[1].reject(new Error('no key'))
    await settle()
    expect(store().sections).toEqual({})
    expect(store().live['sec-two']).toBeUndefined()
    expect(store().toasts).toEqual([])
  })

  it('does not block a lesson of the next course with the same id', async () => {
    await open('alpha')
    store().backToOnboarding()
    await open('beta')
    overviews.waiting[1].resolve(overview)
    await settle()
    store().handleAgentEvent({ kind: 'status', scope: plan.id, message: 'Investigating…', course: sessionKeyOf(course('alpha')) })
    void store().ensureSection(plan)
    expect(sections.waiting).toHaveLength(1)
  })

  it('does not bring an answer into a conversation that never asked', async () => {
    await open('alpha')
    void store().sendChat('What is this?')
    store().backToOnboarding()
    expect(store().chatBusy).toBe(false)
    await open('beta')
    chats.waiting[0].resolve({ answer: 'Alpha things', trail: [] })
    await settle()
    expect(store().chatHistory).toEqual([])
  })
})

it('a lesson written before "Regenerate" does not land in the new course', async () => {
  await open('alpha')
  overviews.waiting[0].resolve(overview)
  await settle()
  void store().ensureSection(plan)
  void store().regenerate()
  store().handleAgentEvent({ kind: 'status', scope: plan.id, message: 'Investigating…' })
  overviews.waiting[1].resolve(titled('New'))
  await settle()
  sections.waiting[0].resolve(section)
  await settle()
  expect(store().sections).toEqual({})
  void store().ensureSection(plan)
  expect(sections.waiting).toHaveLength(2)
})

it('a course left and reopened keeps the first version that lands', async () => {
  await open('alpha')
  store().backToOnboarding()
  await open('alpha')
  overviews.waiting[0].resolve(titled('First'))
  await settle()
  overviews.waiting[1].resolve(titled('Second'))
  await settle()
  expect(store().overview?.title).toBe('First')
})

it('a repository picked while another is being fetched gets its turn', async () => {
  useStore.setState({ repoPath: '/repos/alpha', fetchingBranches: false })
  void store().refreshBranches()
  useStore.setState({ repoPath: '/repos/beta' })
  void store().refreshBranches()
  branches.waiting[0].resolve({ branches: [], current: 'main', defaultBase: 'main', fetched: true })
  await settle()
  expect(asked).toEqual(['/repos/alpha', '/repos/beta'])
  useStore.setState({ repoPath: '/repos/alpha', fetchError: null })
  branches.waiting[1].reject(new Error('beta is offline'))
  await settle()
  expect(asked).toEqual(['/repos/alpha', '/repos/beta', '/repos/alpha'])
  expect(store().fetchError).toBeNull()
})
