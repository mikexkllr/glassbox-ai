import { describe, expect, it } from 'vitest'
import type { WalkthroughSection } from '../src/shared/types'
import { STRINGS } from '../src/renderer/lib/i18n'
import {
  buildPracticeLesson,
  buildSectionLesson,
  buildWarmupLesson,
  difficultyOf,
  grade,
  isGraded,
  stepCount,
  validDiagram,
  validRead,
  validWhatIf,
  type Exercise
} from '../src/renderer/lib/lessons'
import { LEVELS } from '../src/renderer/lib/learner'
import { overview, plan, section } from './fixtures'

const t = STRINGS.en
const build = (level: 'new' | 'some' | 'fluent', s: WalkthroughSection = section) => buildSectionLesson(plan, s, [s], 0, t, level)
const kinds = (xs: Exercise[]) => xs.map((x) => x.kind)
const at = (xs: Exercise[], id: string) => xs.findIndex((x) => x.id === id)

describe('a lesson fits its learner', () => {
  it('reads the code with a beginner before asking about it, and explains the notation', () => {
    const xs = build('new')
    expect(at(xs, 'sec-login/walk/c1')).toBeLessThan(at(xs, 'sec-login/predict/c1'))
    expect(xs.find((x) => x.kind === 'walk')).toMatchObject({ syntax: true })
    expect(xs.filter((x) => x.kind === 'walk')).toHaveLength(2)
  })

  it('lets someone with the basics guess first', () => {
    const xs = build('some')
    expect(at(xs, 'sec-login/predict/c1')).toBeLessThan(at(xs, 'sec-login/walk/c1'))
    expect(xs.find((x) => x.kind === 'walk')).toMatchObject({ syntax: false })
  })

  it('skips the hand-holding for a fluent reader', () => {
    const xs = build('fluent')
    expect(kinds(xs)).not.toContain('mini')
    expect(kinds(xs)).not.toContain('walk')
    expect(xs.some((x) => x.id.startsWith('sec-login/value/'))).toBe(true)
  })

  it('shows every level the picture and the what-if, and stays sittable', () => {
    for (const level of LEVELS) {
      const xs = build(level)
      expect(kinds(xs)).toEqual(expect.arrayContaining(['idea', 'diagram', 'tapnode', 'whatif']))
      expect(xs.length).toBeLessThanOrEqual(20)
      expect(new Set(xs.map((x) => x.id)).size).toBe(xs.length)
    }
  })

  it('still builds from a session saved before the interactive parts existed', () => {
    const old: WalkthroughSection = {
      ...section,
      diagram: undefined,
      whatIf: undefined,
      primer: undefined,
      chunks: section.chunks.map(({ read: _r, mini: _m, check: _c, ...c }) => c)
    }
    for (const level of LEVELS) {
      const xs = build(level, old)
      expect(xs[0].kind).toBe('idea')
      expect(kinds(xs)).toContain('learn-chunk')
      expect(kinds(xs)).not.toContain('diagram')
    }
    // With nothing to play with, following a value is the visual part…
    expect(kinds(build('some', old))).toContain('trace')
    // …and then asking for that value would only test short-term memory.
    expect(build('some', old).some((x) => x.id.includes('/value/'))).toBe(false)
  })
})

describe('what the model writes is checked before it is shown', () => {
  it('drops arrows to nowhere, and a picture with no arrows left', () => {
    const d = section.diagram!
    expect(validDiagram({ ...d, steps: [...d.steps, { from: 'v', to: 'ghost', label: 'x' }] })?.steps).toHaveLength(2)
    expect(validDiagram({ ...d, steps: [{ from: 'v', to: 'v', label: 'x' }] })).toBeNull()
    expect(validDiagram(undefined)).toBeNull()
  })

  it('keeps reading stops inside their block and in order', () => {
    const c = { ...section.chunks[0], read: [
      { startLine: 5, endLine: 90, plain: 'late' },
      { startLine: 1, endLine: 2, plain: 'early' },
      { startLine: 40, endLine: 41, plain: 'elsewhere' }
    ] }
    expect(validRead(c)).toEqual([
      { startLine: 1, endLine: 2, plain: 'early' },
      { startLine: 5, endLine: 6, plain: 'late' }
    ])
  })

  it('needs two playable cases for a what-if', () => {
    const w = section.whatIf!
    expect(validWhatIf(w)?.cases).toHaveLength(2)
    expect(validWhatIf({ ...w, cases: [w.cases[0], { ...w.cases[1], lines: [99] }] })).toBeNull()
  })

  it('does not ask "what happens?" when every input ends the same way', () => {
    const same = { ...section, whatIf: { ...section.whatIf!, cases: section.whatIf!.cases.map((c) => ({ ...c, result: 'same' })) } }
    const xs = build('some', same)
    expect(at(xs, 'sec-login/whatif')).toBe(-1)
    expect(kinds(xs)).toContain('whatif')
  })
})

describe('grading', () => {
  it('every graded exercise accepts its own right answer and rejects nothing-picked', () => {
    for (const level of LEVELS) {
      for (const ex of build(level).filter(isGraded)) {
        const right =
          ex.kind === 'choice' ? ex.correct
          : ex.kind === 'tapline' ? ex.answer
          : ex.kind === 'tapnode' ? ex.diagram.steps[ex.step].to
          : ex.kind === 'order' ? ex.items.map((i) => i.id)
          : ex.kind === 'blank' ? ex.answer
          : { mistakes: 0 }
        expect(grade(ex, right).correct, ex.id).toBe(true)
        expect(grade(ex, null).correct, ex.id).toBe(false)
        expect(difficultyOf(ex), ex.id).not.toBeNull()
      }
    }
  })

  it('asks the what-if about the case it explains', () => {
    const ex = build('some').find((x) => x.id === 'sec-login/whatif')
    if (ex?.kind !== 'choice') throw new Error('expected a choice')
    expect(ex.prompt).toContain('name = ""')
    expect(ex.options[ex.correct]).toBe('is refused')
  })

  it('unfolding screens know their length', () => {
    const xs = build('new')
    expect(stepCount(xs.find((x) => x.kind === 'diagram')!)).toBe(3)
    expect(stepCount(xs.find((x) => x.kind === 'walk')!)).toBe(2)
  })
})

describe('warm-up and practice', () => {
  it('places a first-time learner, once', () => {
    const first = buildWarmupLesson(overview, null, t, { placement: true })
    const placement = first.filter((x) => difficultyOf(x) !== null)
    expect(placement.map(difficultyOf)).toEqual([20, 45, 70])
    expect(placement.every((x) => x.guess)).toBe(true)
    expect(buildWarmupLesson(overview, null, t).some((x) => x.id.startsWith('placement/'))).toBe(false)
  })

  it('always ends in the big picture, even with nothing to guess', () => {
    expect(buildWarmupLesson(overview, null, t).map((x) => x.id)).toEqual(['warmup/bigpicture'])
  })

  it('keeps a mistake fixable after the level changed', () => {
    const fluentOnly = build('fluent').find((x) => x.id.startsWith('sec-login/value/'))!
    expect(build('new').some((x) => x.id === fluentOnly.id)).toBe(false)
    const practice = buildPracticeLesson([fluentOnly.id], overview, { [plan.id]: section }, null, t)
    expect(practice.map((x) => x.id)).toEqual([fluentOnly.id])
  })
})
