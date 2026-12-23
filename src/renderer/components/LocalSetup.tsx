import { useCallback, useEffect, useRef, useState } from 'react'
import { modelsFor, ollamaContextFor, splashBlocker, type LocalEngine, type LocalModel, type LocalStatus } from '@shared/local-models'
import { useSay } from '../lib/i18n'
import { cleanError } from '../lib/errors'
import { cn } from '../lib/files'
import { useStore } from '../store'

const LINK = 'no-drag inline-block rounded-lg bg-glass-accent px-4 py-2 text-[13px] font-bold text-ink-950 transition hover:brightness-110'
const QUIET = 'no-drag flex-none rounded-lg border border-ink-700 px-3 py-1.5 text-[12px] text-gray-200 transition-colors hover:border-ink-600 disabled:opacity-50'

/** Walks the reader from nothing to lessons written by a model on their own computer. */
export default function LocalSetup() {
  const say = useSay()
  const close = () => useStore.getState().openLocalSetup(false)
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [picked, setPicked] = useState<LocalEngine | null>(null)
  const [pull, setPull] = useState<{ model: string; part: number | null } | null>(null)
  const [trying, setTrying] = useState<string | null>(null)
  const [ready, setReady] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  // Starting an engine happens outside this window, so keep looking until it answers.
  useEffect(() => {
    box.current?.focus()
    let gone = false
    let timer: ReturnType<typeof setTimeout>
    const look = async () => {
      const next = await window.glassbox.localStatus().catch(() => null)
      if (gone) return
      if (next) setStatus(next)
      timer = setTimeout(look, 2000)
    }
    void look()
    const off = window.glassbox.onPullProgress((p) => setPull((now) => (now?.model === p.model ? p : now)))
    return () => {
      gone = true
      clearTimeout(timer)
      off()
      // Closing the window is the way out of a download. Ollama keeps what it has for the next try.
      void window.glassbox.cancelPull()
    }
  }, [])

  const activate = useCallback(async (engine: LocalEngine, model: string, memory: number) => {
    const { settings, saveSettings } = useStore.getState()
    if (!settings) return
    setError(null)
    setTrying(model)
    try {
      await saveSettings({
        ...settings,
        provider: engine,
        model,
        ...(engine === 'ollama' ? { ollamaNumCtx: Math.max(settings.ollamaNumCtx ?? 0, ollamaContextFor(memory)) } : {})
      })
      const res = await window.glassbox.testModel()
      if (res.ok) setReady(model)
      else setError(res.message)
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setTrying(null)
    }
  }, [])

  const download = async (model: string, memory: number) => {
    setError(null)
    setPull({ model, part: null })
    try {
      if (await window.glassbox.pullModel(model)) await activate('ollama', model, memory)
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setPull(null)
    }
  }

  const blocker = status && splashBlocker(status)
  // Splash is the recommended one where it runs. Somebody who already has Ollama running wants that.
  const engine: LocalEngine = picked ?? (!status || blocker || (status.ollama.running && !status.splash.running) ? 'ollama' : 'splash')
  const busy = !!pull || !!trying

  return (
    <div data-overlay className="fixed inset-0 z-[180] flex items-center justify-center bg-black/70 p-6" onClick={() => !busy && close()}>
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="local-setup-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !busy && close()}
        className="max-h-full w-[560px] overflow-y-auto rounded-2xl border border-ink-700 bg-ink-900 p-6 outline-none"
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 id="local-setup-title" className="text-[17px] font-semibold text-white">
            {say('Free AI on your own computer', 'Kostenlose KI auf deinem Computer')}
          </h2>
          <button onClick={close} aria-label={say('Close', 'Schließen')} className="no-drag text-ink-600 hover:text-white">
            ✕
          </button>
        </div>
        <p className="mb-4 text-[13px] leading-relaxed text-gray-400">
          {say('No account, no API key. Your code stays on this computer.', 'Ohne Konto, ohne API-Schlüssel. Dein Code bleibt auf diesem Computer.')}
        </p>

        {ready ? (
          <div>
            <div className="rounded-xl bg-glass-add/15 p-4 text-[13.5px] text-gray-100">
              <div className="font-semibold text-glass-add">{say('Ready!', 'Fertig!')}</div>
              <div className="mt-1 break-all">{say(`${ready} answered and will write your lessons.`, `${ready} hat geantwortet und schreibt ab jetzt deine Lektionen.`)}</div>
            </div>
            <button onClick={close} className={cn(LINK, 'mt-4 w-full text-center')}>
              {say('Start learning', "Los geht's")}
            </button>
          </div>
        ) : !status ? (
          <p className="py-6 text-center text-[13px] text-gray-400">{say('Looking at your computer…', 'Ich sehe mir deinen Computer an…')}</p>
        ) : (
          <>
            {status.platform === 'darwin' && (
              <div className="mb-4 grid grid-cols-2 gap-2">
                {(['splash', 'ollama'] as const).map((e) => (
                  <button
                    key={e}
                    disabled={busy || (e === 'splash' && !!blocker)}
                    aria-pressed={engine === e}
                    onClick={() => {
                      setPicked(e)
                      setError(null)
                    }}
                    className={cn(
                      'no-drag rounded-xl border px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-60',
                      engine === e ? 'border-glass-accent bg-glass-accent/15' : 'border-ink-700 hover:border-ink-600'
                    )}
                  >
                    <span className="block text-[13.5px] font-semibold text-white">{e === 'splash' ? 'Splash' : 'Ollama'}</span>
                    <span className="block text-[11.5px] text-gray-400">
                      {e === 'ollama'
                        ? say('Runs on almost any computer', 'Läuft auf fast jedem Computer')
                        : blocker === 'chip'
                          ? say('Needs an Apple M3 or newer', 'Braucht einen Apple M3 oder neuer')
                          : blocker === 'macos'
                            ? say('Needs macOS 26.4 or newer', 'Braucht macOS 26.4 oder neuer')
                            : blocker === 'memory'
                              ? say('Needs 16 GB of memory', 'Braucht 16 GB Arbeitsspeicher')
                              : say('Recommended for your Mac', 'Empfohlen für deinen Mac')}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {engine === 'splash' ? (
              <Splash status={status} trying={trying} onUse={(m) => activate('splash', m, status.memory)} />
            ) : (
              <Ollama
                status={status}
                trying={trying}
                pull={pull}
                onUse={(m) => activate('ollama', m, status.memory)}
                onPull={(m) => download(m, status.memory)}
              />
            )}

            {error && <div role="alert" className="mt-4 break-words rounded-lg bg-glass-del/15 px-3 py-2 text-[12.5px] text-glass-del">{error}</div>}
          </>
        )}
      </div>
    </div>
  )
}

function Splash({ status, trying, onUse }: { status: LocalStatus; trying: string | null; onUse: (model: string) => void }) {
  const say = useSay()
  const offers = modelsFor('splash', status.memory)
  const [model, setModel] = useState(offers[0]!)
  const [copied, setCopied] = useState(false)
  const command = `splash serve --model ${model.id}`

  if (status.splash.running)
    return (
      <div className="space-y-2">
        <p className="text-[13px] text-gray-300">{say('Splash is running with this model:', 'Splash läuft mit diesem Modell:')}</p>
        {status.splash.models.map((m) => (
          <Row key={m} title={m}>
            <UseButton model={m} trying={trying} onUse={onUse} />
          </Row>
        ))}
      </div>
    )

  return (
    <ol className="space-y-4">
      <Step n={1} title={say('Install Splash', 'Splash installieren')}>
        <a href="https://github.com/incoai/splash#quick-start" target="_blank" rel="noreferrer" className={LINK}>
          {say('Open the Splash page', 'Splash-Seite öffnen')}
        </a>
        <p className="mt-1.5 text-[12px] text-gray-400">
          {say('Download the Mac app there, or install it with Homebrew.', 'Lade dort die Mac-App oder installier es mit Homebrew.')}
        </p>
      </Step>
      <Step n={2} title={say('Pick a model', 'Modell wählen')}>
        <div className="space-y-1.5">
          {offers.map((m, i) => (
            <button
              key={m.id}
              aria-pressed={m.id === model.id}
              onClick={() => {
                setModel(m)
                setCopied(false)
              }}
              className={cn('no-drag block w-full rounded-lg border px-3 py-2 text-left', m.id === model.id ? 'border-glass-accent bg-glass-accent/10' : 'border-ink-700 hover:border-ink-600')}
            >
              <ModelText model={m} best={i === 0} />
            </button>
          ))}
        </div>
      </Step>
      <Step n={3} title={say('Start it', 'Starten')}>
        <p className="mb-1.5 text-[12.5px] text-gray-300">
          {say(
            `In the Splash app, download ${model.name} and start it. Or paste this into Terminal:`,
            `Lade ${model.name} in der Splash-App und starte es. Oder füg das ins Terminal ein:`
          )}
        </p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 select-text break-all rounded-lg bg-ink-950 px-3 py-2 text-[11.5px] text-gray-200">{command}</code>
          <button
            onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(true))}
            className={QUIET}
          >
            {copied ? say('Copied', 'Kopiert') : say('Copy', 'Kopieren')}
          </button>
        </div>
        <Waiting>{say('Waiting for Splash. This window notices when it is ready.', 'Ich warte auf Splash. Dieses Fenster merkt, wenn es bereit ist.')}</Waiting>
      </Step>
    </ol>
  )
}

function Ollama({
  status,
  trying,
  pull,
  onUse,
  onPull
}: {
  status: LocalStatus
  trying: string | null
  pull: { model: string; part: number | null } | null
  onUse: (model: string) => void
  onPull: (model: string) => void
}) {
  const say = useSay()
  if (!status.ollama.running)
    return (
      <div>
        <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className={LINK}>
          {say('Get Ollama', 'Ollama holen')}
        </a>
        <p className="mt-2 text-[12.5px] leading-relaxed text-gray-300">
          {say('Install it and open it once. Already installed? Then just open it.', 'Installier es und öffne es einmal. Schon installiert? Dann öffne es einfach.')}
        </p>
        <Waiting>{say('Waiting for Ollama. This window notices when it is running.', 'Ich warte auf Ollama. Dieses Fenster merkt, wenn es läuft.')}</Waiting>
      </div>
    )

  const installed = new Set(status.ollama.models)
  const offers = modelsFor('ollama', status.memory)
  const others = status.ollama.models.filter((m) => !offers.some((o) => o.id === m))
  const busy = !!pull || !!trying
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-gray-300">
        {offers.length
          ? say(`These fit your ${status.memory} GB of memory:`, `Diese passen zu deinen ${status.memory} GB Arbeitsspeicher:`)
          : say('This computer has too little memory for a model that writes good lessons.', 'Dieser Computer hat zu wenig Arbeitsspeicher für ein Modell, das gute Lektionen schreibt.')}
      </p>
      {offers.map((m, i) => (
        <div key={m.id} className="rounded-lg border border-ink-700 px-3 py-2">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <ModelText model={m} best={i === 0} />
            </div>
            {pull?.model === m.id ? (
              <button onClick={() => void window.glassbox.cancelPull()} className={QUIET}>
                {say('Cancel', 'Abbrechen')}
              </button>
            ) : installed.has(m.id) ? (
              <UseButton model={m.id} trying={trying} disabled={busy} onUse={onUse} />
            ) : (
              <button disabled={busy} onClick={() => onPull(m.id)} className={QUIET}>
                {trying === m.id ? say('Trying it out…', 'Probiere es aus…') : say('Download', 'Laden')}
              </button>
            )}
          </div>
          {pull?.model === m.id && !trying && <Progress part={pull.part} />}
        </div>
      ))}
      {status.memory < 16 && (
        <p className="text-[12px] leading-relaxed text-gray-400">
          {say('Small models write simpler lessons and make more mistakes.', 'Kleine Modelle schreiben einfachere Lektionen und machen mehr Fehler.')}
        </p>
      )}
      {others.length > 0 && (
        <>
          <p className="pt-2 text-[13px] text-gray-300">{say('Already on this computer:', 'Schon auf diesem Computer:')}</p>
          {others.map((m) => (
            <Row key={m} title={m}>
              <UseButton model={m} trying={trying} disabled={busy} onUse={onUse} />
            </Row>
          ))}
        </>
      )}
    </div>
  )
}

function ModelText({ model, best }: { model: LocalModel; best: boolean }) {
  const say = useSay()
  return (
    <>
      <span className="text-[13px] font-semibold text-white">{model.name}</span>
      {best && <span className="ml-2 rounded-full bg-glass-accent2/15 px-2 py-0.5 text-[10.5px] font-semibold text-glass-accent2">{say('recommended', 'empfohlen')}</span>}
      <span className="block text-[12px] text-gray-400">
        {say(model.en, model.de)} · {say(`${model.size} GB download`, `${String(model.size).replace('.', ',')} GB Download`)}
      </span>
    </>
  )
}

function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-ink-700 px-3 py-2">
      <span className="min-w-0 flex-1 break-all text-[13px] text-gray-100">{title}</span>
      {children}
    </div>
  )
}

function UseButton({ model, trying, disabled, onUse }: { model: string; trying: string | null; disabled?: boolean; onUse: (model: string) => void }) {
  const say = useSay()
  return (
    <button disabled={disabled || !!trying} onClick={() => onUse(model)} className={QUIET}>
      {trying === model ? say('Trying it out…', 'Probiere es aus…') : say('Use', 'Verwenden')}
    </button>
  )
}

function Progress({ part }: { part: number | null }) {
  const say = useSay()
  const pct = part === null ? 0 : Math.floor(part * 100)
  return (
    <div className="mt-2 flex items-center gap-2">
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 flex-1 overflow-hidden rounded-full bg-ink-800">
        <div className="h-full rounded-full bg-glass-accent2 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-16 text-right text-[11.5px] text-gray-400">{part === null ? say('starting…', 'startet…') : `${pct} %`}</span>
    </div>
  )
}

function Waiting({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="mt-3 flex items-center gap-2 text-[12px] text-gray-400">
      <span className="h-2 w-2 flex-none animate-pulse rounded-full bg-glass-accent2" />
      {children}
    </p>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-glass-accent text-[11px] font-bold text-ink-950">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 text-[13px] font-semibold text-gray-100">{title}</div>
        {children}
      </div>
    </li>
  )
}
