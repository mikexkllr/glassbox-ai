import { describe, expect, it } from 'vitest'
import { NEW_LEARNER, PLACEMENT_STEP, activeLevel, levelFor, observe, restoreLearner, type Learner } from '../src/renderer/lib/learner'

const PLACEMENT = [20, 45, 70]
const place = (answers: number[]) => answers.reduce((l, r, i) => observe(l, PLACEMENT[i], r, PLACEMENT_STEP), NEW_LEARNER)

describe('inferring the learner’s level', () => {
  it('assumes someone is new until they show otherwise', () => {
    expect(activeLevel(NEW_LEARNER)).toBe('new')
  })

  it('places people with three snippets', () => {
    expect(place([0, 0, 0]).level).toBe('new')
    expect(place([1, 0, 0]).level).toBe('new')
    expect(place([1, 1, 0]).level).toBe('some')
    expect(place([1, 1, 1]).level).toBe('fluent')
  })

  it('moves someone up who skipped placement but keeps answering right', () => {
    let l: Learner = NEW_LEARNER
    for (let i = 0; i < 4; i++) l = observe(l, 42, 1)
    expect(l.level).not.toBe('new')
  })

  it('does not flip level on a single answer near a threshold', () => {
    expect(levelFor(38, 'some')).toBe('some')
    expect(levelFor(38, 'new')).toBe('new')
    expect(levelFor(60, 'fluent')).toBe('fluent')
    expect(levelFor(60, 'some')).toBe('some')
  })

  it('brings someone back down who was placed too high', () => {
    let l = place([1, 1, 1])
    for (let i = 0; i < 12; i++) l = observe(l, 42, 0)
    expect(l.level).toBe('new')
  })

  it('stays in range and lets a chosen level win', () => {
    let l: Learner = { ...NEW_LEARNER, override: 'fluent' }
    for (let i = 0; i < 200; i++) l = observe(l, 10, 0)
    expect(l.skill).toBeGreaterThanOrEqual(0)
    expect(activeLevel(l)).toBe('fluent')
  })

  it('survives garbage in storage', () => {
    expect(restoreLearner(undefined)).toEqual(NEW_LEARNER)
    expect(restoreLearner({ skill: NaN, level: 'wizard', override: 3 })).toEqual(NEW_LEARNER)
    expect(restoreLearner({ skill: 400, level: 'some', placed: true }).skill).toBe(100)
  })
})
