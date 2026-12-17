import { useMemo } from 'react'
import type { ConceptDiagram } from '@shared/types'
import { cn } from '../../lib/files'

const W = 680
const NODE_W = 138
const NODE_H = 88

interface Spot {
  x: number
  y: number
  row: number
}

/** One row up to four boxes, then two. Positions are box centres. */
function layout(n: number): { spots: Spot[]; height: number } {
  const perRow = n <= 4 ? n : 3
  const rows = Math.ceil(n / perRow)
  const height = rows === 1 ? 216 : 340
  const spots = Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / perRow)
    const inRow = row === rows - 1 ? n - row * perRow : perRow
    return { x: (W / inRow) * ((i % perRow) + 0.5), y: rows === 1 ? height / 2 : row === 0 ? 92 : 248, row }
  })
  return { spots, height }
}

/**
 * Where an arrow runs. Within a row, going right arcs over the boxes and going
 * back arcs under them, so "asks" and "answers" between the same two boxes never
 * sit on top of each other.
 */
function arrow(a: Spot, b: Spot): string {
  if (a.row === b.row) {
    const dir = b.x > a.x ? -1 : 1
    const y = a.y + (dir * NODE_H) / 2
    const bend = y + dir * Math.min(62, 34 + Math.abs(b.x - a.x) * 0.06)
    const shift = b.x > a.x ? 14 : -14
    return `M ${a.x + shift} ${y} C ${a.x + shift} ${bend}, ${b.x - shift} ${bend}, ${b.x - shift} ${y + dir * 5}`
  }
  const down = b.y > a.y ? 1 : -1
  const y1 = a.y + (down * NODE_H) / 2
  const y2 = b.y - (down * NODE_H) / 2 - down * 5
  const shift = down * 12
  return `M ${a.x + shift} ${y1} C ${a.x + shift} ${y1 + down * 34}, ${b.x + shift} ${y2 - down * 34}, ${b.x + shift} ${y2}`
}

/**
 * A concept as boxes with something travelling between them. `upTo` hops have
 * happened; the latest one is live. The player owns the stepping.
 */
export default function ConceptPicture({
  diagram,
  upTo,
  selected,
  onPick,
  nodeClass,
  hideTarget
}: {
  diagram: ConceptDiagram
  /** How many hops have been shown so far. */
  upTo: number
  selected?: string | null
  onPick?: (id: string) => void
  nodeClass?: (id: string) => string | undefined
  /** Recall exercise: show that something leaves, but not where it goes. */
  hideTarget?: boolean
}) {
  const { spots, height } = useMemo(() => layout(diagram.nodes.length), [diagram])
  const at = useMemo(() => new Map(diagram.nodes.map((n, i) => [n.id, spots[i]])), [diagram, spots])
  const shown = diagram.steps.slice(0, upTo)
  const live = shown[shown.length - 1]

  return (
    <div className="relative w-full" style={{ aspectRatio: `${W} / ${height}` }}>
      <svg viewBox={`0 0 ${W} ${height}`} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          {[
            ['cp-live', '#5ee0c0'],
            ['cp-past', '#4a556e']
          ].map(([id, color]) => (
            <marker key={id} id={id} viewBox="0 0 8 8" refX="5" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M 0 0 L 8 4 L 0 8 z" fill={color} />
            </marker>
          ))}
        </defs>
        {shown.map((s, i) => {
          const isLive = i === shown.length - 1
          if (isLive && hideTarget) return null
          const d = arrow(at.get(s.from)!, at.get(s.to)!)
          return (
            <g key={i}>
              <path
                d={d}
                fill="none"
                stroke={isLive ? '#5ee0c0' : '#3a4560'}
                strokeWidth={isLive ? 3 : 2}
                strokeLinecap="round"
                markerEnd={`url(#${isLive ? 'cp-live' : 'cp-past'})`}
              />
              {isLive && <circle key={`p${i}`} r="7" fill="#ffb86b" className="gb-packet" style={{ offsetPath: `path('${d}')` }} />}
            </g>
          )
        })}
      </svg>
      {diagram.nodes.map((n, i) => {
        const involved = !!live && (live.from === n.id || (!hideTarget && live.to === n.id))
        const Box = onPick ? 'button' : 'div'
        return (
          <Box
            key={n.id}
            {...(onPick ? { type: 'button' as const, onClick: () => onPick(n.id), 'aria-pressed': selected === n.id } : {})}
            className={cn(
              'no-drag absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 text-center transition-colors',
              nodeClass?.(n.id) ??
                (involved || selected === n.id
                  ? 'border-glass-accent2 bg-[#12252a] text-white'
                  : 'border-ink-700 bg-ink-900 text-gray-300'),
              onPick && 'cursor-pointer hover:brightness-125'
            )}
            style={{
              left: `${(spots[i].x / W) * 100}%`,
              top: `${(spots[i].y / height) * 100}%`,
              width: `${(NODE_W / W) * 100}%`,
              height: `${(NODE_H / height) * 100}%`
            }}
          >
            <span className="text-[24px] leading-none">{n.icon}</span>
            <span className="line-clamp-2 text-[13px] font-bold leading-tight">{n.label}</span>
          </Box>
        )
      })}
    </div>
  )
}
