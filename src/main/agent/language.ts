import { app } from 'electron'
import { LANGUAGE_NAME, resolveLanguage, type Settings } from '@shared/types'

/**
 * What language every string the model writes comes out in. `app.getLocale()` is
 * what the renderer sees as `navigator.language`, so 'auto' lands on the same
 * language on both sides.
 */
export function languageBrief(settings: Settings): string {
  const lang = resolveLanguage(settings.language, app.getLocale())
  if (lang === 'en') return ''
  return `\n\nLANGUAGE
Write EVERY string you submit in ${LANGUAGE_NAME[lang]} — titles, summaries, stories, questions, options, explanations, hints, captions, all of it. Keep code, identifiers, file paths and the terms themselves in their original form, and explain them in ${LANGUAGE_NAME[lang]}. Never mix the two languages inside one sentence beyond an identifier.`
}
