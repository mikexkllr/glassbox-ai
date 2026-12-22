import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import type { LearnerLevel, TutorIntent, TutorScreen } from '@shared/types'
import { useStore } from '../../store'
import { useStrings } from '../../lib/i18n'
import { explainError } from '../../lib/errors'
import { suggestedIntents } from '../../lib/tutor'
import { isTeaching, type Exercise } from '../../lib/lessons'
import { cn } from '../../lib/files'
import Glint from './Glint'
import { RichText } from './ui'

export interface TutorTurn {
  role: 'user' | 'assistant'
  content: string
  /** Set on a reply that failed: what to ask again. */
  failed?: { intent: TutorIntent; question: string }
}

export interface TutorState {
  turns: TutorTurn[]
  busy: boolean
  ask: (intent: TutorIntent, question?: string) => Promise<void>
  /** Slow path: the full agent reads the repository to answer the last question. */
  digInRepo: () => Promise<void>
  stop: () => void
}

/**
 * The conversation with Glint for one lesson. Lives in the player, not the
 * panel, so closing the panel doesn't lose it and a reply keeps arriving.
 */
export function useTutor(screen: TutorScreen | null, level: LearnerLevel): TutorState {
  const t = useStrings()
  const diff = useStore((s) => s.diff)
  const [turns, setTurns] = useState<TutorTurn[]>([])
  const [busy, setBusy] = useState(false)
  const current = useRef<string | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const off = window.glassbox.onAgentEvent((e) => {
      if (e.kind !== 'token' || !current.current || e.scope !== `tutor:${current.current}`) return
      setTurns((ts) => {
        const last = ts[ts.length - 1]
        return last?.role === 'assistant' ? [...ts.slice(0, -1), { ...last, content: last.content + e.text }] : ts
      })
    })
    return () => {
      alive.current = false
      off()
      if (current.current) void window.glassbox.cancelTutor(current.current)
    }
  }, [])

  const replaceLast = (turn: TutorTurn) => alive.current && setTurns((ts) => [...ts.slice(0, -1), turn])

  const label = (intent: TutorIntent, question: string) => (intent === 'ask' ? question : t.tutorIntents[intent])

  const ask = async (intent: TutorIntent, question = '') => {
    if (!diff || !screen || busy || (intent === 'ask' && !question.trim())) return
    const id = crypto.randomUUID()
    current.current = id
    const history = turns.filter((x) => !x.failed && x.content.trim()).map(({ role, content }) => ({ role, content }))
    // Asking again after a failure replaces the failed exchange instead of stacking it.
    setTurns((ts) => {
      const keep = ts[ts.length - 1]?.failed ? ts.slice(0, -2) : ts
      return [...keep, { role: 'user', content: label(intent, question) }, { role: 'assistant', content: '' }]
    })
    setBusy(true)
    try {
      const reply = await window.glassbox.askTutor(diff, { id, intent, question, level, screen, history })
      replaceLast({ role: 'assistant', content: reply || t.tutorStopped })
    } catch (e) {
      replaceLast({ role: 'assistant', content: explainError(e, t), failed: { intent, question } })
    }
    if (current.current === id) current.current = null
    if (alive.current) setBusy(false)
  }

  const digInRepo = async () => {
    if (!diff || !screen || busy) return
    const question = [...turns].reverse().find((x) => x.role === 'user' && x.content !== t.tutorDig)?.content
    if (!question) return
    setBusy(true)
    setTurns((ts) => [...ts, { role: 'user', content: t.tutorDig }, { role: 'assistant', content: '' }])
    const where = screen.code ? `\n${screen.code.file}:${screen.code.startLine}-${screen.code.endLine}` : ''
    try {
      const { answer } = await window.glassbox.askWhy(diff, `${question}\n(Answer in at most 6 short sentences.)`, `${screen.text}${where}`)
      replaceLast({ role: 'assistant', content: answer })
    } catch (e) {
      replaceLast({ role: 'assistant', content: explainError(e, t), failed: { intent: 'ask', question } })
    }
    if (alive.current) setBusy(false)
  }

  const stop = () => {
    if (current.current) void window.glassbox.cancelTutor(current.current)
  }

  return { turns, busy, ask, digInRepo, stop }
}

export default function TutorPanel({
  tutor,
  ex,
  verdict,
  onClose
}: {
  tutor: TutorState
  ex: Exercise
  verdict: { answered: boolean; correct?: boolean }
  onClose: () => void
}) {
  const t = useStrings()
  const [q, setQ] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const { turns, busy } = tutor
  const last = turns[turns.length - 1]
  // Not while a question is open: the agent behind it knows nothing about withholding answers.
  const canDig = !busy && last?.role === 'assistant' && !last.failed && !!last.content && (verdict.answered || isTeaching(ex))

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns])

  const send = () => {
    if (!q.trim() || busy) return
    void tutor.ask('ask', q.trim())
    setQ('')
  }

  return (
    <motion.aside
      initial={{ x: 60, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.18 }}
      aria-label={t.tutorTitle}
      // The lesson listens for Enter, Esc and 1-9 on the window; typing here must not answer the question.
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onClose()
      }}
      className="flex w-[350px] flex-none flex-col border-l-2 border-ink-800 bg-ink-900"
    >
      <div className="flex items-center gap-3 border-b border-ink-800 px-4 py-3">
        <Glint size={40} mood={busy ? 'thinking' : 'idle'} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-extrabold text-white">Glint</div>
          <div className="truncate text-[12.5px] text-gray-400">{t.tutorTagline}</div>
        </div>
        <button type="button" onClick={onClose} aria-label={t.close} className="no-drag h-8 w-8 rounded-lg text-gray-400 hover:bg-ink-800 hover:text-white">
          ✕
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {turns.length === 0 && <p className="text-[14.5px] leading-relaxed text-gray-300">{t.tutorHello}</p>}
        {turns.map((turn, i) => (
          <div key={i} className={cn('flex', turn.role === 'user' && 'justify-end')}>
            <div
              className={cn(
                'max-w-[94%] rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-relaxed',
                turn.role === 'user'
                  ? 'bg-glass-accent/20 text-white'
                  : turn.failed
                    ? 'border border-glass-del/40 bg-glass-del/10 text-gray-200'
                    : 'bg-ink-850 text-gray-100'
              )}
            >
              {turn.failed && <div className="mb-1 font-bold text-[#ff7b72]">{t.tutorFailed}</div>}
              {turn.content ? <RichText text={turn.content} /> : <span className="animate-pulse text-gray-400">{t.tutorThinking}</span>}
              {turn.failed && (
                <button
                  type="button"
                  onClick={() => void tutor.ask(turn.failed!.intent, turn.failed!.question)}
                  className="no-drag mt-2 block font-bold text-glass-accent2 hover:brightness-125"
                >
                  {t.tryAgain}
                </button>
              )}
            </div>
          </div>
        ))}
        {canDig && (
          <button type="button" onClick={() => void tutor.digInRepo()} className="no-drag text-[13px] font-bold text-glass-accent2 hover:brightness-125">
            🔍 {t.tutorDig}
          </button>
        )}
        <div ref={end} />
      </div>

      <div className="border-t border-ink-800 p-3">
        <div className="mb-2.5 flex flex-wrap gap-2">
          {suggestedIntents(ex, verdict).map((intent) => (
            <button
              key={intent}
              type="button"
              disabled={busy}
              onClick={() => void tutor.ask(intent)}
              className="no-drag rounded-full border-2 border-ink-700 px-3 py-1.5 text-[13px] font-bold text-gray-200 hover:border-glass-accent2/60 disabled:opacity-40"
            >
              {t.tutorIntents[intent]}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <textarea
            autoFocus
            rows={2}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              // isComposing: Enter that only confirms an accent or a kanji isn't a send.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
            placeholder={t.tutorPlaceholder}
            aria-label={t.tutorPlaceholder}
            className="no-drag min-w-0 flex-1 resize-none rounded-xl border-2 border-ink-700 bg-ink-950 px-3 py-2 text-[14px] text-gray-100 outline-none focus:border-glass-accent2/60"
          />
          <button
            type="button"
            onClick={busy ? tutor.stop : send}
            disabled={!busy && !q.trim()}
            aria-label={busy ? t.tutorStop : t.tutorSend}
            className="no-drag h-10 w-10 flex-none rounded-xl bg-glass-accent2 text-[16px] font-black text-ink-950 disabled:bg-ink-800 disabled:text-ink-600"
          >
            {busy ? '■' : '↑'}
          </button>
        </div>
      </div>
    </motion.aside>
  )
}
