import { useMemo } from 'react'
import { fmt } from '../lib/format'

/**
 * Граф состояний на SVG: узлы по кругу, рёбра со стрелками (толщина ∝ весу).
 * onNodeClick — для редактирования графа.
 */
export function StateGraph({ n, edges, labels, nodeValues, active, selected, onNodeClick, height = 300, showWeights = true }: {
  n: number; edges: { from: number; to: number; w: number }[]; labels?: string[]; nodeValues?: number[]; active?: number | null; selected?: number | null
  onNodeClick?: (i: number) => void; height?: number; showWeights?: boolean
}) {
  const W = 420, H = 320, cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 48
  const pos = useMemo(() => Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [cx + R * Math.cos(a), cy + R * Math.sin(a)] }), [n])
  const maxV = nodeValues ? Math.max(...nodeValues, 1e-9) : 1
  const rad = (i: number) => 16 + (nodeValues ? 14 * Math.sqrt(nodeValues[i] / maxV) : 6)
  const tone = (i: number) => `var(--s${(i % 8) + 1})`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ height, width: '100%' }} className="select-none" role="img" aria-label="Граф состояний">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1,1 L9,5 L1,9 z" fill="var(--ctl)" strokeLinejoin="round" /></marker>
        <marker id="arrA" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1,1 L9,5 L1,9 z" fill="var(--accent)" /></marker>
        <filter id="nodeGlow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7" /></filter>
      </defs>
      {edges.filter((e) => e.w > 0).map((e, k) => {
        const [x1, y1] = pos[e.from], [x2, y2] = pos[e.to]
        const hot = active === e.from
        const sw = 1 + 2.6 * Math.min(1, e.w), col = hot ? 'var(--accent)' : 'var(--ctl)', op = hot ? 1 : 0.35 + 0.5 * Math.min(1, e.w)
        const label = (x: number, y: number) => showWeights && <text x={x} y={y} textAnchor="middle" dominantBaseline="central" className="num" fontSize="13" fontWeight={hot ? 600 : 400} fill={hot ? 'var(--fg)' : 'var(--fg-2)'} stroke="var(--surface)" strokeWidth="5" strokeLinejoin="round" paintOrder="stroke">{fmt(e.w, 2)}</text>
        if (e.from === e.to) {
          const ang = Math.atan2(y1 - cy, x1 - cx), r0 = rad(e.from)
          const lx = x1 + Math.cos(ang) * (r0 + 11), ly = y1 + Math.sin(ang) * (r0 + 11)
          return <g key={k}><circle cx={lx} cy={ly} r={13} fill="none" stroke={col} strokeWidth={sw} opacity={op} />{label(lx + Math.cos(ang) * 25, ly + Math.sin(ang) * 22)}</g>
        }
        // дуга: встречные рёбра расходятся в разные стороны и не сливаются
        const twoWay = edges.some((o) => o.from === e.to && o.to === e.from && o.w > 0)
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), bend = twoWay ? 0.16 * L : 0
        const qx = (x1 + x2) / 2 - (dy / L) * bend, qy = (y1 + y2) / 2 + (dx / L) * bend
        const cut = (px: number, py: number, r: number) => { const d = Math.hypot(qx - px, qy - py); return [px + ((qx - px) / d) * r, py + ((qy - py) / d) * r] }
        const [sx, sy] = cut(x1, y1, rad(e.from) + 2), [ex, ey] = cut(x2, y2, rad(e.to) + 5)
        return (
          <g key={k}>
            <path d={`M${sx} ${sy}Q${qx} ${qy} ${ex} ${ey}`} fill="none" stroke={col} strokeWidth={sw} strokeLinecap="round" markerEnd={hot ? 'url(#arrA)' : 'url(#arr)'} opacity={op} />
            {label((sx + 2 * qx + ex) / 4, (sy + 2 * qy + ey) / 4)}
          </g>
        )
      })}
      {pos.map(([x, y], i) => {
        const on = active === i
        return (
          <g key={i} onClick={() => onNodeClick?.(i)} style={{ cursor: onNodeClick ? 'pointer' : 'default' }}>
            {on && <circle cx={x} cy={y} r={rad(i) + 3} fill="var(--accent)" opacity="0.55" filter="url(#nodeGlow)" />}
            <circle cx={x} cy={y} r={rad(i)} fill={on ? 'var(--accent)' : `color-mix(in srgb, ${tone(i)} 20%, var(--surface))`} stroke={selected === i ? 'var(--fg)' : on ? 'var(--accent)' : tone(i)} strokeWidth={selected === i ? 3 : 1.75} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize="14" fontWeight="600" fill={on ? 'var(--accent-fg)' : 'var(--fg)'}>{labels?.[i] ?? i + 1}</text>
            {nodeValues && <text x={x} y={y + rad(i) + 14} textAnchor="middle" className="num" fontSize="13" fill="var(--fg-2)" stroke="var(--surface)" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke">{fmt(nodeValues[i], 3)}</text>}
          </g>
        )
      })}
    </svg>
  )
}
