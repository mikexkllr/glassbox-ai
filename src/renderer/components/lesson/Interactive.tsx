import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import type { Exercise, Response } from '../../lib/lessons'
import { useStrings } from '../../lib/i18n'
import { cn } from '../../lib/files'
import ConceptPicture from './ConceptPicture'
import { CodeCard, Prompt, StoryRow, type ExProps } from './Exercises'
import { Eyebrow, RichText, tileClass } from './ui'

type Of<K extends Exercise['kind']> = Extract<Exercise, { kind: K }>

/** Stepped screens keep their position in the response slot, so Continue and the arrow keys drive them. */
interface Stepped<E> {
  ex: E
  step: number
  setResponse: (r: Response) => void
}

function Dots({ n, at, onPick }: { n: number; at: number; onPick: (i: number) => void }) {
  const t = useStrings()
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: n }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={t.stepOf(i + 1, n)}
          aria-current={i === at ? 'step' : undefined}
          onClick={() => onPick(i)}
          className={cn(
            'no-drag h-2.5 rounded-full transition-all',
            i === at ? 'w-6 bg-glass-accent2' : i < at ? 'w-2.5 bg-glass-accent2/50' : 'w-2.5 bg-ink-700 hover:bg-ink-600'
          )}
        />
      ))}
    </div>
  )
}

/** The moving part of a stepped screen: what this stop says. */
function Say({ id, children }: { id: string | number; children: React.ReactNode }) {
  return (
    <motion.div
      key={id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      aria-live="polite"
      className="mt-4 min-h-[92px] rounded-2xl border-l-4 border-glass-accent2 bg-ink-900 px-5 py-4"
    >
      {children}
    </motion.div>
  )
}

export function DiagramCard({ ex, step, setResponse }: Stepped<Of<'diagram'>>) {
  const t = useStrings()
  const [picked, setPicked] = useState<string | null>(null)
  const { diagram } = ex
  const hop = step > 0 ? diagram.steps[step - 1] : null
  const name = (id: string) => diagram.nodes.find((n) => n.id === id)?.label ?? id
  const node = diagram.nodes.find((n) => n.id === picked)
  // Moving on is a new thing to look at; what was tapped before isn't.
  useEffect(() => setPicked(null), [step])

  return (
    <div>
      <Eyebrow>{ex.eyebrow}</Eyebrow>
      <h1 className="text-[25px] font-extrabold leading-tight text-white">{ex.title}</h1>
      <div className="mt-5 rounded-2xl border border-ink-800 bg-ink-900/40 p-3">
        <ConceptPicture diagram={diagram} upTo={step} selected={picked} onPick={(id) => setPicked(picked === id ? null : id)} />
      </div>
      <Say id={picked ?? `s${step}`}>
        {node ? (
          <>
            <div className="text-[14px] font-bold text-glass-accent2">
              {node.icon} {node.label}
            </div>
            <p className="mt-1 text-[16px] leading-relaxed text-gray-100"><RichText text={node.plain} /></p>
          </>
        ) : hop ? (
          <>
            <div className="text-[14px] font-bold text-glass-accent2">
              {name(hop.from)} → {name(hop.to)}
            </div>
            <p className="mt-1 text-[16px] leading-relaxed text-gray-100"><RichText text={hop.label} /></p>
          </>
        ) : (
          <p className="text-[16px] leading-relaxed text-gray-300">{t.diagramHint}</p>
        )}
      </Say>
      <div className="mt-4">
        <Dots n={diagram.steps.length + 1} at={step} onPick={setResponse} />
      </div>
    </div>
  )
}

export function TapNodeEx({ ex, response, setResponse, locked, correct }: ExProps<Of<'tapnode'>>) {
  const t = useStrings()
  const hop = ex.diagram.steps[ex.step]
  const from = ex.diagram.nodes.find((n) => n.id === hop.from)
  const nodeClass = (id: string) => {
    if (locked && id === hop.to) return 'border-[#3fb950] bg-[#14291a] text-white'
    if (locked && id === response && !correct) return 'border-glass-del bg-[#2c1517] text-white'
    if (!locked && id === response) return 'border-glass-accent bg-[#1a2340] text-white'
    return undefined
  }
  return (
    <div>
      <Eyebrow>{ex.eyebrow}</Eyebrow>
      <Prompt>{ex.prompt}</Prompt>
      <div className="mt-3 rounded-xl border-l-4 border-glass-accent2 bg-ink-900 px-4 py-3 text-[16px] leading-relaxed text-gray-100">
        <span className="font-bold text-glass-accent2">{from?.label}:</span> {hop.label}
      </div>
      <div className="mt-4 rounded-2xl border border-ink-800 bg-ink-900/40 p-3">
        <ConceptPicture
          diagram={ex.diagram}
          upTo={ex.step + 1}
          hideTarget={!locked}
          selected={typeof response === 'string' ? response : null}
          onPick={(id) => !locked && id !== hop.from && setResponse(id)}
          nodeClass={nodeClass}
        />
      </div>
      <p className="mt-2 text-[12.5px] text-ink-600">{t.tapNodeHint}</p>
    </div>
  )
}

/** A real block, a few lines at a time, everything else dimmed. */
export function WalkCard({ ex, step, setResponse }: Stepped<Of<'walk'>>) {
  const t = useStrings()
  const { chunk, steps } = ex
  const s = steps[step]
  const last = step === steps.length - 1
  return (
    <div>
      <Eyebrow>{t.eyebrowRead}</Eyebrow>
      <h1 className="text-[25px] font-extrabold leading-tight text-white">{chunk.title}</h1>
      <div className="mt-4">
        <CodeCard
          code={{ file: chunk.file, startLine: chunk.startLine, endLine: Math.max(chunk.startLine, chunk.endLine) }}
          explanations={ex.explanations}
          focusLine={s.startLine}
          focusEnd={s.endLine}
          lineClass={(n) => (n >= s.startLine && n <= s.endLine ? 'line-lit' : 'line-dim')}
        />
      </div>
      <Say id={step}>
        <div className="text-[12.5px] font-bold text-glass-accent2">{t.linesLabel(s.startLine, s.endLine)}</div>
        <p className="mt-1 text-[16.5px] leading-relaxed text-gray-100"><RichText text={s.plain} /></p>
        {ex.syntax && s.syntax && (
          <p className="mt-3 flex gap-2.5 rounded-xl bg-glass-warm/10 px-3.5 py-2.5 text-[14.5px] leading-relaxed text-gray-200">
            <span aria-hidden>🔤</span>
            <span>
              <span className="font-bold text-glass-warm">{t.syntaxLabel} </span>
              <RichText text={s.syntax} />
            </span>
          </p>
        )}
      </Say>
      <div className="mt-4 flex items-center justify-between">
        <Dots n={steps.length} at={step} onPick={setResponse} />
        <span className="text-[12.5px] text-ink-600">{t.arrowHint}</span>
      </div>
      {last && (chunk.story.fits?.trim() || chunk.story.gotcha) && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-5 space-y-3 border-t border-ink-800 pt-5">
          <StoryRow icon="🧩" label={t.storyFits} text={chunk.story.fits} />
          {chunk.story.gotcha && <StoryRow icon="⚠️" label={t.storyGotcha} text={chunk.story.gotcha} />}
        </motion.div>
      )}
    </div>
  )
}

/** One value carried through the code. */
export function TraceCard({ ex, step, setResponse }: Stepped<Of<'trace'>>) {
  const t = useStrings()
  const { value } = ex
  const s = value.steps[step]
  const win = ex.windows[step]
  return (
    <div>
      <Eyebrow>{ex.eyebrow}</Eyebrow>
      <h1 className="text-[25px] font-extrabold leading-tight text-white">{ex.title}</h1>
      <p className="mt-2 text-[15.5px] leading-relaxed text-gray-300"><RichText text={value.description} /></p>
      <ol className="mt-4 flex flex-wrap items-center gap-2">
        {value.steps.map((x, i) => (
          <li key={i} className="flex min-w-0 items-center gap-2">
            {i > 0 && <span className={i <= step ? 'text-glass-accent2' : 'text-ink-700'}>→</span>}
            <button
              type="button"
              onClick={() => setResponse(i)}
              title={i <= step ? x.exampleValue : undefined}
              className={cn(
                'no-drag max-w-[220px] truncate rounded-lg border-2 px-3 py-1.5 font-mono text-[13px] transition-colors',
                i === step
                  ? 'border-glass-warm bg-glass-warm/15 text-glass-warm'
                  : i < step
                    ? 'border-ink-700 bg-ink-900 text-gray-300'
                    : 'border-dashed border-ink-700 text-ink-600'
              )}
            >
              {/* A value you haven't reached stays a question. */}
              {i <= step ? x.exampleValue || value.name : '?'}
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-4">
        <CodeCard key={`${win.file}:${win.startLine}`} code={win} explanations={[]} focusLine={win.active} />
      </div>
      <Say id={step}>
        <p className="text-[16.5px] leading-relaxed text-gray-100"><RichText text={s.label} /></p>
        {s.exampleValue && (
          <p className="mt-2 break-all font-mono text-[14px] text-glass-warm">
            {value.name} = {s.exampleValue}
          </p>
        )}
      </Say>
      <p className="mt-3 text-right text-[12.5px] text-ink-600">{t.arrowHint}</p>
    </div>
  )
}

const LINE_MS = 260

/** Pick an input; the lines that run for it light up one after another, then the result lands. */
export function WhatIfCard({ ex }: { ex: Of<'whatif'> }) {
  const t = useStrings()
  const w = ex.whatIf
  const [picked, setPicked] = useState(ex.start)
  const [run, setRun] = useState(0)
  const [at, setAt] = useState(0)
  const c = w.cases[picked]
  const done = at >= c.lines.length

  useEffect(() => {
    setAt(0)
    let i = 0
    const timer = setInterval(() => {
      i++
      setAt(i)
      if (i >= c.lines.length) clearInterval(timer)
    }, LINE_MS)
    return () => clearInterval(timer)
  }, [picked, run])

  // On a small window the outcome, the point of it all, lands below the edge.
  const outcome = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (done) outcome.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [done, picked])

  const ran = useMemo(() => new Set(c.lines.slice(0, at)), [c, at])
  const now = done ? null : c.lines[at]

  return (
    <div>
      <Eyebrow>{ex.eyebrow}</Eyebrow>
      <h1 className="text-[25px] font-extrabold leading-tight text-white">{ex.title}</h1>
      <p className="mt-2 text-[15px] text-gray-400">{t.whatIfHint}</p>
      <div className="mt-4 flex flex-wrap gap-2.5">
        {w.cases.map((x, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === picked}
            onClick={() => (i === picked ? setRun((r) => r + 1) : setPicked(i))}
            className={cn(tileClass(i === picked ? 'selected' : 'idle'), 'px-4 py-2.5 font-mono text-[13.5px]')}
          >
            {x.input}
          </button>
        ))}
      </div>
      <div className="mt-4">
        <CodeCard
          code={{ file: w.file, startLine: w.startLine, endLine: w.endLine }}
          explanations={[]}
          focusLine={now ?? undefined}
          lineClass={(n) => (n === now ? 'line-now' : ran.has(n) ? 'line-lit' : done ? 'line-dim' : undefined)}
        />
      </div>
      <div ref={outcome} className="scroll-mb-6">
      <Say id={done ? `d${picked}` : 'running'}>
        {done ? (
          <>
            <div className="text-[17px] font-extrabold text-glass-warm">⇒ <RichText text={c.result} /></div>
            <p className="mt-1 text-[15.5px] leading-relaxed text-gray-200"><RichText text={c.why} /></p>
          </>
        ) : (
          <p className="text-[15.5px] text-gray-400">{t.running}</p>
        )}
      </Say>
      </div>
    </div>
  )
}
