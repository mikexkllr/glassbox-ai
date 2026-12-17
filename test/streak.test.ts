import { describe, expect, it } from 'vitest'
import { todayStr, useGame } from '../src/renderer/game/store'

describe('streak days', () => {
  it('follow the local calendar, not UTC', () => {
    // Local wall-clock times, so this holds in whatever timezone CI runs in.
    expect(todayStr(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05')
    expect(todayStr(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
  })
})

describe('the profile', () => {
  it('remembers the learner across restarts and forgets them on reset', () => {
    useGame.getState().observeAnswer(45, 1)
    useGame.getState().setLearnerOverride('some')
    const saved = JSON.parse(localStorage.getItem('glassbox.profile.v1')!)
    expect(saved.learner).toMatchObject({ answers: 1, override: 'some' })
    useGame.getState().resetProfile()
    expect(useGame.getState().learner.answers).toBe(0)
  })
})
