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
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ height, width: '100%' }} className="select-none">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--fg-2)" /></marker>
        <marker id="arrA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--accent)" /></marker>
      </defs>
      {edges.filter((e) => e.w > 0).map((e, k) => {
        const [x1, y1] = pos[e.from], [x2, y2] = pos[e.to]
        const hot = active === e.from
        const sw = 0.8 + 4 * Math.min(1, e.w)
        if (e.from === e.to) {
          const ang = Math.atan2(y1 - cy, x1 - cx), r0 = rad(e.from)
          const lx = x1 + Math.cos(ang) * (r0 + 14), ly = y1 + Math.sin(ang) * (r0 + 14)
          return (
            <g key={k}>
              <circle cx={lx} cy={ly} r={13} fill="none" stroke={hot ? 'var(--accent)' : 'var(--fg-3)'} strokeWidth={sw} opacity={0.8} />
              {showWeights && <text x={lx + Math.cos(ang) * 22} y={ly + Math.sin(ang) * 22 + 4} textAnchor="middle" className="num" fontSize="11" fill="var(--fg-2)">{fmt(e.w, 2)}</text>}
            </g>
          )
        }
        const twoWay = edges.some((o) => o.from === e.to && o.to === e.from && o.w > 0)
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L
        const off = twoWay ? 7 : 0, nx = -uy * off, ny = ux * off
        const sx = x1 + ux * rad(e.from) + nx, sy = y1 + uy * rad(e.from) + ny, ex = x2 - ux * (rad(e.to) + 3) + nx, ey = y2 - uy * (rad(e.to) + 3) + ny
        const mx = (sx + ex) / 2 + nx * 1.6, my = (sy + ey) / 2 + ny * 1.6
        return (
          <g key={k}>
            <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={hot ? 'var(--accent)' : 'var(--fg-3)'} strokeWidth={sw} markerEnd={hot ? 'url(#arrA)' : 'url(#arr)'} opacity={0.85} />
            {showWeights && <text x={mx} y={my} textAnchor="middle" className="num" fontSize="10.5" fill="var(--fg-2)" stroke="var(--surface)" strokeWidth="3" paintOrder="stroke">{fmt(e.w, 2)}</text>}
          </g>
        )
      })}
      {pos.map(([x, y], i) => (
        <g key={i} onClick={() => onNodeClick?.(i)} style={{ cursor: onNodeClick ? 'pointer' : 'default' }}>
          <circle cx={x} cy={y} r={rad(i)} fill={active === i ? 'var(--accent)' : 'var(--surface-2)'} stroke={selected === i ? 'var(--s2)' : `var(--s${(i % 8) + 1})`} strokeWidth={selected === i ? 4 : 2.5} />
          <text x={x} y={y + 4} textAnchor="middle" fontSize="13" fontWeight="600" fill={active === i ? 'var(--accent-fg)' : 'var(--fg)'}>{labels?.[i] ?? i + 1}</text>
          {nodeValues && <text x={x} y={y + rad(i) + 14} textAnchor="middle" className="num" fontSize="10.5" fill="var(--fg-2)">{fmt(nodeValues[i], 3)}</text>}
        </g>
      ))}
    </svg>
  )
}
