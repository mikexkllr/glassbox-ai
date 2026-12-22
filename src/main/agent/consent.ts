import type { WebContents } from 'electron'
import { AI_DECLINED, aiAllowed, type Settings } from '@shared/types'
import { getSettings } from '../store/settings.js'
import { makeModel } from './model.js'

/** The question on screen, if there is one. Everything that wants the model meanwhile waits for the same answer. */
let asking: { answer: Promise<boolean>; settle: (ok: boolean) => void } | null = null

/**
 * Code goes to a company only after the reader agreed to that company. Every
 * call that hands the model something from the repository passes through here,
 * so no screen can forget to ask.
 */
export async function requireAiConsent(window: WebContents): Promise<void> {
  const settings: Settings = await getSettings()
  if (aiAllowed(settings)) return
  await makeModel(settings) // no key yet? Say that first, there is nothing to agree to.

  if (!asking) {
    let settle!: (ok: boolean) => void
    const answer = new Promise<boolean>((resolve) => (settle = resolve))
    asking = { answer, settle }
    const gone = () => answerAiConsent(false)
    window.once('destroyed', gone)
    void answer.then(() => {
      if (!window.isDestroyed()) window.removeListener('destroyed', gone)
    })
    window.send('ai:consent')
  }
  const ok = await asking.answer
  // The saved permission counts, not the click: it names who may receive the code.
  if (!ok || !aiAllowed(await getSettings())) throw new Error(AI_DECLINED)
}

export function answerAiConsent(ok: boolean): void {
  const open = asking
  asking = null
  open?.settle(ok)
}
