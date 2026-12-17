import { beforeEach, describe, expect, it, vi } from 'vitest'

const LS_KEY = 'glassbox.profile.v1'
const DAY = 86_400_000

/** The game store as it comes up with this profile on disk. */
async function launch(profile?: object) {
  if (profile) localStorage.setItem(LS_KEY, JSON.stringify(profile))
  vi.resetModules()
  return (await import('../src/renderer/game/store')).useGame.getState
}

describe('review cards', () => {
  beforeEach(() => localStorage.removeItem(LS_KEY))

  it('belong to their course: the same question id elsewhere is another card', async () => {
    const game = await launch()
    game().setScope('shop')
    game().reviewCard('sec-auth:q1', true)
    expect(game().dueCount(['sec-auth:q1'])).toBe(0)
    game().setScope('blog')
    expect(game().dueCount(['sec-auth:q1'])).toBe(1)
    game().reviewCard('sec-auth:q1', false)
    game().setScope('shop')
    expect(game().dueCount(['sec-auth:q1'])).toBe(0)
  })

  it('from before that go to every course that had solved them, and none is lost', async () => {
    const saved = { due: Date.now() + 5 * DAY, ease: 2.5, reps: 3 }
    const old = {
      coins: 70,
      srs: { 'sec-auth:q1': saved, 'sec-gone:q9': saved },
      progress: { shop: { 'quizsolved:sec-auth:q1': true }, blog: { 'quizsolved:sec-auth:q1': true }, wiki: {} }
    }
    let game = await launch(old)
    for (let i = 0; i < 2; i++) {
      for (const [course, due] of [['shop', 0], ['blog', 0], ['wiki', 1]] as const) {
        game().setScope(course)
        expect(game().dueCount(['sec-auth:q1']), course).toBe(due)
      }
      expect(JSON.stringify(game().srs)).toContain('sec-gone:q9')
      game().reviewCard('sec-other:q1', true) // writes the profile
      game = await launch() // and again from what was written
    }
    game().setScope('shop')
    game().reviewCard('sec-auth:q1', true)
    const card = JSON.parse(localStorage.getItem(LS_KEY)!).srs.shop['sec-auth:q1']
    expect(card.reps).toBe(4) // carried on, not started over
  })
})
