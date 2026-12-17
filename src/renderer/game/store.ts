import { tr } from '../lib/i18n'
import { create } from 'zustand'
import { play, playCombo, setMuted, setPack } from './sfx'
import { DEFAULT_EQUIPPED, cosmeticById, type CosmeticSlot } from './cosmetics'
import { powerupById } from './powerups'
import { NEW_LEARNER, observe, restoreLearner, type Learner } from '../lib/learner'
import type { LearnerLevel } from '@shared/types'

export const COMBO_WINDOW_MS = 7000
export const XP_PER_LEVEL = 400
/** XP a day's lessons have to add up to for the daily goal — roughly one lesson. */
export const DAILY_GOAL_XP = 250

const RANKS = [
  'Intern',
  'Script Kiddie',
  'Code Reader',
  'Diff Diver',
  'Reviewer',
  'Senior',
  'Architect',
  'Code Whisperer',
  'Refactor Wizard',
  'Legend'
]
export function rankTitle(level: number): string {
  return tr(RANKS[Math.min(RANKS.length - 1, level - 1)] ?? 'Legend')
}

export type FxKind = 'coin' | 'confetti' | 'levelup' | 'combo' | 'toast' | 'jackpot' | 'crit' | 'hype'

const HYPE: Record<number, string> = {
  3: 'NICE 🔥',
  5: 'INSANE 🔥🔥',
  7: 'CRACKED 🤯',
  9: 'GODLIKE 🗿',
  12: 'BRAINROTTED 🧠💥'
}
function hypeFor(combo: number): string | null {
  if (HYPE[combo]) return HYPE[combo]
  if (combo > 12 && combo % 3 === 0) return `UNSTOPPABLE ×${combo} 💀`
  return null
}

export interface Fx {
  id: number
  kind: FxKind
  text?: string
  amount?: number
  x?: number
  y?: number
  tone?: 'good' | 'bad' | 'neutral'
  crit?: number
}

export interface Achievement {
  id: string
  label: string
  emoji: string
}

const ACHIEVEMENTS: Record<string, Achievement> = {
  first_section: { id: 'first_section', label: 'First steps', emoji: '👣' },
  recon: { id: 'recon', label: 'Recon (called the architecture)', emoji: '🛰' },
  quiz_ace: { id: 'quiz_ace', label: 'Quiz Ace', emoji: '🧠' },
  hot_streak: { id: 'hot_streak', label: 'On fire (x5 combo)', emoji: '🔥' },
  big_brain: { id: 'big_brain', label: 'Big Brain (scored 90+)', emoji: '🤯' },
  full_clear: { id: 'full_clear', label: 'Full Clear', emoji: '🏆' },
  high_roller: { id: 'high_roller', label: 'High Roller', emoji: '🎰' },
  code_breaker: { id: 'code_breaker', label: 'Code Breaker', emoji: '🕵️' },
  bug_hunter: { id: 'bug_hunter', label: 'Bug Hunter', emoji: '🐛' },
  eagle_eye: { id: 'eagle_eye', label: 'Eagle Eye (cleared a hunt)', emoji: '🦅' },
  flawless: { id: 'flawless', label: 'Flawless Decode', emoji: '🎯' },
  stylish: { id: 'stylish', label: 'Big Drip', emoji: '🛍️' },
  boss_slain: { id: 'boss_slain', label: 'Boss Slain', emoji: '⚔️' },
  code_smith: { id: 'code_smith', label: 'Code Smith (solved a challenge)', emoji: '⚒️' },
  no_hints: { id: 'no_hints', label: 'Flawless Forge (no hints, 90+)', emoji: '🥇' },
  juiced: { id: 'juiced', label: 'Juiced Up (used a power-up)', emoji: '⚡' },
  bug_catcher: { id: 'bug_catcher', label: 'Bug Catcher (caught a golden bug)', emoji: '🐞' },
  exterminator: { id: 'exterminator', label: 'Exterminator (15+ in Bug Blaster 3D)', emoji: '🪰' }
}

interface AwardOpts {
  x?: number
  y?: number
  reason?: string
  sound?: Parameters<typeof play>[0]
  confetti?: boolean
}

/** When a review card comes back, and how well it sticks. */
interface CardSchedule {
  due: number
  ease: number
  reps: number
}

interface GameState {
  coins: number
  xp: number
  lifetimeCoins: number
  combo: number
  bestCombo: number
  lastEarnAt: number
  sfxOn: boolean
  achievements: string[]
  /**
   * One-shot flags for the CURRENT walkthrough: lifetime/global flags merged
   * over this walkthrough's own progress. Read-only view — write through
   * `mark`/`rewardOnce`, which route each key to the right bucket.
   */
  rewarded: Record<string, true>
  /** The active walkthrough's scope key (see `setScope`). '' before a journey starts. */
  scope: string
  /** Lifetime flags that must never repeat across walkthroughs (quest claims). */
  globalRewarded: Record<string, true>
  /** scope key -> that walkthrough's one-shot flags. */
  progress: Record<string, Record<string, true>>
  fx: Fx[]

  // cosmetics (the shop)
  owned: string[]
  equipped: Record<CosmeticSlot, string>

  // spaced repetition (the review deck): scope key -> card key -> schedule.
  // Card keys ("sec-auth:q1") repeat from course to course.
  srs: Record<string, Record<string, CardSchedule>>

  // speedrun personal bests: key -> fastest time in ms (lower is better)
  bestTimes: Record<string, number>

  // timed power-up boosts: powerup id -> expiry epoch ms
  boosts: Record<string, number>

  // streak — consecutive days with at least one finished lesson
  streak: number
  bestStreak: number
  /** The last day a lesson was finished (YYYY-MM-DD). */
  lastActiveDay: string
  dailyClaimedDay: string
  /** XP earned from lessons on `dailyXpDay` — the daily-goal meter. */
  dailyXp: number
  dailyXpDay: string
  /** How well this person reads code, inferred from their answers. */
  learner: Learner
  // lifetime stats
  spins: number
  bugsCaught: number

  level: () => number
  levelProgress: () => { inLevel: number; needed: number; pct: number }

  award: (base: number, opts?: AwardOpts) => number
  rewardOnce: (key: string, base: number, opts?: AwardOpts) => number
  spend: (amount: number) => boolean
  ownsCosmetic: (id: string) => boolean
  buyCosmetic: (id: string) => boolean
  equipCosmetic: (slot: CosmeticSlot, id: string) => void
  reviewCard: (key: string, correct: boolean) => void
  dueCount: (keys: string[]) => number
  recordTime: (key: string, ms: number) => boolean
  breakCombo: () => void
  toggleSfx: () => void
  unlock: (id: string) => void
  mark: (key: string) => void
  unmark: (key: string) => void
  countPrefix: (prefix: string) => number
  setScope: (scope: string) => void
  clearScope: (scope?: string) => void
  touchDay: () => void
  /** Lesson XP earned today (0 once the day rolls over). */
  xpToday: () => number
  /** Whether today's lesson has already kept the streak alive. */
  streakSafeToday: () => boolean
  /**
   * Pay out a finished lesson: XP + coins, counted toward the daily goal, and
   * the streak extended. Deliberately calm — no crits, combos or screen shake;
   * the lesson's own results screen is the celebration.
   */
  completeLesson: (r: { xp: number; coins: number }) => { streak: number; extended: boolean; goalReached: boolean }
  /** Feed one first attempt into the learner model. */
  observeAnswer: (difficulty: number, result: number, step?: number) => void
  finishPlacement: () => void
  /** Pick a level by hand, or null to go back to inferring it. */
  setLearnerOverride: (level: LearnerLevel | null) => void
  claimDaily: () => number
  recordSpin: () => void
  buyBoost: (id: string) => boolean
  boostActive: (id: string) => boolean
  comboWindowMs: () => number
  recordBugCatch: () => void
  pushFx: (fx: Omit<Fx, 'id'>) => void
  popFx: (id: number) => void
  resetProfile: () => void
}

/** Today in the learner's own timezone — a streak must not end at 1 a.m. because UTC rolled over. */
export function todayStr(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
function dayDiff(a: string, b: string): number {
  const da = Date.parse(a + 'T00:00:00')
  const db = Date.parse(b + 'T00:00:00')
  if (isNaN(da) || isNaN(db)) return 99
  return Math.round((db - da) / 86_400_000)
}
/** Days since a streak day. After a flight west the last one can be "tomorrow": that's still today's. */
function daysSince(day: string): number {
  const gap = dayDiff(day, todayStr())
  return gap === -1 ? 0 : gap
}

let fxId = 1

const LS_KEY = 'glassbox.profile.v1'

// Quest claims are lifetime one-shots. Every other flag (`quizsolved:`,
// `vault:`, `chest:`, `challenge:`, `story:`…) is keyed by section/chunk id
// only — ids like "sec-auth" and "q1" recur in every walkthrough — so keeping
// them in one profile-wide map made a brand-new walkthrough open with its
// quizzes already answered and its vaults already cracked. Everything outside
// this list is therefore recorded per walkthrough.
// 'seen:' marks one-time discovery nudges (e.g. the arcade's "new" dot). They
// are lifetime, not per-walkthrough — a hint you've already taken shouldn't
// come back on the next PR.
const GLOBAL_PREFIXES = ['quest:', 'seen:']
const isGlobalKey = (key: string): boolean => GLOBAL_PREFIXES.some((p) => key.startsWith(p))

/** Bucket for pre-scoping progress: still counts for stats/quests, applies to no walkthrough. */
const LEGACY_SCOPE = '__legacy__'

/**
 * Review cards used to be filed without their course. Each goes to the courses
 * that had solved its question, schedule and all; one that none claims stays in
 * the legacy bucket. Nothing is dropped, and a filed profile passes unchanged.
 */
function cardsByCourse(
  saved: Record<string, CardSchedule | Record<string, CardSchedule>>,
  progress: Record<string, Record<string, true>>
): Record<string, Record<string, CardSchedule>> {
  const out: Record<string, Record<string, CardSchedule>> = {}
  const loose: Array<[string, CardSchedule]> = []
  for (const [key, value] of Object.entries(saved)) {
    if (typeof value.due === 'number') loose.push([key, value as CardSchedule])
    else out[key] = value as Record<string, CardSchedule>
  }
  for (const [card, schedule] of loose) {
    const courses = Object.keys(progress).filter((scope) => progress[scope][`quizsolved:${card}`])
    for (const scope of courses.length ? courses : [LEGACY_SCOPE]) out[scope] = { [card]: schedule, ...out[scope] }
  }
  return out
}

const viewOf = (
  globalRewarded: Record<string, true>,
  progress: Record<string, Record<string, true>>,
  scope: string
): Record<string, true> => ({ ...globalRewarded, ...(progress[scope] ?? {}) })

function load(): Partial<GameState> {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return {}
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

function comboMultiplier(combo: number): number {
  // x1 at combo 1, +0.25 per step, capped at x3.
  return Math.min(3, 1 + Math.max(0, combo - 1) * 0.25)
}

export const useGame = create<GameState>((set, get) => {
  const saved = load()

  // Migrate a pre-scoping profile: quest claims stay lifetime, everything else
  // moves to the legacy bucket so stats and quest progress survive while no
  // current walkthrough inherits it. Idempotent — persist() no longer writes
  // the flat `rewarded` map, so this runs at most once.
  const savedGlobal: Record<string, true> = {}
  const savedLegacy: Record<string, true> = {}
  for (const key of Object.keys(saved.rewarded ?? {})) {
    if (isGlobalKey(key)) savedGlobal[key] = true
    else savedLegacy[key] = true
  }
  const initialGlobal = { ...(saved.globalRewarded ?? {}), ...savedGlobal }
  const initialProgress = { ...(saved.progress ?? {}) }
  if (Object.keys(savedLegacy).length > 0) {
    initialProgress[LEGACY_SCOPE] = { ...(initialProgress[LEGACY_SCOPE] ?? {}), ...savedLegacy }
  }

  // Record a one-shot flag in its bucket and refresh the merged view.
  const recordKey = (key: string) => {
    const s = get()
    if (isGlobalKey(key)) {
      const globalRewarded: Record<string, true> = { ...s.globalRewarded, [key]: true }
      set({ globalRewarded, rewarded: viewOf(globalRewarded, s.progress, s.scope) })
    } else {
      const bucket: Record<string, true> = { ...(s.progress[s.scope] ?? {}), [key]: true }
      const progress: Record<string, Record<string, true>> = { ...s.progress, [s.scope]: bucket }
      set({ progress, rewarded: viewOf(s.globalRewarded, progress, s.scope) })
    }
  }

  const persist = () => {
    const s = get()
    localStorage.setItem(
      LS_KEY,
      JSON.stringify({
        coins: s.coins,
        xp: s.xp,
        lifetimeCoins: s.lifetimeCoins,
        bestCombo: s.bestCombo,
        sfxOn: s.sfxOn,
        achievements: s.achievements,
        globalRewarded: s.globalRewarded,
        progress: s.progress,
        streak: s.streak,
        bestStreak: s.bestStreak,
        lastActiveDay: s.lastActiveDay,
        dailyClaimedDay: s.dailyClaimedDay,
        dailyXp: s.dailyXp,
        dailyXpDay: s.dailyXpDay,
        learner: s.learner,
        spins: s.spins,
        bugsCaught: s.bugsCaught,
        boosts: s.boosts,
        owned: s.owned,
        equipped: s.equipped,
        srs: s.srs,
        bestTimes: s.bestTimes
      })
    )
  }

  setMuted(!(saved.sfxOn ?? true))
  setPack(saved.equipped?.sound ?? DEFAULT_EQUIPPED.sound)

  return {
    coins: saved.coins ?? 0,
    xp: saved.xp ?? 0,
    lifetimeCoins: saved.lifetimeCoins ?? 0,
    combo: 0,
    bestCombo: saved.bestCombo ?? 0,
    lastEarnAt: 0,
    sfxOn: saved.sfxOn ?? true,
    achievements: saved.achievements ?? [],
    scope: '',
    globalRewarded: initialGlobal,
    progress: initialProgress,
    rewarded: viewOf(initialGlobal, initialProgress, ''),
    fx: [],

    boosts: saved.boosts ?? {},

    owned: saved.owned ?? [],
    equipped: { ...DEFAULT_EQUIPPED, ...(saved.equipped ?? {}) },
    srs: cardsByCourse(saved.srs ?? {}, initialProgress),
    bestTimes: saved.bestTimes ?? {},

    streak: saved.streak ?? 0,
    bestStreak: saved.bestStreak ?? 0,
    lastActiveDay: saved.lastActiveDay ?? '',
    dailyClaimedDay: saved.dailyClaimedDay ?? '',
    dailyXp: saved.dailyXp ?? 0,
    dailyXpDay: saved.dailyXpDay ?? '',
    learner: restoreLearner(saved.learner),
    spins: saved.spins ?? 0,
    bugsCaught: saved.bugsCaught ?? 0,

    level: () => Math.floor(get().xp / XP_PER_LEVEL) + 1,
    levelProgress: () => {
      const xp = get().xp
      const inLevel = xp % XP_PER_LEVEL
      return { inLevel, needed: XP_PER_LEVEL, pct: Math.round((inLevel / XP_PER_LEVEL) * 100) }
    },

    award: (base, opts = {}) => {
      const now = Date.now()
      const s = get()
      const within = now - s.lastEarnAt < s.comboWindowMs()
      const combo = within ? s.combo + 1 : 1
      const mult = comboMultiplier(combo)

      // Variable reward: random crit (the slot-machine core). Lucky Charm
      // triples the odds while it's running.
      const lucky = s.boostActive('lucky')
      const roll = Math.random()
      const critMult = roll < (lucky ? 0.12 : 0.04) ? 3 : roll < (lucky ? 0.6 : 0.2) ? 2 : 1
      const surgeMult = s.boostActive('surge') ? 2 : 1
      const total = Math.max(1, Math.round(base * mult * critMult * surgeMult))
      const prevLevel = s.level()

      set({
        coins: s.coins + total,
        xp: s.xp + total,
        lifetimeCoins: s.lifetimeCoins + total,
        combo,
        bestCombo: Math.max(s.bestCombo, combo),
        lastEarnAt: now
      })

      if (s.sfxOn) play(opts.sound ?? 'coin')

      get().pushFx({
        kind: 'coin',
        amount: total,
        text: opts.reason,
        x: opts.x,
        y: opts.y,
        tone: 'good',
        crit: critMult > 1 ? critMult : undefined
      })

      if (critMult > 1) {
        get().pushFx({ kind: 'crit', amount: critMult, text: critMult === 3 ? tr('MEGA CRIT!') : tr('CRIT!') })
        if (s.sfxOn) play(critMult === 3 ? 'jackpot' : 'crit')
      }

      if (combo >= 2) {
        get().pushFx({ kind: 'combo', amount: combo, text: `${mult.toFixed(2)}x` })
        if (s.sfxOn) playCombo(combo)
      }
      const hype = hypeFor(combo)
      if (hype) {
        get().pushFx({ kind: 'hype', amount: combo, text: hype })
        if (s.sfxOn) play('crit')
      }
      if (combo === 5) get().unlock('hot_streak')
      if (opts.confetti) get().pushFx({ kind: 'confetti' })

      const newLevel = get().level()
      if (newLevel > prevLevel) {
        get().pushFx({ kind: 'levelup', amount: newLevel })
        if (s.sfxOn) play('levelup')
      }

      persist()
      return total
    },

    rewardOnce: (key, base, opts) => {
      if (get().rewarded[key]) return 0
      recordKey(key)
      return get().award(base, opts)
    },

    spend: (amount) => {
      const s = get()
      if (s.coins < amount) {
        if (s.sfxOn) play('wrong')
        get().pushFx({ kind: 'toast', text: tr('Need {0} more 🪙', amount - s.coins), tone: 'bad' })
        return false
      }
      set({ coins: s.coins - amount })
      if (s.sfxOn) play('purchase')
      persist()
      return true
    },

    ownsCosmetic: (id) => {
      const c = cosmeticById(id)
      if (!c) return false
      return c.price === 0 || get().owned.includes(id)
    },

    buyCosmetic: (id) => {
      const c = cosmeticById(id)
      if (!c) return false
      // Already owned (or a free default): just equip it.
      if (c.price === 0 || get().owned.includes(id)) {
        get().equipCosmetic(c.slot, id)
        return true
      }
      if (!get().spend(c.price)) return false // spend() handles the "need more" toast
      set((s) => ({ owned: [...s.owned, id] }))
      get().equipCosmetic(c.slot, id)
      get().unlock('stylish')
      get().pushFx({ kind: 'toast', text: tr('Unlocked {0} 🛍️', tr(c.name)), tone: 'good' })
      persist()
      return true
    },

    equipCosmetic: (slot, id) => {
      set((s) => ({ equipped: { ...s.equipped, [slot]: id } }))
      if (slot === 'sound') setPack(id)
      if (get().sfxOn) play('tick')
      persist()
    },

    // SM-2-lite: correct pushes the next review out (1d, 3d, 7d, then ×ease);
    // a miss resets the card to ~10 minutes so it comes back this session.
    reviewCard: (key, correct) => {
      const now = Date.now()
      const { scope } = get()
      const cur = get().srs[scope]?.[key] ?? { due: now, ease: 2.3, reps: 0 }
      let next: CardSchedule
      if (correct) {
        const reps = cur.reps + 1
        const ease = Math.min(2.8, cur.ease + 0.1)
        const days = reps === 1 ? 1 : reps === 2 ? 3 : reps === 3 ? 7 : Math.round(7 * Math.pow(ease, reps - 3))
        next = { due: now + days * 86_400_000, ease, reps }
      } else {
        next = { due: now + 10 * 60_000, ease: Math.max(1.3, cur.ease - 0.2), reps: 0 }
      }
      set((s) => ({ srs: { ...s.srs, [scope]: { ...s.srs[scope], [key]: next } } }))
      persist()
    },

    // A card with no schedule yet counts as due (never reviewed).
    dueCount: (keys) => {
      const now = Date.now()
      const srs = get().srs[get().scope] ?? {}
      return keys.filter((k) => !srs[k] || srs[k].due <= now).length
    },

    // Record a speedrun time; keeps only the fastest. Returns true on a new best.
    recordTime: (key, ms) => {
      const cur = get().bestTimes[key]
      if (cur !== undefined && cur <= ms) return false
      set((s) => ({ bestTimes: { ...s.bestTimes, [key]: ms } }))
      persist()
      return true
    },

    breakCombo: () => {
      if (get().combo > 0) set({ combo: 0, lastEarnAt: 0 })
    },

    toggleSfx: () => {
      const next = !get().sfxOn
      set({ sfxOn: next })
      setMuted(!next)
      if (next) play('tick')
      persist()
    },

    unlock: (id) => {
      const s = get()
      if (s.achievements.includes(id) || !ACHIEVEMENTS[id]) return
      set({ achievements: [...s.achievements, id] })
      const a = ACHIEVEMENTS[id]
      get().pushFx({ kind: 'toast', text: `${a.emoji} ${tr(a.label)}`, tone: 'good' })
      get().pushFx({ kind: 'confetti' })
      if (s.sfxOn) play('jackpot')
      persist()
    },

    mark: (key) => {
      if (get().rewarded[key]) return
      recordKey(key)
      persist()
    },

    unmark: (key) => {
      const s = get()
      if (!s.progress[s.scope]?.[key]) return
      const bucket = { ...s.progress[s.scope] }
      delete bucket[key]
      const progress = { ...s.progress, [s.scope]: bucket }
      set({ progress, rewarded: viewOf(s.globalRewarded, progress, s.scope) })
      persist()
    },

    // Lifetime count across every walkthrough — quests and the stats tab ask
    // "how many quizzes have you ever aced", not "in this walkthrough".
    countPrefix: (prefix) => {
      const s = get()
      let n = Object.keys(s.globalRewarded).filter((k) => k.startsWith(prefix)).length
      for (const bucket of Object.values(s.progress)) {
        n += Object.keys(bucket).filter((k) => k.startsWith(prefix)).length
      }
      return n
    },

    // Point the one-shot flags at a specific walkthrough (the session key, so
    // the same branches at the same commits resume where you left off).
    setScope: (scope) => {
      const s = get()
      if (s.scope === scope) return
      set({ scope, rewarded: viewOf(s.globalRewarded, s.progress, scope) })
    },

    // Drop a walkthrough's progress — used when its sections are discarded, so
    // the regenerated ones aren't pre-solved by the old ones' ids.
    clearScope: (scope) => {
      const s = get()
      const target = scope ?? s.scope
      if (!target) return
      const progress = { ...s.progress }
      delete progress[target]
      set({ progress, rewarded: viewOf(s.globalRewarded, progress, s.scope) })
      persist()
    },

    // A streak counts days you finished a lesson (see completeLesson) — opening
    // the app doesn't extend it. Launch only checks whether a missed day broke it.
    touchDay: () => {
      const s = get()
      const broken = s.streak > 0 && !!s.lastActiveDay && dayDiff(s.lastActiveDay, todayStr()) > 1
      // Set either way: "safe today" and the daily goal are read off the clock, and have to be read again.
      set({ streak: broken ? 0 : s.streak })
      if (broken) persist()
    },

    xpToday: () => {
      const s = get()
      return s.dailyXpDay === todayStr() ? s.dailyXp : 0
    },

    streakSafeToday: () => daysSince(get().lastActiveDay) === 0 && get().streak > 0,

    completeLesson: ({ xp, coins }) => {
      const s = get()
      const today = todayStr()
      const gap = daysSince(s.lastActiveDay)
      const extended = gap !== 0 || s.streak === 0
      const streak = gap === 0 ? Math.max(1, s.streak) : gap === 1 ? s.streak + 1 : 1
      const before = s.xpToday()
      const prevLevel = s.level()
      set({
        coins: s.coins + coins,
        xp: s.xp + xp,
        lifetimeCoins: s.lifetimeCoins + coins,
        streak,
        bestStreak: Math.max(s.bestStreak, streak),
        lastActiveDay: gap === 0 ? s.lastActiveDay : today,
        dailyXp: before + xp,
        dailyXpDay: today
      })
      const level = get().level()
      if (level > prevLevel) get().pushFx({ kind: 'levelup', amount: level })
      persist()
      return { streak, extended, goalReached: before < DAILY_GOAL_XP && before + xp >= DAILY_GOAL_XP }
    },

    observeAnswer: (difficulty, result, step) => {
      set((s) => ({ learner: observe(s.learner, difficulty, result, step) }))
      persist()
    },

    finishPlacement: () => {
      set((s) => ({ learner: { ...s.learner, placed: true } }))
      persist()
    },

    setLearnerOverride: (override) => {
      set((s) => ({ learner: { ...s.learner, override } }))
      persist()
    },

    claimDaily: () => {
      const today = todayStr()
      const s = get()
      if (s.dailyClaimedDay === today) return 0
      set({ dailyClaimedDay: today })
      const amount = 30 + Math.max(0, s.streak - 1) * 15
      get().award(amount, { reason: tr('day {0} 🔥', Math.max(1, s.streak)), sound: 'levelup', confetti: true })
      persist()
      return amount
    },

    recordSpin: () => {
      set((s) => ({ spins: s.spins + 1 }))
      persist()
    },

    // Buying an already-active boost stacks: the new duration extends the clock.
    buyBoost: (id) => {
      const p = powerupById(id)
      if (!p) return false
      if (!get().spend(p.price)) return false
      const until = Math.max(Date.now(), get().boosts[id] ?? 0) + p.durationMs
      set((s) => ({ boosts: { ...s.boosts, [id]: until } }))
      get().unlock('juiced')
      get().pushFx({ kind: 'toast', text: tr('{0} {1} active!', p.emoji, tr(p.name)), tone: 'good' })
      if (get().sfxOn) play('chest')
      persist()
      return true
    },

    boostActive: (id) => (get().boosts[id] ?? 0) > Date.now(),

    comboWindowMs: () => COMBO_WINDOW_MS * (get().boostActive('freeze') ? 3 : 1),

    recordBugCatch: () => {
      set((s) => ({ bugsCaught: s.bugsCaught + 1 }))
      get().unlock('bug_catcher')
      persist()
    },

    pushFx: (fx) => set((s) => ({ fx: [...s.fx, { ...fx, id: fxId++ }] })),
    popFx: (id) => set((s) => ({ fx: s.fx.filter((f) => f.id !== id) })),

    resetProfile: () => {
      set({
        coins: 0, xp: 0, lifetimeCoins: 0, combo: 0, bestCombo: 0, achievements: [],
        rewarded: {}, globalRewarded: {}, progress: {},
        streak: 0, bestStreak: 0, lastActiveDay: '', dailyClaimedDay: '', dailyXp: 0, dailyXpDay: '', spins: 0, bugsCaught: 0,
        learner: NEW_LEARNER, boosts: {}, owned: [], equipped: { ...DEFAULT_EQUIPPED }, srs: {}, bestTimes: {}
      })
      setPack(DEFAULT_EQUIPPED.sound)
      persist()
    }
  }
})

export { ACHIEVEMENTS }
