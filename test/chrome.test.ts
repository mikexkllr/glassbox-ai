import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SLOT_META, COSMETICS } from '../src/renderer/game/cosmetics'
import { POWERUPS } from '../src/renderer/game/powerups'
import { ACHIEVEMENTS, rankTitle } from '../src/renderer/game/store'
import { CODEBASE_TOPIC } from '../src/shared/types'
import { CHROME_DE } from '../src/renderer/lib/chrome-de'
import { tr } from '../src/renderer/lib/i18n'
import { useStore } from '../src/renderer/store'

const dirs = ['src/renderer/components', 'src/renderer/game']
const sources = dirs.flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(f)).map((f) => `${d}/${f}`))
const holes = (s: string) => [...s.matchAll(/\{\d\}/g)].map((m) => m[0]).sort().join()

describe('text around the lessons', () => {
  it('has German for every tr() in the code', () => {
    const missing = sources.flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(/\btr\((?:'([^'\n]+)'|"([^"\n]+)")/g)]
        .map((m) => m[1] ?? m[2])
        .filter((k) => !(k in CHROME_DE))
        .map((k) => `${f}: ${k}`)
    )
    expect(missing).toEqual([])
  })

  it('has German for everything the agent reports while it works', () => {
    const reported = ['src/main/agent/agent.ts', 'src/renderer/store.ts'].flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(/(?:message|status): (?:topicMode \? )?((?:(?:'[^'\n]+…'|`[^`\n]+…`)(?: : )?)+)/g)]
        .flatMap((m) => [...m[1].matchAll(/'([^'\n]+)'|`([^`\n]+)`/g)])
        .map((m) => m[1] ?? m[2].replace(/\$\{[^}]+\}/, '{0}'))
    )
    expect(reported.length).toBeGreaterThanOrEqual(9)
    expect(reported.filter((k) => !(k in CHROME_DE))).toEqual([])
  })

  it('keeps every placeholder', () => {
    for (const [en, de] of Object.entries(CHROME_DE)) expect(holes(de), en).toBe(holes(en))
  })

  it('covers the shop and the achievements', () => {
    const texts = [
      ...Object.values(SLOT_META).flatMap((m) => [m.label, m.hint]),
      ...COSMETICS.map((c) => c.blurb),
      ...POWERUPS.flatMap((p) => [p.name, p.blurb]),
      ...Object.values(ACHIEVEMENTS).map((a) => a.label)
    ]
    expect(texts.filter((x) => x && !(x in CHROME_DE))).toEqual([])
  })

  it('follows the chosen language', () => {
    useStore.setState({ settings: { language: 'de' } as never })
    expect(tr('{0} days', 3)).toBe('3 Tage')
    expect(tr(CODEBASE_TOPIC)).not.toBe(CODEBASE_TOPIC)
    expect(rankTitle(1)).toBe('Praktikant')
    useStore.setState({ settings: { language: 'en' } as never })
    expect(tr('{0} days', 3)).toBe('3 days')
  })
})
