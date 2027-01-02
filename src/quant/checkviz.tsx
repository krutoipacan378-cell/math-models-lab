import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCanvas } from '../hooks/useCanvas'
import { usePalette } from '../hooks/useTheme'
import { FONT } from '../lib/font'
import { money, pc, spc, when } from './data'
import type { Mode } from './engine'
import type { Bin } from './score'

/** Ряд прогнозов с известным исходом: r и q в долях лог-цены. */
export type Done = { t: number[]; s: number[]; r: number[]; p: number[]; q?: number[][] }

const rgba = (c: string, a: number) => { const h = c.trim().replace('#', ''); return `rgba(${[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',')},${a})` }
/** Ширина блока в пикселях: график рисуется один к одному, подписи не сжимаются на телефоне. */
function useWidth(def: number) {
  const ref = useRef<HTMLDivElement>(null), [w, set] = useState(def)
  useLayoutEffect(() => { const e = ref.current; if (!e) return; const ro = new ResizeObserver(() => set(Math.max(240, Math.round(e.getBoundingClientRect().width)))); ro.observe(e); return () => ro.disconnect() }, [])
  return { ref, w }
}

/** Калибровка: по горизонтали что сказали, по вертикали как вышло. Диагональ: честный прогноз. */
export function Calib({ bins }: { bins: Bin[] }) {
  const { ref, w: W } = useWidth(510), [on, setOn] = useState<number | null>(null)
  const b = bins.filter((x) => x.n >= 5), H = Math.round(Math.max(270, Math.min(380, W * 0.62))), L = 40, B = 46, R = 16, T = 26, x1 = Math.max(0.6, Math.ceil(Math.max(...b.map((x) => x.said), 0.55) * 20 + 0.5) / 20), y0 = 0.3, y1 = Math.max(0.8, x1)
  const x = (v: number) => L + ((v - 0.5) / (x1 - 0.5)) * (W - L - R), y = (v: number) => T + ((y1 - Math.max(y0, Math.min(y1, v))) / (y1 - y0)) * (H - T - B), mx = Math.max(...b.map((z) => z.n), 1), yt = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].filter((v) => v <= y1), e = Math.min(x1, y1), sel = on === null ? null : b[on]
  return (
    <div ref={ref} className="relative" onPointerLeave={() => setOn(null)}>
      <svg width={W} height={H} className="block" role="img" aria-label={'Калибровка. ' + b.map((z) => `сказано ${pc(z.said, 0)}, вышло ${pc(z.was, 0)}, прогнозов ${z.n}`).join('; ')}>
        {yt.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text x={L - 9} y={y(v) + 4.5} textAnchor="end" fontSize="13" fill="var(--fg-3)">{Math.round(v * 100)}</text></g>)}
        {Array.from({ length: Math.round((x1 - 0.5) * 20) + 1 }, (_, i) => 0.5 + i * 0.05).filter((_, i, a) => a.length < 7 || i % 2 === 0).map((v) => <text key={v} x={x(v)} y={H - B + 20} textAnchor="middle" fontSize="13" fill="var(--fg-3)">{Math.round(v * 100)}</text>)}
        <text x={0} y={13} fontSize="13" fill="var(--fg-2)">Сбылось, %</text><text x={W - R} y={H - 5} textAnchor="end" fontSize="13" fill="var(--fg-2)">Названо моделью, %</text>
        <path d={`M${x(0.5)} ${y(0.5)}L${x(e)} ${y(e)}V${y(y0)}H${x(0.5)}Z`} fill="var(--model)" opacity="0.06" />
        <line x1={x(0.5)} y1={y(0.5)} x2={x(e)} y2={y(e)} stroke="var(--model)" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
        {b.map((z, i) => { const X = x(z.said), r = 4 + 7 * Math.sqrt(z.n / mx); return (
          <g key={z.lo} onPointerEnter={() => setOn(i)}>
            <path d={`M${X} ${y(z.ci[0])}V${y(z.ci[1])}M${X - 5} ${y(z.ci[0])}h10M${X - 5} ${y(z.ci[1])}h10`} stroke="var(--fg-3)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            <circle cx={X} cy={y(z.was)} r={r + 5} fill="var(--market)" opacity={on === i ? 0.22 : 0.1} /><circle cx={X} cy={y(z.was)} r={r} fill="var(--market)" stroke="var(--surface)" strokeWidth="2" /><circle cx={X} cy={y(z.was)} r="22" fill="transparent" />
          </g>) })}
      </svg>
      {sel && <div className="q-tip" style={{ top: Math.max(0, y(sel.was) - 86), ...(x(sel.said) > W / 2 ? { right: W - x(sel.said) + 16 } : { left: x(sel.said) + 16 }) }}><span>Прогнозов {sel.n.toLocaleString('ru-RU')}</span><b>Сказано {pc(sel.said)}, вышло {pc(sel.was)}</b></div>}
    </div>
  )
}

/** Интервалы: сколько обещано (риска) и сколько раз цена попала (полоса). */
export function Cover({ cov }: { cov: { k: number; ci: [number, number]; w: number }[] }) {
  return (
    <ul className="q-cover">{cov.map((x, i) => { const want = [0.5, 0.8, 0.95][i]; return (
      <li key={i}>
        <p><span>Интервал <b>{pc(want, 0)}</b></span><span className="q-big">{pc(x.k)}</span></p>
        <div role="img" aria-label={`Обещано ${pc(want, 0)}, попала ${pc(x.k)}`}><i style={{ width: x.k * 100 + '%' }} /><u style={{ left: x.ci[0] * 100 + '%', width: (x.ci[1] - x.ci[0]) * 100 + '%' }} /><s style={{ left: want * 100 + '%' }} /></div>
        <p className="text-fg-3"><span>погрешность {pc(x.ci[0])} – {pc(x.ci[1])}</span><span>ширина {pc(x.w, 2)}</span></p>
      </li>) })}</ul>
  )
}

/** Колокол: 1 000 случайных трейдеров и место модели среди них. */
export function Bell({ sums, mine, label }: { sums: Float64Array; mine: number; label: string }) {
  const pal = usePalette()
  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h); ctx.font = '13px ' + FONT
    const pad = (sums[sums.length - 1] - sums[0]) * 0.08, a = Math.min(sums[0], mine) - pad, b = Math.max(sums[sums.length - 1], mine) + pad, T = 42, B = 28, n = Math.max(40, Math.floor(w / 6)), ct = new Float64Array(n), x = (v: number) => ((v - a) / (b - a)) * w
    for (const v of sums) ct[Math.min(n - 1, Math.floor(((v - a) / (b - a)) * n))]++
    const sm = ct.map((_, i) => { let s = 0, k = 0; for (let j = -4; j <= 4; j++) { const g = Math.exp((-j * j) / 8); if (ct[i + j] !== undefined) { s += g * ct[i + j]; k += g } } return s / k }), m = Math.max(...sm), base = h - B, X = x(mine)
    const top = () => { ctx.beginPath(); for (let i = 0; i < n; i++) { const px = ((i + 0.5) / n) * w, py = base - (sm[i] / m) * (base - T); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py) } }
    for (const [l, r, c, k] of [[0, X, pal.model, 0.5], [X, w, pal.fg3, 0.28]] as const) {
      ctx.save(); ctx.beginPath(); ctx.rect(l, 0, r - l, h); ctx.clip()
      const gr = ctx.createLinearGradient(0, T, 0, base); gr.addColorStop(0, rgba(c, k)); gr.addColorStop(1, rgba(c, 0.05)); top(); ctx.lineTo(w, base); ctx.lineTo(0, base); ctx.closePath(); ctx.fillStyle = gr; ctx.fill()
      top(); ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore()
    }
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, base + 0.5); ctx.lineTo(w, base + 0.5); ctx.stroke()
    ctx.strokeStyle = pal.market; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X, base); ctx.lineTo(X, 26); ctx.stroke()
    ctx.font = '600 13px ' + FONT; const tw = ctx.measureText(label).width + 18, tx = Math.max(0, Math.min(w - tw, X - tw / 2)); ctx.fillStyle = pal.market; ctx.beginPath(); ctx.roundRect(tx, 2, tw, 25, 7); ctx.fill(); ctx.fillStyle = pal.surface; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(label, tx + 9, 15); ctx.textBaseline = 'alphabetic'; ctx.font = '13px ' + FONT
    ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.fillText(spc(a, 0), 0, h - 8); ctx.textAlign = 'right'; ctx.fillText(spc(b, 0), w, h - 8)
    if (a < 0 && b > 0 && x(0) > 70 && x(0) < w - 70) { ctx.textAlign = 'center'; ctx.fillText('0', x(0), h - 8); ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x(0), base); ctx.lineTo(x(0), base + 6); ctx.stroke() }
  }, [sums, mine, label, pal])
  return <canvas ref={ref} className="block h-[260px] w-full md:h-[300px]" role="img" aria-label={`Итоги случайных трейдеров от ${spc(sums[0], 0)} до ${spc(sums[sums.length - 1], 0)}. ${label}`} />
}

/** Стена прогнозов: одна клетка, один прогноз. Яркая: сторона угадана, бледная: нет. Стрелками и нажатием открывается любой. */
export function Wall({ d, mode, max = 4000 }: { d: Done; mode: Mode; max?: number }) {
  const pal = usePalette(), from = Math.max(0, d.r.length - max), n = d.r.length - from, [picked, setSel] = useState<number | null>(null), sel = Math.max(0, Math.min(n - 1, picked ?? n - 1)), box = useRef({ c: 1, s: 12 })
  const hit = (i: number) => d.p[from + i] > 0.5 === d.r[from + i] > 0
  const [w0, setW] = useState(0), cell = Math.max(7, Math.min(22, Math.floor(Math.sqrt(((w0 || 1200) * 420) / n)))), cols = Math.max(1, Math.floor((w0 || 1200) / cell)), rows = Math.ceil(n / cols)
  const { ref } = useCanvas((ctx, w, h) => {
    if (Math.abs(w - w0) > 1) { setW(w); return }
    box.current = { c: cols, s: cell }; ctx.clearRect(0, 0, w, h); const g = cell > 9 ? 2 : 1, cs = getComputedStyle(document.documentElement), on = cs.getPropertyValue('--d4'), off = cs.getPropertyValue('--d1')
    for (let i = 0; i < n; i++) { ctx.fillStyle = hit(i) ? on : off; ctx.beginPath(); ctx.roundRect((i % cols) * cell, Math.floor(i / cols) * cell, cell - g, cell - g, Math.min(4, cell / 5)); ctx.fill() }
    ctx.strokeStyle = pal.market; ctx.lineWidth = 2; ctx.strokeRect(Math.max(1, (sel % cols) * cell - 1), Math.max(1, Math.floor(sel / cols) * cell - 1), cell + 1, cell + 1)
  }, [d, pal, sel, w0, cols, cell])
  const k = from + sel
  return (
    <div>
      <canvas ref={ref} tabIndex={0} role="img" aria-label={`Стена из ${n} прогнозов, угадано ${Array.from({ length: n }, (_, i) => hit(i)).filter(Boolean).length}. Стрелки выбирают прогноз.`} className="block w-full cursor-crosshair" style={{ height: rows * cell + 2 }}
        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(), { c, s } = box.current, X = Math.floor((e.clientX - b.left) / s), i = Math.floor((e.clientY - b.top) / s) * c + X; if (X < c && i >= 0 && i < n) setSel(i) }}
        onKeyDown={(e) => { const m = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key]; if (m) { e.preventDefault(); setSel((s) => Math.max(0, Math.min(n - 1, (s ?? (m > 0 ? -m : n)) + m))) } }} />
      <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13.5px] text-fg-2"><span className="q-key"><i style={{ background: 'var(--d4)' }} />направление угадано</span><span className="q-key"><i style={{ background: 'var(--d1)' }} />не угадано</span><span className="text-fg-3">Нажмите на клетку, чтобы открыть прогноз.{from > 0 && ` Показаны последние ${n.toLocaleString('ru-RU')} из ${d.r.length.toLocaleString('ru-RU')}.`}</span></p>
      <div className="q-one" aria-live="polite"><One d={d} i={k} mode={mode} /></div>
    </div>
  )
}
/** Один прогноз: полоса интервалов и точка факта. */
export function One({ d, i, mode }: { d: Done; i: number; mode: Mode }) {
  const p = d.p[i], r = d.r[i], q = d.q?.[i], up = p > 0.5, m = Math.max(Math.abs(r), ...(q ? [Math.abs(q[0]), Math.abs(q[6])] : [0.001])) * 1.1, x = (v: number) => 50 + (v / m) * 50
  return (
    <div>
      <p className="text-[15px] leading-relaxed"><span className={'q-hit ' + (up === r > 0 ? 'is-yes' : '')}>{up === r > 0 ? 'Угадано' : 'Не угадано'}</span>{when(mode, d.t[i] * 1000)}, цена {money(d.s[i])}. {up ? 'Вверх' : 'Вниз'} с вероятностью {pc(up ? p : 1 - p)}, вышло <b className={'font-semibold ' + (r >= 0 ? 'text-good' : 'text-bad')}>{spc(Math.expm1(r))}</b>.</p>
      {q && <svg className="mt-2.5 block h-[50px] w-full overflow-visible" role="img" aria-label={`Интервал 80 % от ${spc(Math.expm1(q[1]))} до ${spc(Math.expm1(q[5]))}`}>
        {([[0, 6, 'var(--d1)'], [1, 5, 'var(--d2)'], [2, 4, 'var(--d4)']] as const).map(([a, b, c]) => <rect key={a} x={x(q[a]) + '%'} width={x(q[b]) - x(q[a]) + '%'} y="6" height="16" rx="5" fill={c} />)}
        <line x1="50%" x2="50%" y1="0" y2="28" stroke="var(--fg-3)" strokeDasharray="2 3" /><circle cx={x(r) + '%'} cy="14" r="7" fill="var(--market)" stroke="var(--surface)" strokeWidth="2.5" />
        <text x="0" y="45" fontSize="13" fill="var(--fg-3)">{spc(Math.expm1(-m), 1)}</text><text x="50%" y="45" textAnchor="middle" fontSize="13" fill="var(--fg-3)">интервалы 50, 80, 95 % и факт</text><text x="100%" y="45" textAnchor="end" fontSize="13" fill="var(--fg-3)">{spc(Math.expm1(m), 1)}</text>
      </svg>}
    </div>
  )
}

/** Линии на одной шкале; подпись у конца каждой. Ось времени по индексам, log: логарифмическая. */
export function Curves({ t, lines, log, height = 320, fmt }: { t: string[]; lines: { name: string; y: ArrayLike<number>; kind: 'market' | 'model' | 'base' }[]; log?: boolean; height?: number; fmt: (v: number) => string }) {
  const pal = usePalette(), [at, setAt] = useState<number | null>(null), f = (v: number) => (log ? Math.log(Math.max(v, 1e-9)) : v)
  const ext = useMemo(() => { let a = Infinity, b = -Infinity; for (const l of lines) for (let i = 0; i < l.y.length; i++) { const v = f(l.y[i]); if (v < a) a = v; if (v > b) b = v } return [a, b === a ? a + 1 : b] }, [lines, log]) // eslint-disable-line react-hooks/exhaustive-deps
  const col = (k: string) => (k === 'market' ? pal.market : k === 'model' ? pal.model : pal.s[1]), n = t.length
  const geo = (w: number) => w - (w < 560 ? 60 : 72), box = useRef(0)
  const { ref } = useCanvas((ctx, w, h) => {
    box.current = w
    const T = 12, B = 30, iw = geo(w), ih = h - T - B, x = (i: number, m: number) => (i / (m - 1)) * iw, y = (v: number) => T + ((ext[1] - f(v)) / (ext[1] - ext[0])) * ih
    ctx.clearRect(0, 0, w, h); ctx.font = '13px ' + FONT; ctx.textBaseline = 'middle'; ctx.lineWidth = 1; ctx.lineJoin = 'round'
    for (let k = 0; k <= 4; k++) { const e = ext[0] + ((ext[1] - ext[0]) * k) / 4, yy = Math.round(T + ih - (k / 4) * ih) + 0.5; ctx.strokeStyle = pal.grid; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(iw, yy); ctx.stroke(); ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.fillText(fmt(log ? Math.exp(e) : e), iw + 10, yy) }
    const yz = y(log ? 1 : 0); if (yz > T + 6 && yz < T + ih - 6) { ctx.strokeStyle = pal.fg3; ctx.setLineDash([1, 4]); ctx.beginPath(); ctx.moveTo(0, yz); ctx.lineTo(iw, yz); ctx.stroke(); ctx.setLineDash([]) }
    for (const l of [...lines].reverse()) {
      const st = Math.max(1, Math.floor(l.y.length / iw)), path = () => { ctx.beginPath(); ctx.moveTo(0, y(l.y[0])); for (let i = st; i < l.y.length; i += st) ctx.lineTo(x(i, l.y.length), y(l.y[i])); ctx.lineTo(iw, y(l.y[l.y.length - 1])) }
      if (l === lines[0]) { const gr = ctx.createLinearGradient(0, T, 0, T + ih); gr.addColorStop(0, rgba(col(l.kind), 0.16)); gr.addColorStop(1, rgba(col(l.kind), 0)); path(); ctx.lineTo(iw, T + ih); ctx.lineTo(0, T + ih); ctx.closePath(); ctx.fillStyle = gr; ctx.fill() }
      path(); ctx.strokeStyle = col(l.kind); ctx.lineWidth = 2; ctx.setLineDash(l.kind === 'base' ? [6, 4] : []); ctx.stroke(); ctx.setLineDash([])
      if (at === null) { ctx.fillStyle = col(l.kind); ctx.strokeStyle = pal.surface; ctx.beginPath(); ctx.arc(iw, y(l.y[l.y.length - 1]), 4, 0, 7); ctx.fill(); ctx.stroke() }
    }
    ctx.lineWidth = 1; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = pal.fg3; const m = Math.max(1, Math.min(5, Math.floor(iw / 170)))
    for (let j = 0; j <= m; j++) { const i = Math.round(((n - 1) * j) / m); ctx.textAlign = j === 0 ? 'left' : j === m ? 'right' : 'center'; ctx.fillText(t[i], x(i, n), h - 8) }
    if (at !== null) { const X = x(at, n); ctx.strokeStyle = pal.fg3; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X, T); ctx.lineTo(X, T + ih); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 2; for (const l of lines) { ctx.fillStyle = col(l.kind); ctx.strokeStyle = pal.surface; ctx.beginPath(); ctx.arc(X, y(l.y[at]), 5, 0, 7); ctx.fill(); ctx.stroke() } }
  }, [lines, ext, pal, at])
  const key = (l: (typeof lines)[number]) => <svg width="20" height="4" aria-hidden="true" className="flex-none"><line x1="0" x2="20" y1="2" y2="2" stroke={col(l.kind)} strokeWidth="2.5" strokeDasharray={l.kind === 'base' ? '5 3' : undefined} /></svg>, X = at === null ? 0 : (at / (n - 1)) * geo(box.current)
  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-wrap gap-x-6 gap-y-1 text-[14px] text-fg-2">{lines.map((l) => <span key={l.name} className="inline-flex items-center gap-2">{key(l)}{l.name} <b className="font-semibold text-fg">{fmt(l.y[l.y.length - 1])}</b></span>)}</figcaption>
      <div className="relative">
        <canvas ref={ref} className="block w-full" style={{ height }} role="img" aria-label={lines.map((l) => `${l.name}: ${fmt(l.y[l.y.length - 1])}`).join('; ')} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / geo(b.width)) * (n - 1))))) }} onPointerLeave={() => setAt(null)} />
        {at !== null && <div className="q-tip" style={{ top: 10, ...(X > box.current / 2 ? { right: box.current - X + 14 } : { left: X + 14 }) }}><span>{t[at]}</span>{lines.map((l) => <span key={l.name} className="mt-1 flex items-center gap-2 whitespace-nowrap">{key(l)}{l.name}<b className="ml-auto pl-3 font-semibold text-fg">{fmt(l.y[at])}</b></span>)}</div>}
      </div>
    </figure>
  )
}
