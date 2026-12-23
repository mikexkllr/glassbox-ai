import { useEffect } from 'react'
import { useStore } from './store'
import { useGame } from './game/store'
import Onboarding from './components/Onboarding'
import Walkthrough from './components/Walkthrough'
import SettingsModal from './components/Settings'
import TelemetryConsent, { initSentryRenderer } from './components/TelemetryConsent'
import AiConsent from './components/AiConsent'
import LocalSetup from './components/LocalSetup'
import ToastStack from './components/ToastStack'
import FxLayer from './components/FxLayer'
import CursorTrail from './components/CursorTrail'

export default function App() {
  const screen = useStore((s) => s.screen)
  const settingsOpen = useStore((s) => s.settingsOpen)
  const localSetupOpen = useStore((s) => s.localSetupOpen)
  const settings = useStore((s) => s.settings)
  const init = useStore((s) => s.init)
  const handleAgentEvent = useStore((s) => s.handleAgentEvent)

  useEffect(() => {
    init()
      .then(() => {
        const s = useStore.getState().settings
        if (s?.telemetry) initSentryRenderer()
      })
      .catch((err) => console.error('[init] failed:', err))
    // Again on every return to the window: the app may have been open overnight.
    const { touchDay } = useGame.getState()
    touchDay()
    window.addEventListener('focus', touchDay)
    const off = window.glassbox.onAgentEvent(handleAgentEvent)
    return () => {
      window.removeEventListener('focus', touchDay)
      off()
    }
  }, [])

  // Show consent dialog on first launch (telemetry not yet decided).
  const needsConsent = settings !== null && settings?.telemetry === undefined

  return (
    <div className="h-full">
      {screen === 'onboarding' ? <Onboarding /> : <Walkthrough />}
      {settingsOpen && <SettingsModal />}
      {localSetupOpen && <LocalSetup />}
      {needsConsent && <TelemetryConsent />}
      <AiConsent />
      <ToastStack />
      <FxLayer />
      <CursorTrail />
    </div>
  )
}
