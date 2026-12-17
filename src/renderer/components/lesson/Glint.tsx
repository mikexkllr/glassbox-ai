import { motion } from 'framer-motion'

export type Mood = 'idle' | 'thinking' | 'happy' | 'oops'

/** Eyes and mouth per mood, in the 100×100 box of the character. */
const FACE: Record<Mood, { eyes: 'open' | 'smile' | 'up'; mouth: string }> = {
  idle: { eyes: 'open', mouth: 'M 42 62 Q 50 68 58 62' },
  thinking: { eyes: 'up', mouth: 'M 45 64 L 55 64' },
  happy: { eyes: 'smile', mouth: 'M 39 59 Q 50 74 61 59 Z' },
  oops: { eyes: 'open', mouth: 'M 43 66 Q 50 60 57 66' }
}

/** Glint: the glass cube from the logo, given a face. The tutor's whole presence in a lesson. */
export default function Glint({ mood = 'idle', size = 64 }: { mood?: Mood; size?: number }) {
  const f = FACE[mood]
  const dy = f.eyes === 'up' ? -4 : 0
  return (
    <motion.svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden
      animate={mood === 'happy' ? { y: [0, -9, 0] } : mood === 'oops' ? { rotate: [0, -7, 6, 0] } : { y: 0, rotate: 0 }}
      transition={{ duration: 0.45 }}
    >
      <defs>
        <linearGradient id="glint-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7c9cff" />
          <stop offset="55%" stopColor="#5ee0c0" />
          <stop offset="100%" stopColor="#ffb86b" />
        </linearGradient>
      </defs>
      <polygon points="50,8 88,29 88,71 50,92 12,71 12,29" fill="url(#glint-body)" stroke="#0a0c10" strokeWidth="2" strokeLinejoin="round" />
      <polygon points="50,8 88,29 50,42 12,29" fill="#fff" opacity="0.34" />
      <polygon points="88,29 88,71 50,92 50,42" fill="#0a0c10" opacity="0.1" />
      {f.eyes === 'smile' ? (
        <g fill="none" stroke="#0a0c10" strokeWidth="4.5" strokeLinecap="round">
          <path d="M 31 53 Q 36 46 41 53" />
          <path d="M 59 53 Q 64 46 69 53" />
        </g>
      ) : (
        <g className="gb-blink" fill="#0a0c10">
          <ellipse cx="36" cy={52 + dy} rx="5" ry="6.5" />
          <ellipse cx="64" cy={52 + dy} rx="5" ry="6.5" />
          <circle cx="38" cy={49.5 + dy} r="1.8" fill="#fff" />
          <circle cx="66" cy={49.5 + dy} r="1.8" fill="#fff" />
        </g>
      )}
      <path d={f.mouth} fill={mood === 'happy' ? '#0a0c10' : 'none'} stroke="#0a0c10" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </motion.svg>
  )
}
