import { useEffect, useRef, useState } from 'react'
import { useCanvas, niceTicks } from '../hooks/useCanvas'
import { usePalette, resolveColor } from '../hooks/useTheme'
import type { Series } from '../lib/marketData'

export type Overlay = { name: string; data: number[]; color: string; dash?: boolean; width?: number }
export type Marker = { i: number; kind: 'golden' | 'death'; label: string }
export type Level = { p: number; kind: 'support' | 'resistance'; touches: number }
/** Уровни сделки: зоны риска и цели + линии входа, стопа и цели (экран «Анализ»). */
export type PlanLines = { entry: number; sl: number; tp: number }
type Props = {
  s: Series; overlays?: Overlay[]; band?: { up: number[]; lo: number[] } | null; markers?: Marker[]; levels?: Level[]
  rsi?: number[] | null; macd?: { line: number[]; signal: number[]; hist: number[] } | null
  range: number; logY?: boolean; height?: number; style?: 'candle' | 'line'; plan?: PlanLines | null
}

const fmtP = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(2) : v.toPrecision(4))
const fmtV = (v: number) => (v >= 1e9 ? (v / 1e9).toFixed(2) + ' млрд' : v >= 1e6 ? (v / 1e6).toFixed(1) + ' млн' : v >= 1e3 ? (v / 1e3).toFixed(0) + ' тыс' : v.toFixed(0))

/**
 * Свечной график на canvas: цена (свечи или линия) + объём + RSI + MACD на общей оси времени.
 * Колесо — масштаб, перетаскивание — прокрутка истории, наведение — значения дня.
 */
export function CandleChart({ s, overlays = [], band, markers = [], levels = [], rsi, macd, range, logY = false, height = 520, style = 'candle', plan }: Props) {
  const pal = usePalette(), N = s.c.length
  const [win, setWin] = useState({ end: N, len: Math.min(range, N) })
  useEffect(() => { setWin({ end: N, len: Math.min(range, N) }) }, [range, N, s.id])
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null)
  const drag = useRef<{ x: number; end: number } | null>(null)
  const geo = useRef({ l: 8, r: 64, iw: 1, i0: 0, len: 1 })
  const panes = [{ key: 'price', w: 0.58 }, { key: 'vol', w: 0.12 }, ...(rsi ? [{ key: 'rsi', w: 0.14 }] : []), ...(macd ? [{ key: 'macd', w: 0.16 }] : [])]
  const totalW = panes.reduce((a, p) => a + p.w, 0)

  const { ref } = useCanvas((ctx, w, h) => {
    const font = getComputedStyle(document.documentElement).getPropertyValue('--font-mono')
    ctx.clearRect(0, 0, w, h)
    const end = Math.max(2, Math.min(N, win.end)), len = Math.max(10, Math.min(win.len, end)), i0 = end - len
    const L = 8, R = 64, T = 6, B = 22, iw = w - L - R, ih = h - T - B, gap = 6
    geo.current = { l: L, r: R, iw, i0, len }
    const xOf = (i: number) => L + ((i - i0 + 0.5) / len) * iw
    const bw = Math.max(1, (iw / len) * 0.7)
    let y = T
    const box: Record<string, { y0: number; h: number }> = {}
    for (const p of panes) { const ph = (ih - gap * (panes.length - 1)) * (p.w / totalW); box[p.key] = { y0: y, h: ph }; y += ph + gap }
    ctx.font = '13px ' + font; ctx.lineWidth = 1
    const frame = (k: string) => { const b = box[k]; ctx.strokeStyle = pal.line; ctx.strokeRect(L + 0.5, b.y0 + 0.5, iw, b.h) }
    const ylab = (k: string, v: number, sy: (v: number) => number, txt: string) => {
      const yy = Math.round(sy(v)) + 0.5; ctx.strokeStyle = pal.grid; ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(L + iw, yy); ctx.stroke()
      ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, L + iw + 6, yy); void k
    }
    // --- цена
    {
      const b = box.price
      let lo = Infinity, hi = -Infinity
      for (let i = i0; i < end; i++) {
        lo = Math.min(lo, style === 'candle' ? s.l[i] : s.c[i]); hi = Math.max(hi, style === 'candle' ? s.h[i] : s.c[i])
        for (const o of overlays) if (Number.isFinite(o.data[i])) { lo = Math.min(lo, o.data[i]); hi = Math.max(hi, o.data[i]) }
        if (band && Number.isFinite(band.up[i])) { lo = Math.min(lo, band.lo[i]); hi = Math.max(hi, band.up[i]) }
      }
      if (plan) { lo = Math.min(lo, plan.sl, plan.tp); hi = Math.max(hi, plan.sl, plan.tp) }
      const tf = (v: number) => (logY ? Math.log(v) : v)
      const pad = (tf(hi) - tf(lo)) * 0.06 || 1, a = tf(lo) - pad, c = tf(hi) + pad
      const sy = (v: number) => b.y0 + (1 - (tf(v) - a) / (c - a)) * b.h
      for (const t of logY ? niceTicks(lo, hi, 5) : niceTicks(lo, hi, Math.max(3, Math.floor(b.h / 45)))) if (t > 0 || !logY) ylab('price', t, sy, fmtP(t))
      ctx.save(); ctx.beginPath(); ctx.rect(L, b.y0, iw, b.h); ctx.clip()
      if (band) {
        ctx.fillStyle = resolveColor('var(--s2)', pal.accent); ctx.globalAlpha = 0.09; ctx.beginPath()
        let started = false
        for (let i = i0; i < end; i++) if (Number.isFinite(band.up[i])) { started ? ctx.lineTo(xOf(i), sy(band.up[i])) : ctx.moveTo(xOf(i), sy(band.up[i])); started = true }
        for (let i = end - 1; i >= i0; i--) if (Number.isFinite(band.lo[i])) ctx.lineTo(xOf(i), sy(band.lo[i]))
        ctx.fill(); ctx.globalAlpha = 1
      }
      if (plan) {
        ctx.globalAlpha = 0.1
        for (const [v, col] of [[plan.tp, pal.good], [plan.sl, pal.bad]] as const) { const y1 = sy(plan.entry), y2 = sy(v); ctx.fillStyle = col; ctx.fillRect(L, Math.min(y1, y2), iw, Math.abs(y2 - y1)) }
        ctx.globalAlpha = 1
      }
      for (const lv of levels) {
        const yy = Math.round(sy(lv.p)) + 0.5
        ctx.strokeStyle = lv.kind === 'support' ? pal.good : pal.bad; ctx.globalAlpha = 0.35 + Math.min(0.5, lv.touches * 0.1); ctx.setLineDash([5, 4])
        ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(L + iw, yy); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1
      }
      if (style === 'candle' && !s.closeOnly) {
        const hollow = !document.documentElement.classList.contains('dark') // на белом рост «светлый»: полая свеча
        for (let i = i0; i < end; i++) {
          const up = s.c[i] >= s.o[i], x = xOf(i)
          ctx.strokeStyle = ctx.fillStyle = up ? pal.good : pal.bad
          ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, sy(s.h[i])); ctx.lineTo(Math.round(x) + 0.5, sy(s.l[i])); ctx.stroke()
          const y1 = sy(Math.max(s.o[i], s.c[i])), y2 = sy(Math.min(s.o[i], s.c[i]))
          const hh = Math.max(1, y2 - y1)
          if (up && hollow && bw > 3 && hh > 2) { ctx.fillStyle = pal.bg; ctx.fillRect(x - bw / 2, y1, bw, hh); ctx.strokeRect(x - bw / 2, y1, bw, hh) } else ctx.fillRect(x - bw / 2, y1, bw, hh)
        }
      } else {
        ctx.strokeStyle = pal.market; ctx.lineWidth = 1.6; ctx.beginPath()
        for (let i = i0; i < end; i++) i === i0 ? ctx.moveTo(xOf(i), sy(s.c[i])) : ctx.lineTo(xOf(i), sy(s.c[i]))
        ctx.stroke(); ctx.lineWidth = 1
      }
      for (const o of overlays) {
        ctx.strokeStyle = resolveColor(o.color, pal.fg2); ctx.lineWidth = o.width ?? 1.4; ctx.setLineDash(o.dash ? [4, 3] : []); ctx.beginPath()
        let st = false
        for (let i = i0; i < end; i++) { const v = o.data[i]; if (!Number.isFinite(v)) { st = false; continue } st ? ctx.lineTo(xOf(i), sy(v)) : ctx.moveTo(xOf(i), sy(v)); st = true }
        ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1
      }
      for (const m of markers) {
        if (m.i < i0 || m.i >= end) continue
        const x = xOf(m.i), yy = m.kind === 'golden' ? sy(s.l[m.i]) + 12 : sy(s.h[m.i]) - 12
        ctx.fillStyle = m.kind === 'golden' ? pal.fg : pal.bad
        ctx.beginPath(); if (m.kind === 'golden') { ctx.moveTo(x, yy - 6); ctx.lineTo(x - 5, yy + 3); ctx.lineTo(x + 5, yy + 3) } else { ctx.moveTo(x, yy + 6); ctx.lineTo(x - 5, yy - 3); ctx.lineTo(x + 5, yy - 3) }
        ctx.fill()
      }
      if (plan) for (const [v, col, name] of [[plan.entry, pal.fg, 'ВХОД'], [plan.tp, pal.good, 'ЦЕЛЬ'], [plan.sl, pal.bad, 'СТОП']] as const) {
        const yy = Math.round(sy(v)) + 0.5
        ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(L + iw, yy); ctx.stroke(); ctx.lineWidth = 1
        const lab = `${name} ${fmtP(v)}`
        ctx.fillStyle = resolveColor('var(--surface-solid)', '#111'); ctx.fillRect(L + 1, yy - 15, ctx.measureText(lab).width + 8, 14)
        ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(lab, L + 5, yy - 2)
      }
      ctx.restore()
      for (const lv of levels) { ctx.fillStyle = lv.kind === 'support' ? pal.good : pal.bad; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(fmtP(lv.p), L + iw + 6, sy(lv.p)) }
      // последняя цена
      const lp = s.c[end - 1], yy = sy(lp)
      ctx.fillStyle = pal.market; ctx.fillRect(L + iw + 1, yy - 9, R - 2, 18); ctx.fillStyle = pal.bg; ctx.textAlign = 'left'; ctx.fillText(fmtP(lp), L + iw + 5, yy)
      frame('price')
    }
    // --- объём
    {
      const b = box.vol; let mx = 0
      for (let i = i0; i < end; i++) mx = Math.max(mx, s.v[i])
      ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('Объём', L + 4, b.y0 + 3)
      if (mx > 0) {
        for (let i = i0; i < end; i++) {
          const hh = (s.v[i] / mx) * (b.h - 2); ctx.fillStyle = s.c[i] >= (s.closeOnly ? s.c[i - 1] ?? s.c[i] : s.o[i]) ? pal.good : pal.bad; ctx.globalAlpha = 0.5
          ctx.fillRect(xOf(i) - bw / 2, b.y0 + b.h - hh, bw, hh)
        }
        ctx.globalAlpha = 1; ctx.fillStyle = pal.fg3; ctx.textBaseline = 'middle'; ctx.fillText(fmtV(mx), L + iw + 6, b.y0 + 6)
      } else { ctx.fillStyle = pal.fg3; ctx.fillText('нет данных', L + iw / 2 - 25, b.y0 + b.h / 2) }
      frame('vol')
    }
    // --- RSI
    if (rsi) {
      const b = box.rsi, sy = (v: number) => b.y0 + (1 - v / 100) * b.h
      ctx.fillStyle = pal.bad; ctx.globalAlpha = 0.07; ctx.fillRect(L, sy(100), iw, sy(70) - sy(100)); ctx.fillStyle = pal.good; ctx.fillRect(L, sy(30), iw, sy(0) - sy(30)); ctx.globalAlpha = 1
      for (const t of [30, 50, 70]) ylab('rsi', t, sy, String(t))
      ctx.strokeStyle = resolveColor('var(--s4)', pal.accent); ctx.lineWidth = 1.3; ctx.beginPath(); let st = false
      for (let i = i0; i < end; i++) { if (!Number.isFinite(rsi[i])) continue; st ? ctx.lineTo(xOf(i), sy(rsi[i])) : ctx.moveTo(xOf(i), sy(rsi[i])); st = true }
      ctx.stroke(); ctx.lineWidth = 1
      ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('RSI(14)', L + 4, b.y0 + 3)
      frame('rsi')
    }
    // --- MACD
    if (macd) {
      const b = box.macd; let mx = 1e-12
      for (let i = i0; i < end; i++) for (const v of [macd.line[i], macd.signal[i], macd.hist[i]]) if (Number.isFinite(v)) mx = Math.max(mx, Math.abs(v))
      const sy = (v: number) => b.y0 + b.h / 2 - (v / mx) * (b.h / 2 - 3)
      ylab('macd', 0, sy, '0')
      for (let i = i0; i < end; i++) { const v = macd.hist[i]; if (!Number.isFinite(v)) continue; ctx.fillStyle = v >= 0 ? pal.good : pal.bad; ctx.globalAlpha = 0.45; ctx.fillRect(xOf(i) - bw / 2, Math.min(sy(0), sy(v)), bw, Math.abs(sy(v) - sy(0))) }
      ctx.globalAlpha = 1
      for (const [arr, col] of [[macd.line, 'var(--s1)'], [macd.signal, 'var(--s3)']] as const) {
        ctx.strokeStyle = resolveColor(col, pal.accent); ctx.lineWidth = 1.3; ctx.beginPath(); let st = false
        for (let i = i0; i < end; i++) { if (!Number.isFinite(arr[i])) continue; st ? ctx.lineTo(xOf(i), sy(arr[i])) : ctx.moveTo(xOf(i), sy(arr[i])); st = true }
        ctx.stroke()
      }
      ctx.lineWidth = 1; ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('MACD(12,26,9)', L + 4, b.y0 + 3)
      frame('macd')
    }
    // --- даты
    ctx.fillStyle = pal.fg3; ctx.textAlign = 'center'; ctx.textBaseline = 'top'
    const nt = Math.max(2, Math.floor(iw / 95)), step = Math.max(1, Math.ceil(len / nt))
    for (let i = i0 + Math.floor(step / 2); i < end; i += step) ctx.fillText(fmtDay(s.t[i], len), xOf(i), T + ih + 6)
    // --- курсор
    if (hover && hover.i >= i0 && hover.i < end) {
      const x = Math.round(xOf(hover.i)) + 0.5
      ctx.strokeStyle = pal.fg3; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ih); ctx.stroke(); ctx.setLineDash([])
    }
  }, [s, win, overlays, band, markers, levels, rsi, macd, logY, pal, hover, style, plan])

  const idxAt = (px: number) => { const g = geo.current; return Math.max(g.i0, Math.min(g.i0 + g.len - 1, Math.floor(g.i0 + ((px - g.l) / g.iw) * g.len))) }
  const onWheel = (e: React.WheelEvent) => {
    const f = e.deltaY > 0 ? 1.15 : 1 / 1.15
    setWin((w0) => { const len = Math.round(Math.max(20, Math.min(N, w0.len * f))); return { end: Math.max(len, w0.end), len } })
  }
  useEffect(() => {
    const c = ref.current; if (!c) return
    const stop = (e: WheelEvent) => e.preventDefault()
    c.addEventListener('wheel', stop, { passive: false }); return () => c.removeEventListener('wheel', stop)
  }, [ref])
  const hi = hover ? hover.i : null
  return (
    <div className="relative select-none">
      <canvas ref={ref} style={{ width: '100%', height }} className="block cursor-crosshair touch-none"
        onWheel={onWheel}
        onPointerDown={(e) => { drag.current = { x: e.clientX, end: win.end }; (e.target as Element).setPointerCapture(e.pointerId) }}
        onPointerUp={() => { drag.current = null }}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = (e.target as HTMLCanvasElement).getBoundingClientRect(), px = e.clientX - r.left
          if (drag.current) { const g = geo.current, d = Math.round(((e.clientX - drag.current.x) / g.iw) * g.len); setWin((w0) => ({ ...w0, end: Math.max(w0.len, Math.min(N, drag.current!.end - d)) })); return }
          setHover({ i: idxAt(px), x: px, y: e.clientY - r.top })
        }} />
      {hi !== null && (
        <div className="num pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap gap-x-3  bg-[var(--surface-solid)]/85 px-2 py-1 text-[13px] text-fg-2">
          <span className="text-fg">{fmtDay(s.t[hi], 0)}</span>
          {!s.closeOnly && <><span>O {fmtP(s.o[hi])}</span><span>H {fmtP(s.h[hi])}</span><span>L {fmtP(s.l[hi])}</span></>}
          <span>C <b className="text-fg">{fmtP(s.c[hi])}</b></span>
          {hi > 0 && <span className={s.c[hi] >= s.c[hi - 1] ? 'text-good' : 'text-bad'}>{((s.c[hi] / s.c[hi - 1] - 1) * 100).toFixed(2)}%</span>}
          <span>V {fmtV(s.v[hi])}</span>
          {overlays.map((o) => Number.isFinite(o.data[hi]) && <span key={o.name} style={{ color: o.color }}>{o.name} {fmtP(o.data[hi])}</span>)}
          {rsi && Number.isFinite(rsi[hi]) && <span>RSI {rsi[hi].toFixed(1)}</span>}
        </div>
      )}
    </div>
  )
}
const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
function fmtDay(d: string, len: number) {
  const [y, m, dt] = d.split('-'), mo = MON[Number(m) - 1], [dd, hm] = dt.split('T') // «2026-12-31T16:00» — внутридневная свеча
  if (len === 0) return `${Number(dd)} ${mo} ${y}${hm ? ' ' + hm + ' UTC' : ''}`
  return len > 500 ? `${mo} ${y.slice(2)}` : `${Number(dd)} ${mo}`
}
