import { describe, expect, it } from 'vitest'
import { overviewSchema, withOwnIds } from '../src/main/agent/schema'

describe('the sections of a course', () => {
  const ids = (...xs: string[]) => withOwnIds(xs.map((id) => ({ id }))).map((p) => p.id)

  it('each have an id of their own, and leave good ones alone', () => {
    expect(ids('sec-auth', 'sec-flow')).toEqual(['sec-auth', 'sec-flow'])
    expect(ids('auth', 'auth', 'auth-2', 'auth')).toEqual(['auth', 'auth-2', 'auth-2-2', 'auth-3'])
  })

  it('never take the name of something else the app keeps', () => {
    expect(ids('overview', 'warmup', ' ')).toEqual(['overview-2', 'warmup-2', 'section'])
  })

  it('are not optional', () => {
    const empty = overviewSchema.safeParse({ sections: [] })
    expect(empty.error?.issues.map((i) => i.message)).toContain('A course needs at least one section.')
  })
})
