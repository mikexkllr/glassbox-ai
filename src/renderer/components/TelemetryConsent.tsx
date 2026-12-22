import { useSay } from '../lib/i18n'
import { motion } from 'framer-motion'
import { useStore } from '../store'
import * as Sentry from '@sentry/electron/renderer'
import { SENTRY_DSN, SENTRY_RELEASE } from '@shared/sentry-config'

let sentryRendererInitialized = false

export function initSentryRenderer() {
  if (sentryRendererInitialized) return
  sentryRendererInitialized = true
  // sendDefaultPii stays off: no IP address, no username, no request bodies.
  Sentry.init({ dsn: SENTRY_DSN, release: SENTRY_RELEASE, sendDefaultPii: false })
}

export default function TelemetryConsent() {
  const say = useSay()
  const settings = useStore((s) => s.settings)
  const saveSettings = useStore((s) => s.saveSettings)

  async function decide(telemetry: boolean) {
    if (!settings) return
    await saveSettings({ ...settings, telemetry })
    if (telemetry) initSentryRenderer()
  }

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, y: 28, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 230, damping: 22 }}
        className="mx-4 w-full max-w-[420px] rounded-2xl border border-ink-700 bg-ink-900 p-7 shadow-2xl"
      >
        {/* header */}
        <div className="mb-5 flex items-center gap-3">
          <span className="text-3xl">🛰️</span>
          <div>
            <h2 className="text-[16px] font-bold text-white">{say('Help us squash bugs', 'Hilf uns, Fehler zu finden')}</h2>
            <p className="text-[12px] text-ink-500">{say('takes 2 seconds to decide', 'dauert zwei Sekunden')}</p>
          </div>
        </div>

        {/* main copy */}
        <p className="mb-4 text-[13.5px] leading-relaxed text-gray-300">
          {say('When Glassbox crashes or throws an error,', 'Wenn Glassbox abstürzt oder ein Fehler auftritt, sind')}{' '}
          <span className="font-semibold text-glass-accent">{say('crash reports', 'Absturzberichte')}</span> {say('sent to', 'an')}{' '}
          <span className="font-medium text-white">Sentry</span>{' '}
          {say(
            'are the only way we can see what broke and ship a fix — we have no other telemetry.',
            'unser einziger Weg, das Problem zu sehen und zu beheben — andere Telemetrie gibt es nicht.'
          )}
        </p>

        {/* what's collected box */}
        <div className="mb-5 space-y-2 rounded-xl border border-ink-700 bg-ink-950 p-3 text-[11.5px]">
          <div className="flex items-start gap-2">
            <span className="mt-px text-glass-add">✓</span>
            <span className="text-gray-400">
              <span className="font-medium text-gray-200">{say('Collected:', 'Gesendet:')}</span>{' '}
              {say(
                'error message, stack trace, OS & app version, the action you were doing',
                'Fehlermeldung, Stacktrace, Betriebssystem- und App-Version, was du gerade getan hast'
              )}
            </span>
          </div>
          <div className="flex items-start gap-2">
            <span className="mt-px text-glass-del">✗</span>
            <span className="text-gray-400">
              <span className="font-medium text-gray-200">{say('Never added:', 'Nie beigefügt:')}</span>{' '}
              {say(
                'your code, API keys, or name. An error message can still mention a file path or quote a bit of text',
                'dein Code, API-Schlüssel oder Name. Eine Fehlermeldung kann aber einen Dateipfad nennen oder ein Stück Text zitieren'
              )}
            </span>
          </div>
        </div>

        {/* buttons */}
        <div className="flex flex-col gap-2">
          <button
            onClick={() => decide(true)}
            className="no-drag w-full rounded-xl bg-glass-accent py-2.5 text-[13.5px] font-bold text-ink-950 transition hover:brightness-110 active:scale-[0.98]"
          >
            {say('Enable crash reporting', 'Absturzberichte einschalten')}
          </button>
          <button
            onClick={() => decide(false)}
            className="no-drag w-full rounded-xl border border-ink-700 py-2.5 text-[13px] font-medium text-gray-500 transition hover:border-ink-500 hover:text-gray-300 active:scale-[0.98]"
          >
            {say('No thanks, keep it off', 'Nein danke, aus lassen')}
          </button>
        </div>

        <p className="mt-4 text-center text-[11px] text-ink-600">
          {say('You can change this anytime in', 'Jederzeit änderbar in den')}{' '}
          <button
            onClick={() => useStore.getState().openSettings(true)}
            className="no-drag underline hover:text-gray-400"
          >
            {say('Settings', 'Einstellungen')}
          </button>
          .
        </p>
      </motion.div>
    </div>
  )
}
