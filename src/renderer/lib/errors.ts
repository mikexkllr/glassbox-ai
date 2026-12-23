import { AI_DECLINED } from '@shared/types'
import type { Strings } from './i18n'

/** Electron wraps a failed call in plumbing nobody should have to read. */
export function cleanError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^(\w*Error):\s*/, '')
    .replace(/\s*Troubleshooting URL:[\s\S]*$/, '')
    .trim()
    .slice(0, 300)
}

/** Providers answer with JSON and status codes; say what it means and what to do. */
export function explainError(e: unknown, s: Pick<Strings, 'errDeclined' | 'errKey' | 'errBusy' | 'errOffline' | 'errNoLesson'>): string {
  const raw = cleanError(e)
  if (raw === AI_DECLINED) return s.errDeclined
  if (/^No .*API key/i.test(raw)) return raw
  // It quotes the model, who may well be talking about API keys and networks.
  if (/^The model did not submit|Recursion limit of \d+ reached/.test(raw)) return s.errNoLesson
  if (/\b(401|403)\b|api[ _-]?key|unauthori[sz]ed|authentication|permission.?denied/i.test(raw)) return s.errKey
  if (/\b(429|503|529)\b|rate.?limit|quota|overloaded|resource.?exhausted/i.test(raw)) return s.errBusy
  if (/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network|connection error/i.test(raw)) return s.errOffline
  return raw
}
