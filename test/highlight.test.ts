import { createHighlighter } from 'shiki'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tokenize, type Line } from '../src/renderer/lib/highlight'

const flat = (ls: Line[]) => ls.map((l) => l.map((t) => [t.content, t.color, t.offset]))

describe('code colouring', () => {
  it('gives the same result in chunks as in one go, even inside a long comment', async () => {
    const comment = `/*\n${'still a comment: const x = 1\n'.repeat(60)}*/\n`
    const code = comment + readFileSync('src/renderer/components/PokeableCode.tsx', 'utf8').replace(/\r\n/g, '\n')
    const hl = await createHighlighter({ themes: ['nord'], langs: ['tsx'], engine: createJavaScriptRegexEngine() })
    const whole = hl.codeToTokens(code, { lang: 'tsx', theme: 'nord' }).tokens
    expect(flat(await tokenize(code, 'tsx', 'nord'))).toEqual(flat(whole))
    expect(flat(await tokenize(code.replace(/\n/g, '\r\n'), 'tsx', 'nord'))).toEqual(flat(whole))
  })

  it('shows unknown languages as plain text and keeps every line', async () => {
    const lines = await tokenize('a\n\nb', 'klingon', 'no-such-theme')
    expect(lines.map((l) => l.map((t) => t.content).join(''))).toEqual(['a', '', 'b'])
  })

  it('handles many blocks asked for at once, in several languages', async () => {
    const langs = ['typescript', 'python', 'go', 'vue', 'text']
    const all = await Promise.all(langs.map((l) => tokenize('x = 1', l)))
    expect(all.every((l) => l.length === 1)).toBe(true)
  })
})
