import { useEffect, useRef, useState } from 'react'
import { useCanvas, niceTicks, haloText } from '../hooks/useCanvas'
import { FONT } from '../lib/font'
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

/** Подписи делений: знаков после запятой столько, сколько требует шаг. */
const tickFmt = (ts: number[]) => { const st = ts.length > 1 ? Math.abs(ts[1] - ts[0]) : 1, d = st >= 1 ? 0 : Math.min(8, Math.ceil(-Math.log10(st) - 1e-9)); return (v: number) => v.toFixed(d) }

/**
 * Свечной график на canvas: цена (свечи или линия) + объём + RSI + MACD на общей оси времени.
 * Колесо — масштаб, перетаскивание — прокрутка истории, наведение — значения дня и цена под курсором.
 */
export function CandleChart({ s, overlays = [], band, markers = [], levels = [], rsi, macd, range, logY = false, height = 520, style = 'candle', plan }: Props) {
  const pal = usePalette(), N = s.c.length
  const [win, setWin] = useState({ end: N, len: Math.min(range, N) })
  useEffect(() => { setWin({ end: N, len: Math.min(range, N) }) }, [range, N, s.id])
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null)
  const drag = useRef<{ x: number; end: number } | null>(null)
  const geo = useRef({ l: 2, r: 80, iw: 1, i0: 0, len: 1 })
  const panes = [{ key: 'price', w: 0.62 }, { key: 'vol', w: 0.1 }, ...(rsi ? [{ key: 'rsi', w: 0.13 }] : []), ...(macd ? [{ key: 'macd', w: 0.15 }] : [])]
  const totalW = panes.reduce((a, p) => a + p.w, 0)

  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const end = Math.max(2, Math.min(N, win.end)), len = Math.max(10, Math.min(win.len, end)), i0 = end - len
    const L = 2, R = 80, T = 8, B = 26, iw = w - L - R, ih = h - T - B, gap = 12, surf = pal.surface
    geo.current = { l: L, r: R, iw, i0, len }
    const xOf = (i: number) => L + ((i - i0 + 0.5) / len) * iw
    const bw = Math.max(1, Math.min(16, (iw / len) * 0.68))
    let y = T
    const box: Record<string, { y0: number; h: number }> = {}
    for (const p of panes) { const ph = (ih - gap * (panes.length - 1)) * (p.w / totalW); box[p.key] = { y0: y, h: ph }; y += ph + gap }
    ctx.font = '13px ' + FONT; ctx.lineWidth = 1; ctx.lineJoin = 'round'
    const hline = (yy: number, c: string, dash: number[] = []) => { const q = Math.round(yy) + 0.5; ctx.strokeStyle = c; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(L, q); ctx.lineTo(L + iw, q); ctx.stroke(); ctx.setLineDash([]) }
    const axis = (yy: number, txt: string) => { ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, L + iw + 10, yy) }
    /** Ценник на оси: плашка со скруглением. */
    const pill = (yy: number, txt: string, bg: string, fg: string) => { ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(L + iw + 3, yy - 10, R - 3, 20, 6); ctx.fill(); ctx.fillStyle = fg; ctx.font = '600 13px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, L + iw + 10, yy + 0.5); ctx.font = '13px ' + FONT }
    const name = (txt: string, yy: number) => { ctx.fillStyle = pal.fg2; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; haloText(ctx, txt, L + 2, yy, surf) }
    const split = (k: string) => hline(box[k].y0 - gap / 2, pal.line)
    const path = (d: number[], sy: (v: number) => number) => { let st = false; ctx.beginPath(); for (let i = i0; i < end; i++) { const v = d[i]; if (!Number.isFinite(v)) { st = false; continue } if (st) ctx.lineTo(xOf(i), sy(v)); else ctx.moveTo(xOf(i), sy(v)); st = true } }
    let priceAt: ((yy: number) => number) | null = null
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
      priceAt = (yy) => { const t = a + (1 - (yy - b.y0) / b.h) * (c - a); return logY ? Math.exp(t) : t }
      const all = niceTicks(lo, hi, logY ? 8 : Math.max(3, Math.floor(b.h / 52))).filter((t) => t > 0 || !logY), tl = tickFmt(all), ticks: { y: number; t: string }[] = []
      for (const t of all) { const yy = sy(t); if (!ticks.length || Math.abs(ticks[ticks.length - 1].y - yy) >= 26) { ticks.push({ y: yy, t: tl(t) }); hline(yy, pal.grid) } }
      ctx.save(); ctx.beginPath(); ctx.rect(L, b.y0 - 4, iw, b.h + 8); ctx.clip()
      if (band) {
        const col = resolveColor('var(--s2)', pal.accent)
        ctx.fillStyle = col; ctx.globalAlpha = 0.08; ctx.beginPath()
        let started = false
        for (let i = i0; i < end; i++) if (Number.isFinite(band.up[i])) { if (started) ctx.lineTo(xOf(i), sy(band.up[i])); else ctx.moveTo(xOf(i), sy(band.up[i])); started = true }
        for (let i = end - 1; i >= i0; i--) if (Number.isFinite(band.lo[i])) ctx.lineTo(xOf(i), sy(band.lo[i]))
        ctx.fill(); ctx.globalAlpha = 0.55; ctx.strokeStyle = col
        for (const d of [band.up, band.lo]) { path(d, sy); ctx.stroke() }
        ctx.globalAlpha = 1
      }
      if (plan) {
        ctx.globalAlpha = 0.1
        for (const [v, col] of [[plan.tp, pal.good], [plan.sl, pal.bad]] as const) { const y1 = sy(plan.entry), y2 = sy(v); ctx.fillStyle = col; ctx.fillRect(L, Math.min(y1, y2), iw, Math.abs(y2 - y1)) }
        ctx.globalAlpha = 1
      }
      for (const lv of levels) { ctx.globalAlpha = 0.4 + Math.min(0.45, lv.touches * 0.1); hline(sy(lv.p), lv.kind === 'support' ? pal.good : pal.bad, [2, 5]); ctx.globalAlpha = 1 }
      if (style === 'candle' && !s.closeOnly) {
        for (let i = i0; i < end; i++) {
          const up = s.c[i] >= s.o[i], x = xOf(i)
          ctx.strokeStyle = ctx.fillStyle = up ? pal.good : pal.bad
          ctx.globalAlpha = bw > 3 ? 0.75 : 1; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, sy(s.h[i])); ctx.lineTo(Math.round(x) + 0.5, sy(s.l[i])); ctx.stroke(); ctx.globalAlpha = 1
          const y1 = sy(Math.max(s.o[i], s.c[i])), hh = Math.max(1, sy(Math.min(s.o[i], s.c[i])) - y1)
          if (bw > 5 && hh > 3) { ctx.beginPath(); ctx.roundRect(x - bw / 2, y1, bw, hh, 1.5); ctx.fill() } else ctx.fillRect(x - bw / 2, y1, bw, hh)
        }
      } else {
        const g = ctx.createLinearGradient(0, b.y0, 0, b.y0 + b.h); g.addColorStop(0, pal.market + '24'); g.addColorStop(1, pal.market + '00')
        path(s.c, sy); ctx.lineTo(xOf(end - 1), b.y0 + b.h); ctx.lineTo(xOf(i0), b.y0 + b.h); ctx.closePath(); ctx.fillStyle = g; ctx.fill()
        path(s.c, sy); ctx.strokeStyle = pal.market; ctx.lineWidth = 1.7; ctx.stroke(); ctx.lineWidth = 1
      }
      for (const o of overlays) {
        path(o.data, sy); ctx.strokeStyle = resolveColor(o.color, pal.fg2); ctx.lineWidth = o.width ?? 1.6; ctx.setLineDash(o.dash ? [5, 4] : [])
        ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1
      }
      for (const m of markers) {
        if (m.i < i0 || m.i >= end) continue
        const x = xOf(m.i), up = m.kind === 'golden', yy = up ? sy(s.l[m.i]) + 13 : sy(s.h[m.i]) - 13, d = up ? 1 : -1
        ctx.beginPath(); ctx.moveTo(x, yy - 7 * d); ctx.lineTo(x - 6, yy + 4 * d); ctx.lineTo(x + 6, yy + 4 * d); ctx.closePath()
        ctx.strokeStyle = surf; ctx.lineWidth = 4; ctx.stroke(); ctx.lineWidth = 1; ctx.fillStyle = up ? pal.good : pal.bad; ctx.fill()
      }
      if (plan) for (const [v, col, nm] of [[plan.entry, pal.fg, 'Вход'], [plan.tp, pal.good, 'Цель'], [plan.sl, pal.bad, 'Стоп']] as const) {
        hline(sy(v), col)
        const lab = `${nm} ${fmtP(v)}`; ctx.font = '600 13px ' + FONT
        const tw = ctx.measureText(lab).width + 16, yy = Math.max(b.y0 + 10, Math.min(b.y0 + b.h - 10, sy(v)))
        ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(L + 6, yy - 10, tw, 20, 6); ctx.fill(); ctx.fillStyle = surf; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(lab, L + 14, yy + 0.5); ctx.font = '13px ' + FONT
      }
      ctx.restore()
      // ценники на оси: последняя цена стоит точно на месте, уровни при наложении сдвигаются к ближайшему свободному месту
      const lp = s.c[end - 1], put: number[] = [], free = (yy: number, d: number) => yy > b.y0 && yy < b.y0 + b.h && put.every((q) => Math.abs(q - yy) >= d)
      if (!plan || [plan.entry, plan.tp, plan.sl].every((v) => Math.abs(sy(v) - sy(lp)) > 1)) hline(sy(lp), pal.fg3, [1, 4])
      put.push(sy(lp)); pill(sy(lp), fmtP(lp), pal.market, pal.bg)
      const gs = resolveColor('var(--good-soft)', surf), bs = resolveColor('var(--bad-soft)', surf)
      for (const lv of [...levels].sort((p, q) => q.touches - p.touches)) {
        const y0 = sy(lv.p), at = [0, 11, -11, 22, -22].map((d) => y0 + d).find((q) => free(q, 21)); if (at === undefined) continue
        put.push(at); pill(at, fmtP(lv.p), lv.kind === 'support' ? gs : bs, lv.kind === 'support' ? pal.good : pal.bad)
      }
      for (const t of ticks) if (free(t.y, 19)) axis(t.y, t.t)
    }
    // --- объём
    {
      const b = box.vol; let mx = 0
      for (let i = i0; i < end; i++) mx = Math.max(mx, s.v[i])
      split('vol')
      if (mx > 0) {
        ctx.globalAlpha = 0.42
        for (let i = i0; i < end; i++) { const hh = (s.v[i] / mx) * b.h; ctx.fillStyle = s.c[i] >= (s.closeOnly ? s.c[i - 1] ?? s.c[i] : s.o[i]) ? pal.good : pal.bad; ctx.fillRect(xOf(i) - bw / 2, b.y0 + b.h - hh, bw, hh) }
        ctx.globalAlpha = 1; axis(b.y0 + 7, fmtV(mx).replace(' ', '\u00A0'))
      } else { ctx.fillStyle = pal.fg3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('нет данных', L + iw / 2, b.y0 + b.h / 2) }
      name('Объём', b.y0)
    }
    // --- RSI
    if (rsi) {
      const b = box.rsi, sy = (v: number) => b.y0 + (1 - v / 100) * b.h
      split('rsi')
      ctx.globalAlpha = 0.07; ctx.fillStyle = pal.bad; ctx.fillRect(L, sy(100), iw, sy(70) - sy(100)); ctx.fillStyle = pal.good; ctx.fillRect(L, sy(30), iw, sy(0) - sy(30)); ctx.globalAlpha = 1
      for (const t of [30, 70]) { hline(sy(t), pal.line, [3, 4]); axis(sy(t), String(t)) }
      path(rsi, sy); ctx.strokeStyle = resolveColor('var(--s4)', pal.accent); ctx.lineWidth = 1.6; ctx.stroke(); ctx.lineWidth = 1
      name('RSI(14)', b.y0)
    }
    // --- MACD
    if (macd) {
      const b = box.macd; let mx = 1e-12
      for (let i = i0; i < end; i++) for (const v of [macd.line[i], macd.signal[i], macd.hist[i]]) if (Number.isFinite(v)) mx = Math.max(mx, Math.abs(v))
      const sy = (v: number) => b.y0 + b.h / 2 - (v / mx) * (b.h / 2 - 3)
      split('macd'); hline(sy(0), pal.grid); axis(sy(0), '0')
      ctx.globalAlpha = 0.42
      for (let i = i0; i < end; i++) { const v = macd.hist[i]; if (!Number.isFinite(v)) continue; ctx.fillStyle = v >= 0 ? pal.good : pal.bad; ctx.fillRect(xOf(i) - bw / 2, Math.min(sy(0), sy(v)), bw, Math.abs(sy(v) - sy(0))) }
      ctx.globalAlpha = 1; ctx.lineWidth = 1.6
      for (const [arr, col] of [[macd.line, 'var(--s1)'], [macd.signal, 'var(--s2)']] as const) { path(arr, sy); ctx.strokeStyle = resolveColor(col, pal.accent); ctx.stroke() }
      ctx.lineWidth = 1; name('MACD(12,26,9)', b.y0)
    }
    // --- даты
    ctx.fillStyle = pal.fg3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const nt = Math.max(2, Math.floor(iw / 105)), step = Math.max(1, Math.ceil(len / nt)), yd = T + ih + 15
    for (let i = i0 + Math.floor(step / 2); i < end; i += step) { const x = xOf(i); if (x > L + 24 && x < L + iw - 16) ctx.fillText(fmtDay(s.t[i], len), x, yd) }
    // --- перекрестие: дата внизу, цена справа
    if (hover && hover.i >= i0 && hover.i < end) {
      const x = Math.round(xOf(hover.i)) + 0.5, b = box.price
      ctx.strokeStyle = pal.fg3; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ih); ctx.stroke(); ctx.setLineDash([])
      if (priceAt && hover.y > b.y0 && hover.y < b.y0 + b.h) { hline(hover.y, pal.fg3, [3, 4]); pill(hover.y, fmtP(priceAt(hover.y)), resolveColor('var(--surface-3)', pal.line), pal.fg) }
      const lab = fmtDay(s.t[hover.i], 0); ctx.font = '600 13px ' + FONT
      const tw = ctx.measureText(lab).width + 16, cx = Math.max(L + tw / 2, Math.min(L + iw - tw / 2, x))
      ctx.fillStyle = resolveColor('var(--surface-3)', pal.line); ctx.beginPath(); ctx.roundRect(cx - tw / 2, yd - 11, tw, 21, 6); ctx.fill(); ctx.fillStyle = pal.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(lab, cx, yd)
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
  const at = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left; return { i: idxAt(x), x, y: e.clientY - r.top } }
  const hi = hover ? Math.min(N - 1, hover.i) : Math.max(1, Math.min(N, win.end)) - 1, ch = hi > 0 ? (s.c[hi] / s.c[hi - 1] - 1) * 100 : NaN
  return (
    <div className="cc">
      <div className="cc-read">
        <b>{fmtDay(s.t[hi], 0)}</b>
        {!s.closeOnly && <><span>O <b>{fmtP(s.o[hi])}</b></span><span>H <b>{fmtP(s.h[hi])}</b></span><span>L <b>{fmtP(s.l[hi])}</b></span></>}
        <span>C <b>{fmtP(s.c[hi])}</b></span>
        {Number.isFinite(ch) && <span className={'font-semibold ' + (ch >= 0 ? 'text-good' : 'text-bad')}>{ch >= 0 ? '+' : ''}{ch.toFixed(2)}%</span>}
        <span>V {fmtV(s.v[hi])}</span>
        {overlays.map((o) => Number.isFinite(o.data[hi]) && <span key={o.name}><i style={{ background: o.color }} />{o.name} <b>{fmtP(o.data[hi])}</b></span>)}
        {rsi && Number.isFinite(rsi[hi]) && <span><i style={{ background: 'var(--s4)' }} />RSI <b>{rsi[hi].toFixed(1)}</b></span>}
      </div>
      <canvas ref={ref} style={{ height }}
        onWheel={onWheel}
        onPointerDown={(e) => { drag.current = { x: e.clientX, end: win.end }; setHover(at(e)); e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        onPointerLeave={(e) => { if (e.pointerType !== 'touch') setHover(null) }}
        onPointerMove={(e) => {
          if (drag.current) { const g = geo.current, d = Math.round(((e.clientX - drag.current.x) / g.iw) * g.len); if (d) setHover(null); setWin((w0) => ({ ...w0, end: Math.max(w0.len, Math.min(N, drag.current!.end - d)) })); return }
          setHover(at(e))
        }} />
    </div>
  )
}
const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
function fmtDay(d: string, len: number) {
  const [y, m, dt] = d.split('-'), mo = MON[Number(m) - 1], [dd, hm] = dt.split('T') // «2026-12-31T16:00» — внутридневная свеча
  if (len === 0) return `${Number(dd)} ${mo} ${y}${hm ? ' ' + hm + ' UTC' : ''}`
  return len > 500 ? `${mo} ${y.slice(2)}` : `${Number(dd)} ${mo}`
}
