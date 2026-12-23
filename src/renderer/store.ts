import { say, strings } from './lib/i18n'
import { explainError } from './lib/errors'
import { create } from 'zustand'
import * as Sentry from '@sentry/electron/renderer'
import { useGame } from './game/store'
import { CODEBASE_TOPIC, sessionKeyOf } from '@shared/types'
import type {
  AgentEvent,
  BranchInfo,
  ChatMessage,
  CourseSummary,
  DiffSummary,
  Overview,
  ScoreResult,
  SectionPlan,
  Settings,
  TrailEntry,
  UserFinding,
  WalkthroughSection
} from '@shared/types'

let _toastSeq = 0

export interface SelfCheckResult {
  guess: string
  /** null when the model couldn't be reached; `noScore` says why. */
  score: ScoreResult | null
  noScore?: string
}

export interface ChallengeResult {
  code: string
  score: ScoreResult | null
  noScore?: string
  hintsUsed: number
}

export type Depth = 'gist' | 'deep'
export type ViewMode = 'guided' | 'presentation' | 'scroll'

export interface LiveScope {
  status: string
  trail: TrailEntry[]
  busy: boolean
  error?: string
}

interface ActiveTrace {
  sectionId: string
  valueId: string
}

/** 'codebase' is a topic journey whose question is the whole repository. */
export type JourneyChoice = 'codebase' | 'pr' | 'topic'

interface State {
  // navigation
  screen: 'onboarding' | 'walkthrough'
  settingsOpen: boolean
  chatOpen: boolean

  // repo selection
  repoPath: string | null
  branches: BranchInfo[]
  base: string
  feature: string
  busyDiff: boolean
  /** A `git fetch` + re-list is in flight (kicked off on repo pick, or by the picker's fetch button). */
  fetchingBranches: boolean
  /** Unix ms of the last successful fetch, so the picker can show how stale the remote data is. */
  fetchedAt: number | null
  /** Why the last fetch failed (offline, no remote), if it did. */
  fetchError: string | null

  // how the next journey starts: compare two branches, or explore a topic/question
  journeyMode: JourneyChoice
  topic: string

  /** Saved courses the start screen offers to pick up again. */
  courses: CourseSummary[]

  // settings
  settings: Settings | null

  // walkthrough data
  diff: DiffSummary | null
  overview: Overview | null
  sections: Record<string, WalkthroughSection>
  walked: string[]
  findings: UserFinding[]

  // interaction state
  depth: Depth
  viewMode: ViewMode
  slideIndex: number // 0 = overview, 1..N = sections[n-1]
  activeTrace: ActiveTrace | null
  selfCheckRevealed: string[] // chunk/section ids revealed
  selfCheckResults: Record<string, SelfCheckResult> // persisted per section across nav
  challengeResults: Record<string, ChallengeResult> // coding-challenge attempts per section
  openSections: Record<string, boolean>

  // live agent telemetry, keyed by scope (section id, "overview", "chat", ...)
  live: Record<string, LiveScope>

  // non-blocking error toasts
  toasts: Array<{ id: string; message: string }>
  addToast: (message: string) => void
  dismissToast: (id: string) => void

  // retry a failed section without clearing the rest of the walkthrough
  retrySection: (plan: SectionPlan) => Promise<void>

  // chat
  chatHistory: ChatMessage[]
  chatBusy: boolean
  /** What the user is currently looking at, threaded into Ask so "this/here" resolves. */
  chatContext: string | null

  error: string | null

  // actions
  init: () => Promise<void>
  setSettings: (s: Settings) => void
  saveSettings: (s: Settings) => Promise<void>
  openSettings: (open: boolean) => void
  localSetupOpen: boolean
  openLocalSetup: (open: boolean) => void

  pickRepo: () => Promise<void>
  /** Re-read the branch list; `doFetch` updates remote-tracking refs first. */
  refreshBranches: (doFetch?: boolean) => Promise<void>
  setBase: (b: string) => void
  setFeature: (f: string) => void
  setJourneyMode: (m: JourneyChoice) => void
  loadCourses: () => Promise<void>
  resumeCourse: (key: string) => Promise<void>
  setTopic: (t: string) => void
  startWalkthrough: () => Promise<void>
  startTopicJourney: () => Promise<void>
  backToOnboarding: () => void
  regenerate: () => Promise<void>
  resetAll: () => void

  ensureOverview: () => Promise<void>
  ensureSection: (plan: SectionPlan) => Promise<void>
  markWalked: (id: string) => void
  setSelfCheckResult: (sectionId: string, result: SelfCheckResult) => void
  setChallengeResult: (sectionId: string, result: ChallengeResult) => void
  setSectionOpen: (id: string, open: boolean) => void
  setViewMode: (m: ViewMode) => void
  setSlide: (n: number) => void
  setDepth: (d: Depth) => void
  setActiveTrace: (t: ActiveTrace | null) => void
  revealSelfCheck: (id: string) => void

  setChatOpen: (open: boolean) => void
  setChatContext: (ctx: string | null) => void
  sendChat: (q: string) => Promise<void>

  addFinding: (f: UserFinding) => void

  handleAgentEvent: (e: AgentEvent) => void
}

function persist(get: () => State) {
  const s = get()
  if (!s.diff) return
  const key = sessionKeyOf(s.diff)
  window.glassbox.saveSession({
    key,
    repoPath: s.diff.repoPath,
    diff: s.diff,
    base: s.base,
    feature: s.feature,
    overview: s.overview ?? undefined,
    sections: s.sections,
    walked: s.walked,
    findings: s.findings,
    updatedAt: Date.now()
  }).catch((e) => {
    Sentry.captureException(e, { extra: { scope: 'saveSession' } })
    get().addToast(say('Could not save your progress — check free disk space.', 'Dein Fortschritt ließ sich nicht speichern — prüf den freien Speicherplatz.'))
  })
}

/** The checked-out branch — unless that's the base itself, then the most recently touched other one. */
function defaultFeature(branches: BranchInfo[], current: string, base: string): string {
  if (current && current !== base) return current
  const others = branches.filter((b) => b.name !== base && b.short !== base)
  const latest = others.reduce<BranchInfo | null>((a, b) => (!a || b.committedAt > a.committedAt ? b : a), null)
  return latest?.name ?? (current || branches[0]?.name || '')
}

export const useStore = create<State>((set, get) => {
  // Generating takes minutes. By the time a result lands the reader may have
  // opened another course or thrown this one away, and ids like "sec-auth"
  // repeat across courses — so whoever waits for a result checks first whether
  // it still belongs to what's open.
  let discarded = 0
  const trackCourse = (diff: DiffSummary): (() => boolean) => {
    const key = sessionKeyOf(diff)
    const before = discarded
    return () => {
      const now = get().diff
      return discarded === before && !!now && sessionKeyOf(now) === key
    }
  }

  // The branch picker says so itself when its own fetch failed.
  const mentionLocalOnly = (diff: DiffSummary) => {
    if (!diff.localOnly || get().fetchError) return
    get().addToast(say("Couldn't reach origin, so this course uses the code already on your machine.", 'origin war nicht erreichbar — der Kurs nimmt den Stand, der schon auf deinem Rechner liegt.'))
  }

  // Shared journey entry: restore any cached session for this exact diff/topic
  // and switch to the walkthrough screen.
  const enterJourney = async (diff: DiffSummary) => {
    const key = sessionKeyOf(diff)
    const saved = await window.glassbox.loadSession(key)
    // Point the game's one-shot flags (quizzes solved, vaults cracked, chests
    // opened) at THIS walkthrough. Section ids like "sec-auth" and quiz ids
    // like "q1" repeat across repos, so an unscoped profile would open a fresh
    // walkthrough with everything already played.
    useGame.getState().setScope(key)
    set({
      diff,
      repoPath: diff.repoPath,
      screen: 'walkthrough',
      busyDiff: false,
      // Keep the endpoint refs in sync with the diff — PokeableCode renders
      // files at `feature` and persist() records base/feature, and a topic
      // journey pins both to the repo's current branch rather than the selects.
      base: diff.base,
      feature: diff.feature,
      overview: saved?.overview ?? null,
      sections: saved?.sections ?? {},
      walked: saved?.walked ?? [],
      findings: saved?.findings ?? [],
      live: {},
      chatHistory: [],
      chatBusy: false,
      openSections: {},
      slideIndex: 0,
      selfCheckResults: {},
      challengeResults: {}
    })
    if (!get().overview) {
      await get().ensureOverview()
    }
  }

  return {
  screen: 'onboarding',
  settingsOpen: false,
  chatOpen: false,

  repoPath: null,
  branches: [],
  base: '',
  feature: '',
  busyDiff: false,
  fetchingBranches: false,
  fetchedAt: null,
  fetchError: null,

  journeyMode: 'codebase',
  topic: '',
  courses: [],

  settings: null,

  diff: null,
  overview: null,
  sections: {},
  walked: [],
  findings: [],

  depth: 'deep',
  viewMode: 'guided',
  slideIndex: 0,
  activeTrace: null,
  selfCheckRevealed: [],
  selfCheckResults: {},
  challengeResults: {},
  openSections: {},

  live: {},

  toasts: [],
  addToast(message) {
    const id = String(++_toastSeq)
    set((s) => ({ toasts: [...s.toasts, { id, message: message.slice(0, 200) }] }))
    setTimeout(() => get().dismissToast(id), 6000)
  },
  dismissToast(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },

  chatHistory: [],
  chatBusy: false,
  chatContext: null,

  error: null,

  async init() {
    const settings = await window.glassbox.getSettings()
    set({ settings })
  },

  setSettings(s) {
    set({ settings: s })
  },
  async saveSettings(s) {
    const saved = await window.glassbox.saveSettings(s)
    set({ settings: saved })
  },
  openSettings(open) {
    set({ settingsOpen: open })
  },
  localSetupOpen: false,
  openLocalSetup(open) {
    set({ localSetupOpen: open })
  },

  async pickRepo() {
    const repoPath = await window.glassbox.pickRepo()
    if (!repoPath) return
    set({ repoPath, error: null, branches: [], base: '', feature: '', fetchedAt: null, fetchError: null })
    try {
      // List local refs first so the picker is usable immediately — `git fetch`
      // on a big repo takes seconds, and the branches someone wants are usually
      // already local. The fetch then lands in the background and re-lists.
      const { branches, current, defaultBase } = await window.glassbox.listBranches(repoPath, false)
      set({ branches, feature: defaultFeature(branches, current, defaultBase), base: defaultBase })
      if (branches.length === 0)
        set({ error: say('This repository has no commits yet. Make the first one, then pick it again.', 'In diesem Repo gibt es noch keine Commits. Mach den ersten und wähl es dann nochmal aus.') })
    } catch (e) {
      const why = explainError(e, strings())
      set({ error: say(`Not a git repo or no branches: ${why}`, `Kein Git-Repo oder keine Branches: ${why}`) })
      return
    }
    void get().refreshBranches(true)
  },

  async refreshBranches(doFetch = true) {
    const { repoPath } = get()
    if (!repoPath || get().fetchingBranches) return
    set({ fetchingBranches: true })
    try {
      const res = await window.glassbox.listBranches(repoPath, doFetch)
      // A fetch takes seconds; if the user picked a different repo meanwhile,
      // this result belongs to the old one and must not overwrite the new list.
      if (get().repoPath !== repoPath) {
        set({ fetchingBranches: false })
        return void get().refreshBranches(doFetch) // the new one was turned away while this ran
      }
      // Only fall back to defaults when the picked branch vanished (deleted,
      // pruned) — a refresh must never silently re-point a deliberate choice.
      const names = new Set(res.branches.map((b) => b.name))
      const { base, feature } = get()
      set({
        branches: res.branches,
        base: names.has(base) ? base : res.defaultBase,
        feature: names.has(feature) ? feature : defaultFeature(res.branches, res.current, res.defaultBase),
        fetchedAt: res.fetched ? res.fetchedAt : get().fetchedAt,
        fetchError: res.fetchError,
        fetchingBranches: false
      })
    } catch (e) {
      set({ fetchingBranches: false })
      if (get().repoPath !== repoPath) return void get().refreshBranches(doFetch)
      set({ fetchError: explainError(e, strings()) })
    }
  },

  setBase(b) {
    set({ base: b })
  },
  setFeature(f) {
    set({ feature: f })
  },
  setJourneyMode(m) {
    set({ journeyMode: m, error: null })
  },
  async loadCourses() {
    try {
      set({ courses: await window.glassbox.listCourses() })
    } catch (e) {
      // The list is a shortcut; starting a course works without it.
      Sentry.captureException(e, { extra: { scope: 'listCourses' } })
    }
  },
  async resumeCourse(key) {
    set({ busyDiff: true, error: null })
    try {
      const saved = await window.glassbox.loadSession(key)
      if (!saved?.diff) throw new Error(say('That course could not be opened. Start it again from its repository.', 'Dieser Kurs lässt sich nicht öffnen. Starte ihn aus seinem Repository neu.'))
      await enterJourney(saved.diff)
    } catch (e) {
      Sentry.captureException(e, { extra: { scope: 'resumeCourse' } })
      set({ busyDiff: false, error: explainError(e, strings()) })
    }
  },
  setTopic(t) {
    set({ topic: t })
  },

  async startWalkthrough() {
    const { repoPath, base, feature } = get()
    if (!repoPath || !base || !feature) return
    if (base === feature) {
      set({ error: say('Pick two different branches (base and feature).', 'Wähl zwei verschiedene Branches (Basis und Feature).') })
      return
    }
    set({ busyDiff: true, error: null })
    try {
      const diff = await window.glassbox.computeDiff(repoPath, base, feature)
      if (diff.files.length === 0) {
        set({ busyDiff: false, error: say(`No changes between ${base} and ${feature}.`, `Keine Unterschiede zwischen ${base} und ${feature}.`) })
        return
      }
      mentionLocalOnly(diff)
      await enterJourney(diff)
    } catch (e) {
      Sentry.captureException(e, { extra: { scope: 'startWalkthrough' } })
      set({ busyDiff: false, error: explainError(e, strings()) })
    }
  },

  async startTopicJourney() {
    const { repoPath, base, journeyMode } = get()
    const topic = journeyMode === 'codebase' ? CODEBASE_TOPIC : get().topic
    if (!repoPath || !topic.trim()) return
    if (!base) {
      set({ error: say('Pick a branch to learn from.', 'Wähl einen Branch zum Lernen.') })
      return
    }
    set({ busyDiff: true, error: null })
    try {
      const diff = await window.glassbox.computeTopicSnapshot(repoPath, topic, base)
      mentionLocalOnly(diff)
      await enterJourney(diff)
    } catch (e) {
      Sentry.captureException(e, { extra: { scope: 'startTopicJourney' } })
      set({ busyDiff: false, error: explainError(e, strings()) })
    }
  },

  // not in the public interface but used internally
  async ensureOverview() {
    const { diff } = get()
    if (!diff) return
    const stillOpen = trackCourse(diff)
    // Clear any stale error so the spinner shows immediately when retrying.
    set((s) => ({ live: { ...s.live, overview: { status: 'Starting…', trail: [], busy: true, error: undefined } } }))
    try {
      const overview = await window.glassbox.generateOverview(diff)
      // Left and reopened meanwhile? Then two runs are racing, and the first one to land is in use.
      if (!stillOpen() || get().overview) return
      set((s) => ({ overview, live: { ...s.live, overview: { status: '', trail: [], busy: false } } }))
      persist(get)
    } catch (e) {
      const err = e as Error
      Sentry.captureException(err, { extra: { scope: 'overview' } })
      if (!stillOpen() || get().overview) return
      const why = explainError(err, strings())
      get().addToast(say(`Overview failed: ${why}`, `Der Überblick hat nicht geklappt: ${why}`))
      set((s) => ({
        live: { ...s.live, overview: { ...(s.live.overview ?? { status: '', trail: [] }), busy: false, error: why } }
      }))
    }
  },

  backToOnboarding() {
    useGame.getState().setScope('')
    set({ screen: 'onboarding', diff: null, overview: null, sections: {}, walked: [], findings: [], live: {}, chatHistory: [], chatBusy: false, chatContext: null, openSections: {}, slideIndex: 0, selfCheckResults: {}, challengeResults: {} })
  },

  // Discard the cached AI walkthrough for the current branches and re-run it.
  async regenerate() {
    if (!get().diff) return
    // The old sections are gone, so their play state must go too — the agent
    // reuses ids like "sec-auth"/"q1", which would otherwise land pre-solved.
    useGame.getState().clearScope()
    discarded++
    set({ overview: null, sections: {}, walked: [], findings: [], live: {}, chatHistory: [], chatBusy: false, openSections: {}, slideIndex: 0, selfCheckResults: {}, challengeResults: {} })
    persist(get) // overwrite the cached session so a reopen also regenerates
    await get().ensureOverview()
  },

  // Full clean slate: wipe the cached walkthrough for these branches, then
  // return to onboarding. (The game profile is reset separately by the caller.)
  resetAll() {
    if (get().diff) {
      discarded++
      set({ overview: null, sections: {}, walked: [], findings: [] })
      persist(get)
    }
    get().backToOnboarding()
  },

  async ensureSection(plan) {
    const { sections, live, diff } = get()
    if (!diff) return
    if (sections[plan.id]) return
    if (live[plan.id]?.busy) return
    const stillOpen = trackCourse(diff)
    // Clear any stale error so the spinner shows immediately when retrying.
    set((s) => ({ live: { ...s.live, [plan.id]: { status: 'Starting…', trail: [], busy: true, error: undefined } } }))
    try {
      const section = await window.glassbox.generateSection(diff, plan)
      if (!stillOpen() || get().sections[plan.id]) return
      set((s) => ({
        sections: { ...s.sections, [plan.id]: section },
        live: { ...s.live, [plan.id]: { status: '', trail: [], busy: false } }
      }))
      persist(get)
    } catch (e) {
      const err = e as Error
      // No section title here: it is written by the model from the user's own
      // code, and telemetry should not carry anything out of their repository.
      Sentry.captureException(err, { extra: { scope: 'section' } })
      if (!stillOpen() || get().sections[plan.id]) return
      const why = explainError(err, strings())
      get().addToast(say(`"${plan.title}" failed: ${why}`, `„${plan.title}“ hat nicht geklappt: ${why}`))
      set((s) => ({
        live: {
          ...s.live,
          [plan.id]: { ...(s.live[plan.id] ?? { status: '', trail: [] }), busy: false, error: why }
        }
      }))
    }
  },

  retrySection: async (plan) => {
    // Clear only this section's error state and re-trigger loading.
    set((s) => {
      const newLive = { ...s.live }
      delete newLive[plan.id]
      return { live: newLive }
    })
    await get().ensureSection(plan)
  },

  markWalked(id) {
    set((s) => (s.walked.includes(id) ? s : { walked: [...s.walked, id] }))
    persist(get)
  },

  setSelfCheckResult(sectionId, result) {
    set((s) => ({ selfCheckResults: { ...s.selfCheckResults, [sectionId]: result } }))
  },

  setChallengeResult(sectionId, result) {
    set((s) => ({ challengeResults: { ...s.challengeResults, [sectionId]: result } }))
  },

  setSectionOpen(id, open) {
    set((s) => ({ openSections: { ...s.openSections, [id]: open } }))
  },

  setViewMode(m) {
    set({ viewMode: m })
  },
  setSlide(n) {
    const count = (get().overview?.sections.length ?? 0) + 1
    set({ slideIndex: Math.max(0, Math.min(count - 1, n)) })
  },

  setDepth(d) {
    set({ depth: d })
  },
  setActiveTrace(t) {
    set({ activeTrace: t })
  },
  revealSelfCheck(id) {
    set((s) => (s.selfCheckRevealed.includes(id) ? s : { selfCheckRevealed: [...s.selfCheckRevealed, id] }))
  },

  setChatOpen(open) {
    set({ chatOpen: open })
  },
  setChatContext(ctx) {
    set({ chatContext: ctx })
  },

  addFinding(f) {
    set((s) => ({ findings: [...s.findings, f] }))
    persist(get)
  },

  async sendChat(q) {
    const { diff, chatHistory, chatContext } = get()
    if (!diff || !q.trim()) return
    const asked: ChatMessage = { role: 'user', content: q }
    set({ chatHistory: [...chatHistory, asked], chatBusy: true })
    set((s) => ({ live: { ...s.live, chat: { status: 'Looking into it…', trail: [], busy: true } } }))
    try {
      const { answer, trail } = await window.glassbox.chat(diff, chatHistory, q, chatContext ?? undefined)
      // The conversation was cleared (another course, a fresh start): nobody is waiting for this.
      if (!get().chatHistory.includes(asked)) return
      set((s) => ({
        chatHistory: [...s.chatHistory, { role: 'assistant', content: answer, trail }],
        chatBusy: false
      }))
    } catch (e) {
      Sentry.captureException(e, { extra: { scope: 'chat' } })
      if (!get().chatHistory.includes(asked)) return
      set((s) => ({
        chatHistory: [...s.chatHistory, { role: 'assistant', content: say('Sorry — ', 'Das ging schief: ') + explainError(e, strings()) }],
        chatBusy: false
      }))
    }
  },

  handleAgentEvent(e) {
    // Streamed words go straight to whoever asked (the tutor listens itself);
    // through here they'd re-render the whole app once per token.
    if (e.kind === 'token') return
    const { diff } = get()
    if (!diff || (e.course && e.course !== sessionKeyOf(diff))) return
    set((s) => {
      // Only for what was started here. A run from before "Regenerate" still
      // reports in, and would mark a section as busy that nobody is building.
      const cur = s.live[e.scope]
      if (!cur) return s
      const next: LiveScope = { ...cur }
      if (e.kind === 'status') next.status = e.message
      else if (e.kind === 'tool') next.trail = [...cur.trail, e.entry]
      else if (e.kind === 'error') {
        next.busy = false
        next.error = e.message
        // These errors may already be captured in ensureSection/ensureOverview catch blocks,
        // but stream-level errors (e.g. tool failures) may only arrive here.
        Sentry.captureMessage(e.message, { level: 'error', extra: { scope: e.scope } })
        // Show a non-blocking toast; addToast is called outside set() to avoid
        // nested state mutation.
        setTimeout(() => get().addToast(e.message), 0)
      }
      return { live: { ...s.live, [e.scope]: next } }
    })
  }
  }
})
