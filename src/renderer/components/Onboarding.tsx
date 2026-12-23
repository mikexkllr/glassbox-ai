import { useSay } from '../lib/i18n'
import { useEffect, useMemo } from 'react'
import { motion } from 'framer-motion'
import { useStore } from '../store'
import { useGame, rankTitle } from '../game/store'
import { play } from '../game/sfx'
import { cn } from '../lib/files'
import BranchPicker, { BranchFetchButton, BranchSync } from './BranchPicker'
import { CODEBASE_TOPIC, PROVIDERS, PROVIDER_LABELS, REPO_URL, type CourseSummary } from '@shared/types'

export default function Onboarding() {
  const say = useSay()
  const repoPath = useStore((s) => s.repoPath)
  const branches = useStore((s) => s.branches)
  const base = useStore((s) => s.base)
  const feature = useStore((s) => s.feature)
  const busy = useStore((s) => s.busyDiff)
  const error = useStore((s) => s.error)
  const settings = useStore((s) => s.settings)
  const journeyMode = useStore((s) => s.journeyMode)
  const topic = useStore((s) => s.topic)

  const pickRepo = useStore((s) => s.pickRepo)
  const setBase = useStore((s) => s.setBase)
  const setFeature = useStore((s) => s.setFeature)
  const setJourneyMode = useStore((s) => s.setJourneyMode)
  const setTopic = useStore((s) => s.setTopic)
  const startPr = useStore((s) => s.startWalkthrough)
  const startTopic = useStore((s) => s.startTopicJourney)
  const openSettings = useStore((s) => s.openSettings)
  const openLocalSetup = useStore((s) => s.openLocalSetup)
  const start = journeyMode === 'pr' ? startPr : startTopic
  const courses = useStore((s) => s.courses)
  const loadCourses = useStore((s) => s.loadCourses)
  const resume = useStore((s) => s.resumeCourse)
  useEffect(() => void loadCourses(), [])

  const coins = useGame((s) => s.coins)
  const xp = useGame((s) => s.xp)
  const streak = useGame((s) => s.streak)
  const sfxOn = useGame((s) => s.sfxOn)
  const level = Math.floor(xp / 400) + 1

  const repoName = repoPath?.split('/').pop()
  const ready =
    !!repoPath &&
    !busy &&
    (journeyMode === 'pr' ? !!base && !!feature : !!base && (journeyMode === 'codebase' || topic.trim().length > 0))
  const returning = xp > 0 || coins > 0

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <AuroraBg />
      <FloatingEmoji />

      <div className="drag h-10 w-full flex-none" />

      <div className="relative z-10 flex min-h-0 flex-1 justify-center overflow-y-auto p-8">
        <div className="my-auto w-full max-w-xl">
          {/* ── hero ───────────────────────────────────────────── */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 220, damping: 20 }}
            className="mb-7 text-center"
          >
            <Logo />

            <h1 className="mt-3 text-[40px] font-black leading-none tracking-tight">
              <span className="gb-hue bg-gradient-to-r from-glass-accent via-glass-accent2 to-glass-warm bg-clip-text text-transparent">
                GLASSBOX
              </span>
            </h1>
            <p className="mt-2 text-[14.5px] font-medium leading-relaxed text-gray-300">
              {say('learn your own codebase,', 'lern deine eigene Codebase,')} <span className="text-glass-accent2">{say('one bite-sized lesson at a time', 'Häppchen für Häppchen')}</span>
              <br />
              {say('no coding experience needed — it adapts to you', 'ganz ohne Vorwissen — es passt sich dir an')} 🧠✨
            </p>

            {returning && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.15 }}
                className="mx-auto mt-4 flex w-fit items-center gap-3 rounded-full border border-glass-warm/30 bg-ink-900/70 px-4 py-1.5 backdrop-blur"
              >
                <Stat emoji="🏅" label={`Lv.${level}`} sub={rankTitle(level)} />
                <span className="h-4 w-px bg-ink-700" />
                <Stat emoji="🪙" label={coins.toLocaleString()} sub={say('coins', 'Münzen')} />
                {streak > 0 && (
                  <>
                    <span className="h-4 w-px bg-ink-700" />
                    <Stat emoji="🔥" label={`${streak}d`} sub={say('streak', 'Serie')} />
                  </>
                )}
              </motion.div>
            )}
          </motion.div>

          {courses.length > 0 && <Continue courses={courses} busy={busy} onResume={resume} />}

          {/* ── setup card ─────────────────────────────────────── */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="rounded-2xl border border-ink-700/80 bg-ink-850/60 p-5 shadow-2xl shadow-glass-accent/5 backdrop-blur-xl"
          >
            <Step n={1} label={say('drop a repo 📁', 'wähl ein Repo 📁')}>
              <button
                onClick={() => {
                  if (sfxOn) play('whoosh')
                  pickRepo()
                }}
                className={cn(
                  'no-drag w-full rounded-xl border border-dashed px-4 py-3.5 text-left text-[14px] transition-all',
                  repoPath
                    ? 'border-glass-accent2/50 bg-glass-accent2/5'
                    : 'border-ink-600 bg-ink-900/60 hover:border-glass-accent/60 hover:bg-glass-accent/5'
                )}
              >
                {repoPath ? (
                  <span className="text-gray-100">
                    ✅ <span className="font-semibold">{repoName}</span>{' '}
                    <span className="text-ink-600">— {repoPath}</span>
                  </span>
                ) : (
                  <span className="text-ink-600">{say('tap to pick a local git repo… we cook from here 👨‍🍳', 'tippe, um ein lokales Git-Repo zu wählen… den Rest kochen wir 👨‍🍳')}</span>
                )}
              </button>
            </Step>

            {repoPath && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}>
                <Step n={2} label={say('pick your quest 🧭', 'wähl deine Quest 🧭')} aside={<BranchFetchButton />}>
                  <div className="mb-2 flex items-center gap-1 rounded-full border border-ink-700 bg-ink-900/60 p-0.5">
                    {(
                      [
                        { m: 'codebase' as const, label: say('🎓 whole codebase', '🎓 ganze Codebase') },
                        { m: 'pr' as const, label: say('⚔️ a change', '⚔️ eine Änderung') },
                        { m: 'topic' as const, label: say('❓ a question', '❓ eine Frage') }
                      ]
                    ).map(({ m, label }) => (
                      <button
                        key={m}
                        onClick={() => setJourneyMode(m)}
                        className={cn(
                          'no-drag flex-1 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors',
                          journeyMode === m ? 'bg-glass-accent text-ink-950' : 'text-gray-300 hover:text-white'
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {journeyMode === 'pr' ? (
                    branches.length > 0 && (
                      <>
                        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                          <BranchPicker label={say('base — what you got', 'Basis — was du hast')} value={base} onChange={setBase} />
                          <span className="pb-2 text-[16px]">🆚</span>
                          <BranchPicker label={say('feature — the new sauce', 'Feature — das Neue')} value={feature} onChange={setFeature} />
                        </div>
                        <BranchSync names={[base, feature]} />
                      </>
                    )
                  ) : (
                    <>
                      {branches.length > 0 && (
                        <div className="mb-2">
                          <BranchPicker label={journeyMode === 'codebase' ? say('branch to learn', 'Branch zum Lernen') : say('branch to ask about', 'Branch für deine Frage')} value={base} onChange={setBase} />
                          <BranchSync names={[base]} />
                        </div>
                      )}
                      {journeyMode === 'topic' && (<>
                      <input
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && ready) {
                            if (sfxOn) play('levelup')
                            start()
                          }
                        }}
                        placeholder={say('how does authentication work? where do requests get validated? …', 'Wie funktioniert der Login? Wo werden Anfragen geprüft? …')}
                        className="no-drag w-full rounded-xl border border-ink-600 bg-ink-900/60 px-4 py-3 text-[14px] text-gray-100 placeholder:text-ink-600 focus:border-glass-accent/60 focus:outline-none"
                      />
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {TOPIC_IDEAS.map(([en, de]) => say(en, de)).map((t) => (
                          <button
                            key={t}
                            onClick={() => setTopic(t)}
                            className="no-drag rounded-full border border-ink-700 bg-ink-900/50 px-2.5 py-1 text-[11px] text-gray-300 transition-colors hover:border-glass-accent2/50 hover:text-white"
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                      </>)}
                      <p className="mt-2 text-[12.5px] text-ink-600">
                        {journeyMode === 'codebase'
                          ? say('a course from zero: what the project does, how it runs, then every important part 🧠', 'ein Kurs von null: was das Projekt macht, wie es läuft, dann jeder wichtige Teil 🧠')
                          : say("we'll build a course through the code that answers it 🧠", 'wir bauen dir einen Kurs durch den Code, der sie beantwortet 🧠')}
                      </p>
                    </>
                  )}
                </Step>
              </motion.div>
            )}

            {error && (
              <div className="mb-3 rounded-lg bg-glass-del/15 px-3 py-2 text-[12.5px] text-glass-del">💀 {error}</div>
            )}

            <div className="mt-2 flex items-center gap-3">
              <motion.button
                onClick={() => {
                  if (sfxOn) play('levelup')
                  start()
                }}
                disabled={!ready}
                whileHover={ready ? { scale: 1.02 } : {}}
                whileTap={ready ? { scale: 0.98 } : {}}
                className={cn(
                  'no-drag relative flex-1 overflow-hidden rounded-xl px-5 py-3.5 text-[15px] font-black transition-all',
                  ready
                    ? 'gb-bob bg-gradient-to-r from-glass-accent via-glass-accent2 to-glass-warm text-ink-950 shadow-lg shadow-glass-accent/30'
                    : 'cursor-not-allowed bg-ink-800 text-ink-600'
                )}
              >
                {ready && (
                  <span className="pointer-events-none absolute inset-0 -skew-x-12">
                    <span className="gb-shimmer absolute inset-y-0 left-0 w-1/3 bg-white/30 blur-md" />
                  </span>
                )}
                <span className="relative">
                  {busy
                    ? journeyMode !== 'pr'
                      ? say('scouting the code… 🔭', 'erkunde den Code… 🔭')
                      : say('cooking the diff… 🍳', 'koche den Diff… 🍳')
                    : ready
                      ? say("let's gooo 🚀", "los geht's 🚀")
                      : !repoPath
                        ? say('pick a repo first 👆', 'erst ein Repo wählen 👆')
                        : journeyMode === 'topic'
                          ? say('type a question 👆', 'stell eine Frage 👆')
                          : say('pick the branches 👆', 'wähl die Branches 👆')}
                </span>
              </motion.button>
              <button
                onClick={() => openSettings(true)}
                className="no-drag rounded-xl border border-ink-700 px-4 py-3.5 text-[13px] text-gray-300 transition-colors hover:border-glass-accent/50 hover:text-white"
              >
                ⚙ {settings ? PROVIDER_LABELS[settings.provider] : say('Settings', 'Einstellungen')}
              </button>
            </div>
            {settings && PROVIDERS[settings.provider].group !== 'local' && (
              <button
                onClick={() => openLocalSetup(true)}
                className="no-drag mt-3 w-full text-center text-[12.5px] text-gray-300 underline decoration-ink-600 underline-offset-4 transition-colors hover:text-white"
              >
                {say('No API key? Use a free AI on your own computer', 'Kein API-Schlüssel? Nimm eine kostenlose KI auf deinem Computer')}
              </button>
            )}
          </motion.div>

          <PerkRow />
          <p className="mt-4 text-center text-[12px] text-gray-400">
            {say('Glassbox is open source.', 'Glassbox ist Open Source.')}{' '}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="no-drag underline decoration-ink-600 underline-offset-4 transition-colors hover:text-white">
              {say('See the code on GitHub', 'Zum Code auf GitHub')}
            </a>
          </p>
        </div>
      </div>

      <Ticker />
    </div>
  )
}

function Continue({ courses, busy, onResume }: { courses: CourseSummary[]; busy: boolean; onResume: (key: string) => void }) {
  const say = useSay()
  return (
    <div className="mb-4">
      <div className="mb-2 text-[12.5px] font-semibold text-gray-200">{say('keep going ▶', 'weitermachen ▶')}</div>
      <div className="grid grid-cols-1 gap-2">
        {courses.slice(0, 3).map((c) => {
          const pct = c.total ? Math.round((c.done / c.total) * 100) : 0
          const repo = c.repoPath.split(/[\\/]/).pop()
          const what = c.mode === 'pr' ? `${c.base} → ${c.feature}` : c.topic === CODEBASE_TOPIC ? say('whole codebase', 'ganze Codebase') : c.topic
          return (
            <button
              key={c.key}
              type="button"
              disabled={busy}
              onClick={() => onResume(c.key)}
              className="no-drag flex items-center gap-4 rounded-xl border border-ink-700 bg-ink-850/70 px-4 py-3 text-left backdrop-blur transition-colors hover:border-glass-accent2/60 disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-bold text-white">{c.title}</span>
                <span className="block truncate text-[12.5px] text-gray-400">
                  {repo} · {what}
                </span>
              </span>
              <span className="w-28 flex-none">
                <span className="block text-right text-[12px] font-bold text-gray-300">
                  {c.done}/{c.total} {say('lessons', 'Lektionen')}
                </span>
                <span className="mt-1 block h-2 overflow-hidden rounded-full bg-ink-800">
                  <span className="block h-full rounded-full bg-glass-accent2" style={{ width: `${pct}%` }} />
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ── animated prism logo ─────────────────────────────────────── */
function Logo() {
  return (
    <div className="relative mx-auto h-[88px] w-[88px]">
      <div className="gb-glow absolute inset-0 rounded-[28px] bg-gradient-to-br from-glass-accent via-glass-accent2 to-glass-warm blur-xl" />
      <motion.div
        whileHover={{ rotate: 8, scale: 1.05 }}
        className="relative grid h-full w-full place-items-center rounded-[26px] border border-white/10 bg-ink-900/80 backdrop-blur"
      >
        <svg viewBox="0 0 100 100" className="h-[58px] w-[58px]">
          <defs>
            <linearGradient id="gbprism" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7c9cff" />
              <stop offset="50%" stopColor="#5ee0c0" />
              <stop offset="100%" stopColor="#ffb86b" />
            </linearGradient>
          </defs>
          {/* incoming beam */}
          <line x1="2" y1="50" x2="38" y2="50" stroke="#e6e9ef" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
          {/* glass cube */}
          <g className="gb-spin" style={{ transformOrigin: '50px 50px' }}>
            <polygon points="50,18 80,35 80,68 50,85 20,68 20,35" fill="url(#gbprism)" opacity="0.18" />
            <polygon
              points="50,18 80,35 80,68 50,85 20,68 20,35"
              fill="none"
              stroke="url(#gbprism)"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <line x1="50" y1="18" x2="50" y2="85" stroke="url(#gbprism)" strokeWidth="1.5" opacity="0.6" />
            <line x1="20" y1="35" x2="80" y2="68" stroke="url(#gbprism)" strokeWidth="1.5" opacity="0.5" />
            <line x1="80" y1="35" x2="20" y2="68" stroke="url(#gbprism)" strokeWidth="1.5" opacity="0.5" />
          </g>
          {/* split rainbow output */}
          <line x1="64" y1="48" x2="98" y2="40" stroke="#7c9cff" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="64" y1="52" x2="98" y2="52" stroke="#5ee0c0" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="64" y1="56" x2="98" y2="64" stroke="#ffb86b" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </motion.div>
    </div>
  )
}

function Stat({ emoji, label, sub }: { emoji: string; label: string; sub: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[15px]">{emoji}</span>
      <span className="text-[13px] font-bold text-white">{label}</span>
      <span className="text-[11px] text-ink-600">{sub}</span>
    </div>
  )
}

const TOPIC_IDEAS = [
  ['how does auth work?', 'wie funktioniert der Login?'],
  ['what happens on startup?', 'was passiert beim Start?'],
  ['how is state managed?', 'wie wird der Zustand verwaltet?'],
  ['where does data get persisted?', 'wo werden Daten gespeichert?']
]

const PERKS = [
  { emoji: '🎯', en: 'fits your level', de: 'passt zu deinem Level' },
  { emoji: '💬', en: 'a tutor in every lesson', de: 'Tutor in jeder Lektion' },
  { emoji: '🔁', en: 'mistakes come back', de: 'Fehler kommen wieder' },
  { emoji: '🔥', en: 'daily streak', de: 'tägliche Serie' }
]

function PerkRow() {
  const say = useSay()
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
      {PERKS.map((p, i) => (
        <motion.div
          key={say(p.en, p.de)}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 + i * 0.07 }}
          className="whitespace-nowrap flex items-center gap-1.5 rounded-full border border-ink-700/70 bg-ink-900/50 px-3 py-1 text-[11.5px] text-gray-300 backdrop-blur"
        >
          <span>{p.emoji}</span>
          {say(p.en, p.de)}
        </motion.div>
      ))}
    </div>
  )
}

function AuroraBg() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="gb-aurora absolute -left-32 -top-32 h-96 w-96 rounded-full bg-glass-accent/40" />
      <div className="gb-aurora absolute -right-24 top-10 h-80 w-80 rounded-full bg-glass-accent2/30" style={{ animationDelay: '-5s' }} />
      <div className="gb-aurora absolute bottom-[-6rem] left-1/3 h-96 w-96 rounded-full bg-glass-warm/25" style={{ animationDelay: '-9s' }} />
    </div>
  )
}

const EMOJIS = ['🪙', '✨', '🧠', '🔥', '💎', '🚀', '🎰', '⚡️', '🪙', '💯']

function FloatingEmoji() {
  const items = useMemo(
    () =>
      Array.from({ length: 14 }).map((_, i) => ({
        emoji: EMOJIS[i % EMOJIS.length],
        left: Math.random() * 100,
        delay: Math.random() * 12,
        dur: 9 + Math.random() * 9,
        size: 14 + Math.random() * 20
      })),
    []
  )
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {items.map((it, i) => (
        <span
          key={i}
          className="gb-float absolute bottom-0 select-none opacity-0"
          style={{
            left: `${it.left}%`,
            fontSize: `${it.size}px`,
            animationDelay: `${it.delay}s`,
            animationDuration: `${it.dur}s`
          }}
        >
          {it.emoji}
        </span>
      ))}
    </div>
  )
}

function Ticker() {
  const phrase = 'NO CAP CODE REVIEW 💯  ·  TOUCH GRASS LATER 🌱  ·  UNDERSTAND THE VIBES 🧠  ·  COINS = DOPAMINE 🪙  ·  GLASSBOX MAXXING 🚀  ·  '
  return (
    <div className="relative z-10 flex-none overflow-hidden border-t border-ink-800/60 bg-ink-900/40 py-1.5 backdrop-blur">
      <div className="flex w-max gb-marquee whitespace-nowrap text-[11px] font-bold tracking-widest text-ink-600">
        <span>{phrase.repeat(2)}</span>
        <span>{phrase.repeat(2)}</span>
      </div>
    </div>
  )
}

function Step({
  n,
  label,
  aside,
  children
}: {
  n: number
  label: string
  /** Optional right-aligned control in the step header (e.g. the fetch button). */
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-glass-accent to-glass-accent2 text-[11px] font-bold text-ink-950">
          {n}
        </span>
        <span className="text-[12.5px] font-semibold text-gray-200">{label}</span>
        {aside && <span className="ml-auto">{aside}</span>}
      </div>
      {children}
    </div>
  )
}
