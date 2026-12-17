import type { LearnerLevel } from '@shared/types'

/**
 * Who is learning? We never ask "can you code?" — people answer that badly, and
 * someone who built an app with an AI may honestly not know. Instead the app
 * assumes a beginner, watches how they answer, and moves.
 *
 * It's an Elo rating: every question has a difficulty, and getting a hard one
 * right says more than getting an easy one right. Three snippets in the first
 * warm-up place people quickly; after that every first attempt nudges the rating
 * and the next lesson is built for wherever it lands.
 */

export interface Learner {
  /** 0-100. */
  skill: number
  /** First attempts counted so far — early ones move the rating more. */
  answers: number
  level: LearnerLevel
  /** Whether the warm-up's placement snippets have been played. */
  placed: boolean
  /** Set when the learner picked a level themselves; wins over `level`. */
  override: LearnerLevel | null
}

/** Assume they're new: explaining too much for one lesson costs a minute, too little loses them. */
export const NEW_LEARNER: Learner = { skill: 34, answers: 0, level: 'new', placed: false, override: null }

export const LEVELS: LearnerLevel[] = ['new', 'some', 'fluent']

/** Rise at the first number, fall back at the second — the gap stops lessons flip-flopping. */
const THRESHOLD = { some: { up: 40, down: 32 }, fluent: { up: 68, down: 58 } }

const SPREAD = 25
const SETTLED_AFTER = 10
export const PLACEMENT_STEP = 24

export function levelFor(skill: number, current: LearnerLevel): LearnerLevel {
  if (skill >= THRESHOLD.fluent.up) return 'fluent'
  if (current === 'fluent' && skill >= THRESHOLD.fluent.down) return 'fluent'
  if (skill >= THRESHOLD.some.up) return 'some'
  if (current !== 'new' && skill >= THRESHOLD.some.down) return 'some'
  return 'new'
}

/**
 * Fold one answer in. `result` is 0 (wrong, or "can't tell") to 1 (right);
 * free-text answers land in between.
 */
export function observe(l: Learner, difficulty: number, result: number, step?: number): Learner {
  const expected = 1 / (1 + Math.pow(10, (difficulty - l.skill) / SPREAD))
  const k = step ?? (l.answers < SETTLED_AFTER ? 12 : 6)
  const got = Math.min(1, Math.max(0, result))
  const skill = Math.min(100, Math.max(0, l.skill + k * (got - expected)))
  return { ...l, skill, answers: l.answers + 1, level: levelFor(skill, l.level) }
}

/** The level lessons and the tutor should use right now. */
export function activeLevel(l: Learner): LearnerLevel {
  return l.override ?? l.level
}

/** Trust nothing that came out of localStorage. */
export function restoreLearner(raw: unknown): Learner {
  if (!raw || typeof raw !== 'object') return NEW_LEARNER
  const r = raw as Partial<Learner>
  const isLevel = (v: unknown): v is LearnerLevel => LEVELS.includes(v as LearnerLevel)
  return {
    skill: typeof r.skill === 'number' && Number.isFinite(r.skill) ? Math.min(100, Math.max(0, r.skill)) : NEW_LEARNER.skill,
    answers: typeof r.answers === 'number' && r.answers >= 0 ? r.answers : 0,
    level: isLevel(r.level) ? r.level : 'new',
    placed: r.placed === true,
    override: isLevel(r.override) ? r.override : null
  }
}
