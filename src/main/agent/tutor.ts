import type { AgentEvent, DiffSummary, TutorRequest } from '@shared/types'
import { getSettings } from '../store/settings.js'
import { showFile } from '../git/diff.js'
import { languageBrief } from './language.js'
import { makeModel } from './model.js'
import { textOf, tutorMessages, tutorSystemPrompt } from './tutor-prompt.js'

/**
 * The in-lesson tutor. Unlike the rest of the agent this is one plain streamed
 * model call, no tools: everything it needs is on the learner's screen, and a
 * hint that takes a minute of repo investigation is not a hint. Questions that
 * do need the repo go through `askWhy`, from a button under the reply.
 */

const running = new Map<string, AbortController>()
const TIMEOUT_MS = 90_000
/** Lines around the block on screen, so "where does this come from?" has a chance. */
const CONTEXT_LINES = 12

export function cancelTutor(id: string): void {
  running.get(id)?.abort()
}

async function codeOnScreen(diff: DiffSummary, req: TutorRequest): Promise<string> {
  const c = req.screen.code
  if (!c) return ''
  const text = await showFile(diff.repoPath, diff.featureSha || diff.feature, c.file)
  if (!text) return ''
  const lines = text.split('\n')
  const from = Math.max(1, c.startLine - CONTEXT_LINES)
  const to = Math.min(lines.length, c.endLine + CONTEXT_LINES)
  return lines
    .slice(from - 1, to)
    .map((l, i) => {
      const n = from + i
      return `${n >= c.startLine && n <= c.endLine ? '>' : ' '} ${n}\t${l}`
    })
    .join('\n')
}

export async function askTutor(diff: DiffSummary, req: TutorRequest, emit: (e: AgentEvent) => void): Promise<string> {
  const scope = `tutor:${req.id}`
  const abort = new AbortController()
  running.set(req.id, abort)
  const timer = setTimeout(() => abort.abort(new Error('The tutor took too long to answer.')), TIMEOUT_MS)
  let reply = ''
  try {
    const settings = await getSettings()
    const [model, code] = await Promise.all([makeModel(settings), codeOnScreen(diff, req)])
    const system = tutorSystemPrompt(req, code) + languageBrief(settings)
    const stream = await model.stream(tutorMessages(req, system), { signal: abort.signal })
    for await (const chunk of stream) {
      if (abort.signal.aborted) break
      const text = textOf(chunk.content)
      if (!text) continue
      reply += text
      emit({ kind: 'token', scope, text })
    }
  } catch (e) {
    // A reply the learner stopped is a short reply, not a failure. A timeout is one.
    if (!abort.signal.aborted) throw e
  } finally {
    clearTimeout(timer)
    running.delete(req.id)
  }
  const reason = abort.signal.reason
  if (!reply.trim() && abort.signal.aborted && reason instanceof Error && reason.name !== 'AbortError') throw reason
  if (!reply.trim() && !abort.signal.aborted) throw new Error('The model sent back an empty reply.')
  return reply
}
