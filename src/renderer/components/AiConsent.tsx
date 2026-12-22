import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { aiRecipient } from '@shared/types'
import { useSay } from '../lib/i18n'
import { useStore } from '../store'

/** Asks before the first code goes to an AI provider. The main process holds the request until this is answered. */
export default function AiConsent() {
  const say = useSay()
  const settings = useStore((s) => s.settings)
  const saveSettings = useStore((s) => s.saveSettings)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => window.glassbox.onAiConsentRequest(() => setOpen(true)), [])

  // It can open on top of a running lesson, whose shortcuts would otherwise take the keys.
  useEffect(() => {
    if (!open) return
    box.current?.focus()
    const keep = (e: KeyboardEvent) => e.stopPropagation()
    window.addEventListener('keydown', keep, true)
    return () => window.removeEventListener('keydown', keep, true)
  }, [open])

  const who = settings && aiRecipient(settings)
  if (!open || !settings || !who) return null

  async function decide(ok: boolean) {
    try {
      if (ok) await saveSettings({ ...settings!, aiConsent: [...(settings!.aiConsent ?? []), who!.id] })
    } finally {
      setOpen(false)
      await window.glassbox.answerAiConsent(ok)
    }
  }

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <motion.div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-consent-title"
        initial={{ opacity: 0, y: 28, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 230, damping: 22 }}
        className="mx-4 w-full max-w-[440px] rounded-2xl border border-ink-700 bg-ink-900 p-7 shadow-2xl outline-none"
      >
        <h2 id="ai-consent-title" className="mb-3 text-[17px] font-bold text-white">
          {say(`Send your code to ${who.name}?`, `Deinen Code an ${who.name} senden?`)}
        </h2>
        <p className="mb-4 text-[13.5px] leading-relaxed text-gray-300">
          {say(
            'An AI writes your lessons. For that, Glassbox sends it parts of the repository you opened.',
            'Eine KI schreibt deine Lektionen. Dafür schickt Glassbox ihr Teile des geöffneten Repositorys.'
          )}
        </p>
        <dl className="mb-4 space-y-2.5 rounded-xl border border-ink-700 bg-ink-950 p-3.5 text-[12.5px] leading-relaxed">
          <div>
            <dt className="font-medium text-gray-200">{say('What is sent', 'Was gesendet wird')}</dt>
            <dd className="text-gray-400">
              {say(
                'Code, file names and changes from this repository, your questions, and answers you type yourself.',
                'Code, Dateinamen und Änderungen aus dem Repository, deine Fragen und Antworten, die du selbst eintippst.'
              )}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-200">{say('Who receives it', 'Wer es bekommt')}</dt>
            <dd className="break-words text-gray-400">
              {who.name}
              {who.host && ` (${who.host})`}
              {who.gateway && say(', which passes it on to the company running the model', ', das es an den Betreiber des Modells weitergibt')}.{' '}
              {say('Their terms and privacy policy apply.', 'Es gelten deren Bedingungen und Datenschutzregeln.')}
            </dd>
          </div>
        </dl>
        <p className="mb-5 text-[12px] leading-relaxed text-gray-400">
          {say(
            'Only agree if you may share this code. To keep it on your computer, choose a local model in Settings. You can withdraw permission there too.',
            'Stimm nur zu, wenn du diesen Code weitergeben darfst. Soll er auf deinem Computer bleiben, wähle in den Einstellungen ein lokales Modell. Dort kannst du die Erlaubnis auch zurücknehmen.'
          )}
        </p>
        <div className="flex flex-col gap-2">
          <button
            onClick={() => decide(true)}
            className="no-drag w-full rounded-xl bg-glass-accent py-2.5 text-[13.5px] font-bold text-ink-950 transition hover:brightness-110 active:scale-[0.98]"
          >
            {say('Allow', 'Erlauben')}
          </button>
          <button
            onClick={() => decide(false)}
            className="no-drag w-full rounded-xl border border-ink-700 py-2.5 text-[13px] font-medium text-gray-300 transition hover:border-ink-500 hover:text-white active:scale-[0.98]"
          >
            {say("Don't send", 'Nicht senden')}
          </button>
        </div>
      </motion.div>
    </div>
  )
}
