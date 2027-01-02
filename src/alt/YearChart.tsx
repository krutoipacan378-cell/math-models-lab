/** Линейный график «сейчас и для сравнения» (год к году, факт к прогнозу) с наведением: Alt Data → Power, Jets. */
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { fmtPct } from './components'

export type Arr = (number | null)[]
export const YEAR = 364 // тот же день недели год назад
export const num = (a: Arr) => a.filter((q): q is number => q != null)
export const mean = (a: number[]) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : NaN)
export const ruDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
/** Среднее за последние n дней к тем же дням год назад; нужно хотя бы 80% пар. */
export function yoy(a: Arr, n: number) {
  let p = 0, q = 0, c = 0
  for (let i = Math.max(YEAR, a.length - n); i < a.length; i++) { const x = a[i], y = a[i - YEAR]; if (x != null && y != null) { p += x; q += y; c++ } }
  return c >= n * 0.8 && q > 0 ? p / q - 1 : NaN
}
/** Скользящее среднее 7 дней: убирает провалы выходных. */
export const smooth = (a: Arr): Arr => a.map((_, i) => { const q = num(a.slice(Math.max(0, i - 6), i + 1)); return q.length >= 5 ? mean(q) : null })
/** Последние 12 месяцев и годом раньше, готовые для YearChart. */
export function yearView(v: Arr, allDates: string[]) {
  const sm = smooth(v), n = v.length, k = n - YEAR, dates = allDates.slice(k)
  return { a: sm.slice(k), b: sm.slice(Math.max(0, k - YEAR), n - YEAR), raw: v.slice(k), names: ['последние 12 месяцев', 'годом раньше'] as const, bName: 'годом раньше', label: (i: number) => ruDate(dates[i]),
    ticks: dates.map((d, i) => ({ i, d })).filter((q) => q.d.slice(8) === '01').map((q) => ({ i: q.i, t: `${q.d.slice(5, 7)}.${q.d.slice(2, 4)}` })) }
}

export function YearChart({ a, b, raw, names, label, ticks, title, zero, fmt, unit, bName }: { fmt: (v: number) => string; unit: string; bName: string; a: Arr; b: Arr; raw: Arr | null; names: readonly [string, string]; label: (i: number) => string; ticks: { i: number; t: string }[]; title: string; zero: boolean }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360), [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  const n = a.length, vals = [...num(a), ...num(b)]
  if (num(a).length < 2) return <div className="alt-load num">Нет данных за этот период</div>
  const H = 250, pl = 56, pr = 18, lo0 = Math.min(...vals), hi0 = Math.max(...vals), pad = (hi0 - lo0 || 1) * 0.08, lo = zero ? Math.min(0, lo0) : lo0 - pad, hi = hi0 + pad || 1
  const x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr), y = (v: number) => 10 + (1 - (v - lo) / (hi - lo)) * (H - 34)
  const line = (q: Arr) => q.map((v, i) => (v == null ? '' : `${i && q[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).join('')
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (n - 1))))) }
  const step = w > 520 || ticks.length < 9 ? 1 : 3, h = hover, A = h == null ? null : a[h], B = h == null ? null : b[h]
  return (
    <div ref={wrap} className="relative">
      <div className="num flex flex-wrap gap-x-5 gap-y-1 px-[var(--alt-pad)] pb-1 pt-1 text-[13px] text-fg-2"><span className="mr-auto">{title}, {unit}{raw ? ', среднее за 7 дней' : ''}</span><span><i className="alt-key text-[var(--market)]" />{names[0]}</span><span><i className="alt-key is-dash text-fg-3" />{names[1]}</span></div>
      <svg width={w} height={H} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} className="block select-none" style={{ touchAction: 'pan-y' }} role="img" aria-label={`${title}: ${names[0]} и ${names[1]}`}>
        {[0, 1, 2, 3].map((k) => { const v = lo + ((hi - lo) * k) / 3; return <g key={k}><line x1={pl} x2={w - pr} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text x={pl - 8} y={y(v) + 3} fontSize={13} textAnchor="end" fill="var(--alt-fg-3)" className="num">{fmt(v)}</text></g> })}
        {ticks.filter((_, k) => k % step === 0).map((q) => <text key={q.i} x={x(q.i)} y={H - 6} fontSize={13} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{q.t}</text>)}
        <path d={line(b)} fill="none" stroke="var(--alt-fg-3)" strokeWidth={1.5} strokeDasharray="5 4" />
        {num(a).length === n && <path d={`${line(a)}L${x(n - 1)} ${y(lo)}L${x(0)} ${y(lo)}Z`} fill="var(--market)" opacity={0.07} />}
        <path className="pw-line" d={line(a)} fill="none" stroke="var(--market)" strokeWidth={2} strokeLinejoin="round" />
        {h != null && <><line x1={x(h)} x2={x(h)} y1={8} y2={H - 22} stroke="var(--alt-fg-3)" />{A != null && <circle cx={x(h)} cy={y(A)} r={3.5} fill="var(--market)" />}</>}
      </svg>
      {h != null && (
        <div className="pw-tip alt-tip num pointer-events-none absolute top-9 w-[196px]" style={{ left: x(h) > w / 2 ? Math.max(0, x(h) - 206) : x(h) + 10 }}>
          <div className="text-[var(--alt-fg-3)]">{label(h)}</div>
          <div><span>■</span> {A == null ? 'нет данных' : `${fmt(A)} ${unit}`}</div>
          <div className="text-[var(--alt-fg-2)]"><span className="text-[var(--alt-fg-3)]">■</span> {B == null ? 'нет данных' : `${fmt(B)} ${unit}, ${bName}`}</div>
          {A != null && B != null && B > 0 && <div>разница {fmtPct(A / B - 1, 1)}</div>}
          {raw?.[h] != null && <div className="text-[var(--alt-fg-3)]">за сам день {fmt(raw[h]!)} {unit}</div>}
        </div>
      )}
    </div>
  )
}
