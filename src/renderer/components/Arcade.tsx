import { tr } from '../lib/i18n'
import { useState } from 'react'
import { motion } from 'framer-motion'
import { useGame, ACHIEVEMENTS, rankTitle, todayStr } from '../game/store'
import SlotMachine from './SlotMachine'
import GamesHub from './Games'
import Shop from './Shop'
import Review from './Review'
import SkillTree from './SkillTree'
import Coin3D from './Coin3D'
import { cn } from '../lib/files'
import { STORE_BUILD } from '../lib/build'

type Tab = 'games' | 'daily' | 'quests' | 'review' | 'shop' | 'slots' | 'skills' | 'stats'

/** Games first, and the landing tab — the 3D arcade was the least findable thing here. */
const TABS = (['games', 'daily', 'quests', 'review', 'shop', 'slots', 'skills', 'stats'] as Tab[]).filter((t) => t !== 'slots' || !STORE_BUILD)

export default function Arcade({ onClose, initialTab = 'games' }: { onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab)
  return (
    <div data-overlay className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-6" onClick={onClose}>
      <motion.div
        initial={{ scale: 0.92, opacity: 0, y: 16 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        className="max-h-full w-[600px] overflow-hidden rounded-2xl border border-glass-accent/40 bg-ink-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ink-800 px-5 py-3">
          <h2 className="flex items-center gap-2 text-[17px] font-bold text-white">
            {tr('🕹️ Arcade')}
            <span className="rounded bg-glass-accent2/20 px-1.5 py-0.5 text-[9.5px] font-black tracking-wide text-glass-accent2">
              3D
            </span>
          </h2>
          <button onClick={onClose} className="no-drag text-ink-600 hover:text-white">✕</button>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-ink-800 px-3 py-2">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                'no-drag rounded-lg px-3 py-1.5 text-[12.5px] font-medium capitalize',
                tab === t ? 'bg-glass-accent/20 text-glass-accent' : 'text-gray-400 hover:text-white'
              )}
            >
              {t === 'daily' ? tr('🔥 Daily') : t === 'quests' ? tr('🎯 Quests') : t === 'games' ? tr('🎮 Games') : t === 'review' ? tr('🔁 Review') : t === 'shop' ? tr('🛍️ Shop') : t === 'slots' ? tr('🎰 Slots') : t === 'skills' ? tr('🌳 Skills') : tr('📊 Stats')}
            </button>
          ))}
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-5">
          {tab === 'daily' && <Daily />}
          {tab === 'quests' && <Quests />}
          {tab === 'games' && <GamesHub />}
          {tab === 'review' && <Review />}
          {tab === 'shop' && <Shop />}
          {tab === 'slots' && <SlotMachine />}
          {tab === 'skills' && <SkillTree />}
          {tab === 'stats' && <Stats />}
        </div>
      </motion.div>
    </div>
  )
}

function Daily() {
  const streak = useGame((s) => s.streak)
  const bestStreak = useGame((s) => s.bestStreak)
  const claimedDay = useGame((s) => s.dailyClaimedDay)
  const claimDaily = useGame((s) => s.claimDaily)
  const [claimed, setClaimed] = useState(claimedDay === todayStr())

  const amount = 30 + Math.max(0, streak - 1) * 15

  return (
    <div className="text-center">
      <Coin3D size={110} spin={claimed ? 0.4 : 1} />
      <div className="text-[28px] font-black text-glass-warm">🔥 {streak}{tr('-day streak')}</div>
      <div className="mb-4 text-[12px] text-ink-600">{tr('best:')} {bestStreak} {tr('days · come back daily to keep it alive')}</div>

      <div className="mx-auto flex max-w-xs items-center justify-center gap-1">
        {Array.from({ length: 7 }).map((_, i) => (
          <div
            key={i}
            className={cn('h-2.5 flex-1 rounded-full', i < streak % 7 || (streak > 0 && streak % 7 === 0) ? 'bg-glass-warm' : 'bg-ink-800')}
          />
        ))}
      </div>

      <button
        disabled={claimed}
        onClick={() => {
          claimDaily()
          setClaimed(true)
        }}
        className="no-drag mt-5 rounded-xl bg-gradient-to-r from-glass-warm to-glass-accent2 px-6 py-3 text-[15px] font-black text-ink-950 transition-transform hover:scale-[1.02] disabled:opacity-50"
      >
        {claimed ? tr('Daily bonus claimed ✓') : tr('Claim daily bonus +{0}🪙', amount)}
      </button>
      {!claimed && <p className="mt-2 text-[11px] text-ink-600">{tr('grows +15🪙 for every day in your streak')}</p>}
    </div>
  )
}

interface Quest {
  id: string
  label: string
  emoji: string
  goal: number
  reward: number
  progress: (g: ReturnType<typeof useGame.getState>) => number
}

const QUESTS: Quest[] = [
  { id: 'insights8', label: 'Reveal 8 insights', emoji: '💡', goal: 8, reward: 40, progress: (g) => g.countPrefix('insight:') },
  { id: 'quiz5', label: 'Ace 5 quizzes', emoji: '🧠', goal: 5, reward: 50, progress: (g) => g.countPrefix('quizsolved:') },
  { id: 'sections3', label: 'Explore 3 sections', emoji: '📂', goal: 3, reward: 30, progress: (g) => g.countPrefix('section:open:') },
  { id: 'chest1', label: 'Open a mastery chest', emoji: '🧰', goal: 1, reward: 60, progress: (g) => g.countPrefix('chest:') },
  { id: 'combo5', label: 'Hit a 5× combo', emoji: '🔥', goal: 5, reward: 50, progress: (g) => g.bestCombo },
  { id: 'spin5', label: 'Spin the slots 5×', emoji: '🎰', goal: 5, reward: 40, progress: (g) => g.spins },
  { id: 'review5', label: 'Review 5 cards', emoji: '🔁', goal: 5, reward: 45, progress: (g) => Object.values(g.srs).flatMap(Object.keys).length },
  { id: 'bug3', label: 'Catch 3 golden bugs', emoji: '🐞', goal: 3, reward: 60, progress: (g) => g.bugsCaught },
  { id: 'boost1', label: 'Activate a power-up', emoji: '⚡', goal: 1, reward: 30, progress: (g) => (g.achievements.includes('juiced') ? 1 : 0) }
]

function Quests() {
  const g = useGame()
  const rewardOnce = useGame((s) => s.rewardOnce)

  return (
    <div className="space-y-2">
      {QUESTS.filter((q) => q.id !== 'spin5' || !STORE_BUILD).map((q) => {
        const prog = Math.min(q.goal, q.progress(g))
        const done = prog >= q.goal
        const claimed = !!g.rewarded[`quest:${q.id}`]
        const pct = Math.round((prog / q.goal) * 100)
        return (
          <div key={q.id} className="flex items-center gap-3 rounded-xl border border-ink-700 bg-ink-850/50 p-3">
            <div className="text-[24px]">{q.emoji}</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-gray-100">{tr(q.label)}</span>
                <span className="text-[11px] text-ink-600">
                  {prog}/{q.goal} · +{q.reward}🪙
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800">
                <div className="h-full rounded-full bg-glass-accent2 transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
            <button
              disabled={!done || claimed}
              onClick={() => rewardOnce(`quest:${q.id}`, q.reward, { reason: tr('quest!'), sound: 'levelup', confetti: true })}
              className={cn(
                'no-drag rounded-lg px-3 py-1.5 text-[12px] font-bold',
                claimed ? 'text-ink-600' : done ? 'bg-glass-accent2 text-ink-950 hover:brightness-110' : 'bg-ink-800 text-ink-600'
              )}
            >
              {claimed ? '✓' : done ? tr('Claim') : tr('Locked')}
            </button>
          </div>
        )
      })}
    </div>
  )
}

const SPEEDRUN_LABELS: Record<string, string> = { bughunt: '🐛 Bug Hunt', predict: '🔮 Predict the Diff' }

function Stats() {
  const g = useGame()
  const level = Math.floor(g.xp / 400) + 1
  const times = Object.entries(g.bestTimes).sort((a, b) => a[0].localeCompare(b[0]))
  const rows: [string, string | number][] = [
    [tr('Level'), `${level} · ${rankTitle(level)}`],
    [tr('Lifetime coins'), g.lifetimeCoins],
    [tr('Best combo'), `${g.bestCombo}×`],
    [tr('Best streak'), tr('{0} days', g.bestStreak)],
    [tr('Sections explored'), g.countPrefix('section:open:')],
    [tr('Insights revealed'), g.countPrefix('insight:')],
    [tr('Quizzes aced'), g.countPrefix('quizsolved:')],
    [tr('Chests opened'), g.countPrefix('chest:')],
    ...(STORE_BUILD ? [] : [[tr('Slot spins'), g.spins] as [string, number]]),
    [tr('Golden bugs caught'), g.bugsCaught],
    [tr('Cosmetics owned'), g.owned.length]
  ]
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {rows.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-ink-700 bg-ink-850/50 p-3">
            <div className="text-[11px] uppercase tracking-wide text-ink-600">{k}</div>
            <div className="text-[16px] font-bold text-white">{v}</div>
          </div>
        ))}
      </div>
      {times.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-[11px] uppercase tracking-wide text-ink-600">{tr('Speedrun bests 🏁')}</div>
          <div className="grid grid-cols-2 gap-2">
            {times.map(([k, ms]) => (
              <div key={k} className="flex items-center justify-between rounded-lg border border-ink-700 bg-ink-850/50 px-3 py-2">
                <span className="text-[12px] text-gray-300">{tr(SPEEDRUN_LABELS[k] ?? k)}</span>
                <span className="font-mono text-[13px] font-bold text-glass-accent2">{(ms / 1000).toFixed(1)}s</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4">
        <div className="mb-2 text-[11px] uppercase tracking-wide text-ink-600">{tr('Achievements')}</div>
        <div className="flex flex-wrap gap-2">
          {Object.values(ACHIEVEMENTS).map((a) => {
            const got = g.achievements.includes(a.id)
            return (
              <div
                key={a.id}
                title={tr(a.label)}
                className={cn(
                  'flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px]',
                  got ? 'border-glass-warm/40 bg-glass-warm/10 text-glass-warm' : 'border-ink-700 text-ink-600 grayscale'
                )}
              >
                <span>{a.emoji}</span>
                <span>{got ? tr(a.label) : '???'}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
