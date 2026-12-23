import { ipcMain, dialog, BrowserWindow } from 'electron'
import * as Sentry from '@sentry/electron/main'

// Wraps ipcMain.handle so any unhandled exception is captured by Sentry
// before it propagates to the renderer as a rejected invoke().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function handle(channel: string, fn: (...args: any[]) => any): void {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await fn(event, ...args)
    } catch (err) {
      Sentry.captureException(err, { extra: { ipcChannel: channel } })
      throw err
    }
  })
}
import { sessionKeyOf } from '@shared/types'
import type {
  AgentEvent,
  ChatMessage,
  CodeAnchor,
  DiffSummary,
  PersistedSession,
  ReviewDecision,
  Settings,
  SectionPlan,
  LearnerLevel,
  TutorRequest
} from '@shared/types'
import { listBranches, computeDiff, computeTopicSnapshot, showFile } from './git/diff.js'
import { getSettings, saveSettings } from './store/settings.js'
import { listCourses, loadSession, saveSession } from './store/cache.js'
import { rememberFolder } from './store/bookmarks.js'
import { makeModel } from './agent/model.js'
import { requireAiConsent, answerAiConsent } from './agent/consent.js'
import { listModels } from './agent/catalog.js'
import { cancelPull, localStatus, pullModel } from './agent/local.js'
import {
  generateOverview,
  generateSection,
  askWhy,
  chat,
  explainDeeper,
  scoreAnswer,
  assessFinding,
  generateReview
} from './agent/agent.js'

import { askTutor, cancelTutor } from './agent/tutor.js'

/** A call that sends the reader's code to the model, so it asks for permission first. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function handleAi(channel: string, fn: (...args: any[]) => any): void {
  handle(channel, async (event, ...args) => {
    await requireAiConsent(event.sender)
    return fn(event, ...args)
  })
}

function emitter(diff: DiffSummary): (e: AgentEvent) => void {
  const course = sessionKeyOf(diff)
  return (e) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('agent:event', { ...e, course })
    }
  }
}

export function registerIpc(): void {
  handle('repo:pick', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Choose a git repository',
      properties: ['openDirectory'],
      // Mac App Store build: lets a saved course reopen this folder after a restart.
      securityScopedBookmarks: process.mas === true
    })
    const folder = res.filePaths[0]
    if (res.canceled || !folder) return null
    rememberFolder(folder, res.bookmarks?.[0])
    return folder
  })

  handle('repo:branches', async (_e, repoPath: string, doFetch?: boolean) =>
    listBranches(repoPath, doFetch ?? true)
  )

  handle('repo:diff', async (_e, repoPath: string, base: string, feature: string) =>
    computeDiff(repoPath, base, feature)
  )

  handle('repo:topic', async (_e, repoPath: string, topic: string, branch?: string) =>
    computeTopicSnapshot(repoPath, topic, branch)
  )

  handle('repo:file', async (_e, repoPath: string, ref: string, file: string) =>
    showFile(repoPath, ref, file)
  )

  handle('settings:get', async () => getSettings())
  handle('settings:save', async (_e, s: Settings) => saveSettings(s))
  // Takes the draft settings rather than reading the saved ones, so the list
  // reflects a key or endpoint the reader typed a moment ago.
  handle('models:list', async (_e, draft: Settings) => listModels(draft))

  handle('local:status', async () => localStatus(await getSettings()))
  // Not through handle(): a full disk or a lost connection is nothing to report as a crash.
  ipcMain.handle('local:pull', async (event, model: string) =>
    pullModel(await getSettings(), model, (p) => {
      if (!event.sender.isDestroyed()) event.sender.send('local:pull:progress', p)
    })
  )
  handle('local:pull:cancel', async () => cancelPull())

  handle('settings:test', async () => {
    try {
      const model = await makeModel(await getSettings())
      const res = await model.invoke('Reply with the single word: ready')
      const text = typeof res.content === 'string' ? res.content : JSON.stringify(res.content)
      return { ok: true, message: `Model responded: ${text.slice(0, 80)}` }
    } catch (e) {
      Sentry.captureException(e, { extra: { source: 'settings:test' } })
      return { ok: false, message: (e as Error).message }
    }
  })

  handleAi('agent:overview', async (_e, diff: DiffSummary) => generateOverview(diff, emitter(diff)))
  handleAi('agent:section', async (_e, diff: DiffSummary, plan: SectionPlan) =>
    generateSection(diff, plan, emitter(diff))
  )
  handleAi('agent:why', async (_e, diff: DiffSummary, question: string, context: string) =>
    askWhy(diff, question, context, emitter(diff))
  )
  handleAi('agent:deeper', async (_e, diff: DiffSummary, anchor: CodeAnchor, current: string) =>
    explainDeeper(diff, anchor, current, emitter(diff))
  )
  handleAi('agent:chat', async (_e, diff: DiffSummary, history: ChatMessage[], question: string, context?: string) =>
    chat(diff, history, question, emitter(diff), context)
  )
  handleAi(
    'agent:score',
    async (_e, diff: DiffSummary, question: string, reference: string, userAnswer: string, level?: LearnerLevel) =>
      scoreAnswer(diff, question, reference, userAnswer, emitter(diff), level)
  )
  handleAi('agent:assess', async (_e, diff: DiffSummary, anchor: CodeAnchor, note: string) =>
    assessFinding(diff, anchor, note, emitter(diff))
  )
  handleAi('agent:review', async (_e, diff: DiffSummary, decision: ReviewDecision, notes: string) =>
    generateReview(diff, decision, notes, emitter(diff))
  )

  handleAi('agent:tutor', async (_e, diff: DiffSummary, request: TutorRequest) => askTutor(diff, request, emitter(diff)))
  handle('agent:tutor:cancel', async (_e, id: string) => cancelTutor(id))

  handle('ai:consent:answer', async (_e, ok: boolean) => answerAiConsent(ok))

  handle('session:list', async () => listCourses())
  handle('session:load', async (_e, key: string) => loadSession(key))
  handle('session:save', async (_e, session: PersistedSession) => saveSession(session))
}
