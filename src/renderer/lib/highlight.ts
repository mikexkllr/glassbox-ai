import { createHighlighter, type BundledLanguage, type BundledTheme, type GrammarState, type Highlighter, type ThemedToken } from 'shiki'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

const DEFAULT_THEME = 'vitesse-dark'
// Every theme the shop can equip must be bundled here so it's ready to switch to.
const THEMES = [
  'vitesse-dark', 'github-dark', 'one-dark-pro', 'nord', 'tokyo-night', 'dracula',
  'catppuccin-mocha', 'synthwave-84'
]
const LANGS = [
  'typescript', 'tsx', 'javascript', 'jsx', 'python', 'go', 'rust', 'java', 'kotlin',
  'json', 'yaml', 'toml', 'markdown', 'bash', 'sql', 'html', 'css', 'scss',
  'c', 'cpp', 'csharp', 'ruby', 'php', 'swift', 'vue'
]

let hp: Promise<Highlighter> | null = null

/** The highlighter, with this language and theme ready. Grammars are slow to compile, so each one
 * loads the first time some code needs it rather than all of them up front. */
async function get(lang: string, theme: string): Promise<Highlighter> {
  // Use the pure-JS regex engine so we don't load WASM (blocked by the renderer CSP).
  if (!hp) hp = createHighlighter({ themes: [], langs: [], engine: createJavaScriptRegexEngine() })
  const hl = await hp
  await Promise.all([lang === 'text' ? null : hl.loadLanguage(lang as BundledLanguage), hl.loadTheme(theme as BundledTheme)])
  return hl
}

export type Line = ThemedToken[]

/** Lines coloured before the window gets a turn to paint and take clicks. */
const CHUNK = 40
const breathe = () => new Promise<void>((r) => setTimeout(r))

// One block at a time: a page full of code would otherwise freeze the window until all of it is done.
let queue: Promise<unknown> = Promise.resolve()

/** Tokenize code into per-line themed tokens. Falls back to plain text / default theme. */
export function tokenize(code: string, lang: string, theme = DEFAULT_THEME): Promise<Line[]> {
  const job = queue.then(() => colour(code, lang, theme))
  queue = job.catch(() => {})
  return job
}

async function colour(code: string, lang: string, theme: string): Promise<Line[]> {
  const language = LANGS.includes(lang) ? lang : 'text'
  const useTheme = THEMES.includes(theme) ? theme : DEFAULT_THEME
  const hl = await get(language, useTheme)
  // Windows line endings would leave a stray \r at the end of every chunk.
  const rows = code.split(/\r?\n/)
  const out: Line[] = []
  let grammarState: GrammarState | undefined
  let offset = 0
  for (let i = 0; i < rows.length; i += CHUNK) {
    await breathe()
    const part = rows.slice(i, i + CHUNK).join('\n')
    const res = hl.codeToTokens(part, { lang: language as BundledLanguage, theme: useTheme, grammarState })
    for (const line of res.tokens) out.push(line.map((t) => ({ ...t, offset: t.offset + offset })))
    // Carry on mid-comment or mid-string where the last chunk stopped.
    grammarState = res.grammarState
    offset += part.length + 1
  }
  return out
}
