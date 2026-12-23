import { contextBridge, ipcRenderer } from 'electron'
import type {
  AgentEvent,
  ChatMessage,
  CodeAnchor,
  DiffSummary,
  GlassboxApi,
  PersistedSession,
  SectionPlan,
  Settings
} from '@shared/types'
import type { PullProgress } from '@shared/local-models'

const api: GlassboxApi = {
  platform: process.platform,
  appStore: process.mas === true,
  pickRepo: () => ipcRenderer.invoke('repo:pick'),
  listBranches: (repoPath, doFetch) => ipcRenderer.invoke('repo:branches', repoPath, doFetch),
  computeDiff: (repoPath, base, feature) => ipcRenderer.invoke('repo:diff', repoPath, base, feature),
  computeTopicSnapshot: (repoPath, topic, branch) =>
    ipcRenderer.invoke('repo:topic', repoPath, topic, branch),
  readFileContent: (repoPath, ref, file) => ipcRenderer.invoke('repo:file', repoPath, ref, file),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s: Settings) => ipcRenderer.invoke('settings:save', s),
  testModel: () => ipcRenderer.invoke('settings:test'),
  listModels: (s: Settings) => ipcRenderer.invoke('models:list', s),
  localStatus: () => ipcRenderer.invoke('local:status'),
  pullModel: (model: string) => ipcRenderer.invoke('local:pull', model),
  cancelPull: () => ipcRenderer.invoke('local:pull:cancel'),
  onPullProgress: (cb: (p: PullProgress) => void) => {
    const listener = (_e: unknown, p: PullProgress) => cb(p)
    ipcRenderer.on('local:pull:progress', listener)
    return () => ipcRenderer.removeListener('local:pull:progress', listener)
  },

  generateOverview: (diff: DiffSummary) => ipcRenderer.invoke('agent:overview', diff),
  generateSection: (diff: DiffSummary, plan: SectionPlan) => ipcRenderer.invoke('agent:section', diff, plan),
  askWhy: (diff: DiffSummary, question: string, context: string) =>
    ipcRenderer.invoke('agent:why', diff, question, context),
  explainDeeper: (diff: DiffSummary, anchor: CodeAnchor, current: string) =>
    ipcRenderer.invoke('agent:deeper', diff, anchor, current),
  chat: (diff: DiffSummary, history: ChatMessage[], question: string, context?: string) =>
    ipcRenderer.invoke('agent:chat', diff, history, question, context),
  scoreAnswer: (diff, question, reference, userAnswer, level) =>
    ipcRenderer.invoke('agent:score', diff, question, reference, userAnswer, level),
  assessFinding: (diff, anchor, note) => ipcRenderer.invoke('agent:assess', diff, anchor, note),
  generateReview: (diff, decision, notes) => ipcRenderer.invoke('agent:review', diff, decision, notes),

  askTutor: (diff, request) => ipcRenderer.invoke('agent:tutor', diff, request),
  cancelTutor: (id) => ipcRenderer.invoke('agent:tutor:cancel', id),

  listCourses: () => ipcRenderer.invoke('session:list'),
  loadSession: (key: string) => ipcRenderer.invoke('session:load', key),
  saveSession: (session: PersistedSession) => ipcRenderer.invoke('session:save', session),

  onAgentEvent: (cb: (event: AgentEvent) => void) => {
    const listener = (_e: unknown, event: AgentEvent) => cb(event)
    ipcRenderer.on('agent:event', listener)
    return () => ipcRenderer.removeListener('agent:event', listener)
  },

  onAiConsentRequest: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('ai:consent', listener)
    return () => ipcRenderer.removeListener('ai:consent', listener)
  },
  answerAiConsent: (ok: boolean) => ipcRenderer.invoke('ai:consent:answer', ok)
}

contextBridge.exposeInMainWorld('glassbox', api)
