import { tr } from '../lib/i18n'
import { useEffect, useMemo, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useGame, type Fx } from '../game/store'
import { confettiColors, coinGlyph } from '../game/cosmetics'

/** Full-screen, click-through layer that renders all the juice. */
export default function FxLayer() {
  const fx = useGame((s) => s.fx)
  const pop = useGame((s) => s.popFx)
  // Select stable ids and derive the palette/glyph — never return fresh arrays
  // from a selector (it breaks useSyncExternalStore's snapshot caching).
  const confettiId = useGame((s) => s.equipped.confetti)
  const coinId = useGame((s) => s.equipped.coin)
  const colors = useMemo(() => confettiColors(confettiId), [confettiId])
  const glyph = coinGlyph(coinId)
  const seen = useRef(new Set<number>())

  // Screen shake on big wins.
  useEffect(() => {
    for (const f of fx) {
      if (seen.current.has(f.id)) continue
      seen.current.add(f.id)
      if (f.kind === 'crit' || f.kind === 'jackpot' || f.kind === 'levelup' || f.kind === 'hype') {
        const cls = f.kind === 'jackpot' ? 'shake-hard' : 'shake'
        document.body.classList.add(cls)
        setTimeout(() => document.body.classList.remove(cls), 450)
      }
    }
    if (seen.current.size > 200) seen.current = new Set(fx.map((f) => f.id))
  }, [fx])

  return (
    <div className="pointer-events-none fixed inset-0 z-[200] overflow-hidden">
      <ComboHeat />
      <AnimatePresence>
        {fx.map((f) => (
          <FxItem key={f.id} fx={f} glyph={glyph} colors={colors} done={() => pop(f.id)} />
        ))}
      </AnimatePresence>
    </div>
  )
}

/** Escalating "screen heat" — a warm vignette + faint scanlines that intensify
 * with the current combo and melt away when it breaks. */
function ComboHeat() {
  const combo = useGame((s) => s.combo)
  if (combo < 2) return null
  const intensity = Math.min(1, (combo - 1) / 9)
  const color = combo >= 8 ? '#ff5db1' : combo >= 6 ? '#f85149' : combo >= 4 ? '#ff8a3d' : '#ffb86b'
  return (
    <>
      <motion.div
        className="absolute inset-0"
        initial={{ opacity: 0 }}
        animate={{ opacity: intensity }}
        transition={{ duration: 0.35 }}
        style={{ boxShadow: `inset 0 0 ${Math.round(180 * intensity)}px ${Math.round(60 * intensity)}px ${color}` }}
      />
      <motion.div
        className="absolute inset-0"
        initial={{ opacity: 0 }}
        animate={{ opacity: intensity * 0.1 }}
        transition={{ duration: 0.35 }}
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(255,255,255,0.6) 0px, rgba(255,255,255,0.6) 1px, transparent 1px, transparent 3px)'
        }}
      />
    </>
  )
}

/** Center of the HUD coin counter, so coin bursts can fly into it. */
function coinTarget(): { x: number; y: number } | null {
  const el = document.getElementById('coin-hud')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function FxItem({ fx, glyph, colors, done }: { fx: Fx; glyph: string; colors: string[]; done: () => void }) {
  if (fx.kind === 'coin') {
    const x = fx.x ?? window.innerWidth - 150
    const y = fx.y ?? 70
    const isCrit = !!fx.crit
    // Pop at the origin, then magnetize into the HUD coin counter.
    const target = fx.tone === 'bad' ? null : coinTarget()
    const dx = target ? target.x - x : 0
    const dy = target ? target.y - y : -80
    return (
      <motion.div
        className="absolute select-none whitespace-nowrap font-extrabold"
        style={{
          left: x,
          top: y,
          fontSize: isCrit ? 26 : 18,
          color: fx.tone === 'bad' ? '#f85149' : isCrit ? '#ff5db1' : '#ffd23f',
          textShadow: isCrit ? '0 0 14px rgba(255,93,177,0.9)' : '0 2px 8px rgba(0,0,0,0.6)'
        }}
        initial={{ opacity: 0, scale: 0.4, x: 0, y: 0 }}
        animate={{
          opacity: [0, 1, 1, 0],
          scale: [0.4, isCrit ? 1.5 : 1.15, 0.85, 0.5],
          x: [0, 0, dx * 0.45, dx],
          y: [0, -12, dy * 0.5, dy]
        }}
        exit={{ opacity: 0 }}
        transition={{ duration: isCrit ? 1.25 : 1, ease: 'easeInOut', times: [0, 0.22, 0.55, 1] }}
        onAnimationComplete={done}
      >
        +{fx.amount} {glyph}{isCrit && <span className="ml-1">×{fx.crit}!</span>}{' '}
        {fx.text && <span className="text-[12px] font-semibold text-white/80">{fx.text}</span>}
      </motion.div>
    )
  }

  if (fx.kind === 'hype') {
    return (
      <motion.div
        className="absolute inset-x-0 top-[58%] flex justify-center"
        initial={{ opacity: 0, scale: 2, y: -10 }}
        animate={{ opacity: [0, 1, 1, 0], scale: [2, 0.92, 1, 1], y: 0 }}
        transition={{ duration: 1.3, ease: 'easeOut' }}
        onAnimationComplete={done}
      >
        <div
          className="text-[40px] font-black italic tracking-tight"
          style={{
            color: '#5ee0c0',
            WebkitTextStroke: '1.5px rgba(0,0,0,0.5)',
            textShadow: '0 0 26px rgba(94,224,192,0.85), 0 4px 10px rgba(0,0,0,0.6)'
          }}
        >
          {fx.text}
        </div>
      </motion.div>
    )
  }

  if (fx.kind === 'crit') {
    return (
      <motion.div
        className="absolute inset-x-0 top-1/4 flex justify-center"
        initial={{ opacity: 0, scale: 0.3, rotate: -12 }}
        animate={{ opacity: [0, 1, 1, 0], scale: [0.3, 1.25, 1.1, 1], rotate: [-12, 4, -2, 0] }}
        transition={{ duration: 1.1, ease: 'easeOut' }}
        onAnimationComplete={done}
      >
        <div
          className="text-[64px] font-black italic"
          style={{ color: '#ff5db1', textShadow: '0 0 30px rgba(255,93,177,0.8), 0 4px 12px rgba(0,0,0,0.6)' }}
        >
          {fx.text} ×{fx.amount}
        </div>
      </motion.div>
    )
  }

  if (fx.kind === 'combo') {
    return (
      <motion.div
        className="absolute right-10 top-28 select-none text-right"
        initial={{ opacity: 0, x: 60, scale: 0.7 }}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        exit={{ opacity: 0, x: 40 }}
        transition={{ duration: 0.9, ease: 'backOut' }}
        onAnimationComplete={done}
      >
        <div className="text-[40px] font-black italic text-glass-warm" style={{ textShadow: '0 0 20px rgba(255,184,107,0.6)' }}>
          {fx.amount}x
        </div>
        <div className="text-[13px] font-bold uppercase tracking-widest text-glass-warm/80">{tr('combo')} {fx.text}</div>
      </motion.div>
    )
  }

  if (fx.kind === 'levelup') {
    return (
      <motion.div
        // Beside the lesson's results, which land in the middle at the same moment.
        className="absolute right-6 top-1/3"
        initial={{ opacity: 0, scale: 0.5, rotate: -6 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        exit={{ opacity: 0, scale: 1.3 }}
        transition={{ duration: 1.6, ease: 'backOut' }}
        onAnimationComplete={done}
      >
        <div className="rounded-2xl border-2 border-glass-accent2 bg-ink-900/90 px-8 py-5 text-center shadow-2xl">
          <div className="text-[12px] font-bold uppercase tracking-[0.3em] text-glass-accent2">{tr('level up')}</div>
          <div className="text-[52px] font-black text-white">{tr('LVL')} {fx.amount}</div>
        </div>
      </motion.div>
    )
  }

  if (fx.kind === 'toast') {
    return (
      <motion.div
        className="absolute inset-x-0 bottom-24 flex justify-center"
        initial={{ opacity: 0, y: 20, scale: 0.8 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 1.8 }}
        onAnimationComplete={done}
      >
        <div
          className={`rounded-full px-5 py-2 text-[14px] font-bold shadow-xl ${
            fx.tone === 'bad' ? 'bg-glass-del text-white' : 'bg-glass-accent2 text-ink-950'
          }`}
        >
          {fx.text}
        </div>
      </motion.div>
    )
  }

  // confetti / jackpot
  return <Confetti count={fx.kind === 'jackpot' ? 80 : 46} colors={colors} done={done} />
}

function Confetti({ count, colors, done }: { count: number; colors: string[]; done: () => void }) {
  useEffect(() => {
    const t = setTimeout(done, 2600)
    return () => clearTimeout(t)
  }, [])
  const pieces = Array.from({ length: count })
  return (
    <div className="absolute inset-0">
      {pieces.map((_, i) => {
        const left = Math.random() * 100
        const delay = Math.random() * 0.2
        const dur = 1.6 + Math.random() * 1.1
        const color = colors[i % colors.length]
        const size = 6 + Math.random() * 8
        const drift = (Math.random() - 0.5) * 240
        return (
          <motion.div
            key={i}
            className="absolute top-[-20px]"
            style={{ left: `${left}%`, width: size, height: size * 0.6, background: color, borderRadius: 2 }}
            initial={{ y: -20, opacity: 1, rotate: 0 }}
            animate={{ y: window.innerHeight + 40, x: drift, rotate: 720, opacity: [1, 1, 0.8, 0] }}
            transition={{ duration: dur, delay, ease: 'easeIn' }}
          />
        )
      })}
    </div>
  )
}
