import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { todayStr, useGame } from '../src/renderer/game/store'
import { fixedKey, missKey, outstandingMistakes } from '../src/renderer/lib/lessons'

describe('streak days', () => {
  it('follow the local calendar, not UTC', () => {
    // Local wall-clock times, so this holds in whatever timezone CI runs in.
    expect(todayStr(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05')
    expect(todayStr(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
  })
})

describe('the streak', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const on = (day: number, streak: number, lastActiveDay: string) => {
    vi.setSystemTime(new Date(2026, 0, day, 20))
    useGame.setState({ streak, lastActiveDay })
  }
  const finish = () => useGame.getState().completeLesson({ xp: 10, coins: 10 })

  it('grows once a day and starts over after a missed one', () => {
    on(6, 5, '2026-01-05')
    expect(finish()).toMatchObject({ streak: 6, extended: true })
    expect(finish()).toMatchObject({ streak: 6, extended: false })
    on(9, 6, '2026-01-06')
    expect(finish()).toMatchObject({ streak: 1, extended: true })
  })

  it('survives a flight west, where it is still yesterday', () => {
    on(5, 5, '2026-01-06')
    expect(useGame.getState().streakSafeToday()).toBe(true)
    expect(finish()).toMatchObject({ streak: 5, extended: false })
    on(7, 5, useGame.getState().lastActiveDay)
    expect(finish()).toMatchObject({ streak: 6, extended: true })
  })

  it('is read again when the app stayed open overnight', () => {
    on(5, 4, '2026-01-04')
    finish()
    let shown = useGame.getState().streakSafeToday()
    const off = useGame.subscribe((s) => void (shown = s.streakSafeToday()))
    expect(shown).toBe(true)
    vi.setSystemTime(new Date(2026, 0, 6, 8))
    useGame.getState().touchDay()
    off()
    expect(shown).toBe(false)
    expect(useGame.getState().streak).toBe(5)
  })
})

describe('the profile', () => {
  it('brings a question back to Practice when it is missed again after being fixed there', () => {
    const { mark, unmark } = useGame.getState()
    const miss = (id: string) => (mark(missKey(id)), unmark(fixedKey(id)))
    const waiting = () => outstandingMistakes(useGame.getState().rewarded)
    miss('sec-a/quiz/q1')
    expect(waiting()).toEqual(['sec-a/quiz/q1'])
    mark(fixedKey('sec-a/quiz/q1'))
    expect(waiting()).toEqual([])
    miss('sec-a/quiz/q1')
    expect(waiting()).toEqual(['sec-a/quiz/q1'])
  })

  it('remembers the learner across restarts and forgets them on reset', () => {
    useGame.getState().observeAnswer(45, 1)
    useGame.getState().setLearnerOverride('some')
    const saved = JSON.parse(localStorage.getItem('glassbox.profile.v1')!)
    expect(saved.learner).toMatchObject({ answers: 1, override: 'some' })
    useGame.getState().resetProfile()
    expect(useGame.getState().learner.answers).toBe(0)
  })
})
