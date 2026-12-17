import type { TutorIntent, TutorScreen } from '@shared/types'
import type { Strings } from './i18n'
import { grade, isTeaching, type CodeWindow, type Exercise, type Response } from './lessons'

/**
 * Describes a lesson screen to the tutor, so "why?" needs no explaining. Pure —
 * whatever the learner can see goes in, and whether they've answered yet decides
 * what the tutor may say about it.
 */

const join = (...parts: (string | undefined | null | false)[]) => parts.filter(Boolean).join('\n')

const anchor = (c: CodeWindow | undefined) => c && { file: c.file, startLine: c.startLine, endLine: c.endLine }

function pickedText(ex: Exercise, r: Response): string | undefined {
  if (r === null) return undefined
  if (ex.kind === 'choice' && typeof r === 'number') return ex.options[r]
  if (ex.kind === 'tapline' && typeof r === 'number') return `line ${r}`
  if (ex.kind === 'tapnode') return ex.diagram.nodes.find((n) => n.id === r)?.label
  if (ex.kind === 'order' && Array.isArray(r))
    return r.map((id, i) => `${i + 1}. ${ex.items.find((it) => it.id === id)?.primary ?? id}`).join('\n')
  return typeof r === 'string' ? r : undefined
}

export function screenOf(
  ex: Exercise,
  response: Response,
  lessonTitle: string,
  verdict: { answered: boolean; correct?: boolean }
): TutorScreen {
  const step = typeof response === 'number' ? response : 0
  const base = { lessonTitle, kind: ex.kind }
  const asked = {
    ...base,
    answered: verdict.answered,
    correct: verdict.answered ? verdict.correct : undefined,
    picked: pickedText(ex, response)
  }
  // Nothing to give away on a screen that only explains.
  const told = { ...base, answered: true }

  switch (ex.kind) {
    case 'idea':
      return { ...told, text: join(ex.title, ex.idea, ex.analogy, ...ex.terms.map((t) => `${t.term}: ${t.plain}`)) }
    case 'mini':
      return { ...told, text: join(ex.title, ex.caption), snippet: ex.code }
    case 'learn':
      return { ...told, text: join(ex.title, ex.body, ...(ex.bullets ?? [])) }
    case 'diagram': {
      const name = (id: string) => ex.diagram.nodes.find((n) => n.id === id)?.label ?? id
      return {
        ...told,
        text: join(
          ex.title,
          ...ex.diagram.nodes.map((n) => `${n.label}: ${n.plain}`),
          ...ex.diagram.steps.map((s, i) => `${i + 1}. ${name(s.from)} → ${name(s.to)}: ${s.label}${i + 1 === step ? ' (they are looking at this one)' : ''}`)
        )
      }
    }
    case 'walk': {
      const s = ex.steps[Math.min(step, ex.steps.length - 1)]
      return {
        ...told,
        text: join(ex.chunk.title, `They are reading lines ${s.startLine}-${s.endLine}: ${s.plain}`, s.syntax),
        code: anchor(ex.chunk)
      }
    }
    case 'trace': {
      const i = Math.min(step, ex.value.steps.length - 1)
      const s = ex.value.steps[i]
      return {
        ...told,
        text: join(ex.title, ex.value.description, `At line ${s.line}: ${s.label}`, s.exampleValue && `${ex.value.name} = ${s.exampleValue}`),
        code: anchor(ex.windows[i])
      }
    }
    case 'whatif':
      return {
        ...told,
        text: join(ex.title, ...ex.whatIf.cases.map((c) => `${c.input} → ${c.result}. ${c.why}`)),
        code: { file: ex.whatIf.file, startLine: ex.whatIf.startLine, endLine: ex.whatIf.endLine }
      }
    case 'learn-chunk':
      return { ...told, text: join(ex.chunk.title, ex.chunk.gist, ex.chunk.story.what, ex.chunk.story.fits, ex.chunk.story.gotcha), code: anchor(ex.chunk) }
    case 'choice':
      return {
        ...asked,
        text: join(ex.prompt, ex.context),
        options: ex.options,
        answer: join(ex.options[ex.correct], ex.explanation),
        code: anchor(ex.code),
        snippet: ex.snippet?.code
      }
    case 'tapline':
      return { ...asked, text: join(ex.prompt, ex.target), answer: `line ${ex.answer}`, code: anchor(ex.code) }
    case 'tapnode': {
      const hop = ex.diagram.steps[ex.step]
      const from = ex.diagram.nodes.find((n) => n.id === hop.from)
      return {
        ...asked,
        text: join(ex.prompt, `${from?.label}: ${hop.label}`),
        options: ex.diagram.nodes.map((n) => `${n.label} — ${n.plain}`),
        answer: grade(ex, null).answer
      }
    }
    case 'order':
      return { ...asked, text: ex.prompt, options: [...ex.items].map((i) => i.primary).sort(), answer: grade(ex, null).answer }
    case 'match':
      return { ...asked, text: ex.prompt, options: ex.pairs.map((p) => p.left), answer: ex.pairs.map((p) => `${p.left} = ${p.right}`).join('\n') }
    case 'blank':
      return { ...asked, text: `${ex.prompt}\n${ex.before}____${ex.after}`, options: ex.options, answer: ex.answer }
    case 'explain':
      return { ...asked, text: ex.prompt, answer: ex.answer }
  }
}

/** The one-tap questions worth offering on this screen, best first. */
export function suggestedIntents(ex: Exercise, verdict: { answered: boolean; correct?: boolean }): Exclude<TutorIntent, 'ask'>[] {
  if (isTeaching(ex)) return ['simpler', 'example']
  if (!verdict.answered) return ['hint', 'simpler']
  return verdict.correct === false ? ['why-wrong', 'simpler', 'example'] : ['example', 'simpler']
}

/** Electron wraps a failed call in plumbing nobody should have to read. */
export function cleanError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^(\w*Error):\s*/, '')
    .replace(/\s*Troubleshooting URL:[\s\S]*$/, '')
    .trim()
    .slice(0, 300)
}

/** Providers answer with JSON and status codes; say what it means and what to do. */
export function explainError(e: unknown, s: Pick<Strings, 'errKey' | 'errBusy' | 'errOffline'>): string {
  const raw = cleanError(e)
  if (/^No .*API key/i.test(raw)) return raw
  if (/\b(401|403)\b|api[ _-]?key|unauthori[sz]ed|authentication|permission.?denied/i.test(raw)) return s.errKey
  if (/\b(429|503|529)\b|rate.?limit|quota|overloaded|resource.?exhausted/i.test(raw)) return s.errBusy
  if (/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network|connection error/i.test(raw)) return s.errOffline
  return raw
}
