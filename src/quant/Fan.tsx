/**
 * Веер плотности: белая линия случилась, синее посчитано. Каждый пиксель веера показывает, сколько путей через него прошло.
 * Справа распределение в конце срока, внизу полоса волатильности: прошлые шаги белым, будущие синим.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { haloText, niceTicks, useCanvas } from '../hooks/useCanvas'
import { usePalette, useTheme } from '../hooks/useTheme'
import { FONT } from '../lib/font'
import { money, pc, when } from './data'
import type { Forecast } from './useForecast'

const hex = (s: string) => { const h = s.trim().replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) }
/** Плавная шкала плотности из токенов --d0…--d5; 256 ступеней. */
export function densityRamp(): Uint8ClampedArray {
  const cs = getComputedStyle(document.documentElement), st = ['--bg', '--d0', '--d1', '--d2', '--d3', '--d4', '--d5'].map((n) => hex(cs.getPropertyValue(n))), at = [0, 0.07, 0.2, 0.36, 0.54, 0.78, 1], out = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) { const t = i / 255; let k = 0; while (k < 5 && t > at[k + 1]) k++; const u = (t - at[k]) / (at[k + 1] - at[k]); for (let c = 0; c < 3; c++) out[i * 3 + c] = st[k][c] + (st[k + 1][c] - st[k][c]) * u }
  return out
}
export function paintDensity(d: Float32Array, W: number, R: number, ramp: Uint8ClampedArray): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = W; c.height = R
  const ctx = c.getContext('2d')!, im = ctx.createImageData(W, R), tail: number[] = []
  for (let x = Math.floor(W * 0.75); x < W; x += 3) for (let y = 0; y < R; y++) if (d[y * W + x] > 0) tail.push(d[y * W + x])
  tail.sort((a, b) => a - b); const ref = tail[Math.floor(tail.length * 0.95)] || 1
  for (let i = 0; i < d.length; i++) { const k = d[i] ? Math.min(255, Math.round(255 * 0.74 * Math.pow(d[i] / ref, 0.55))) * 3 : 0; im.data[i * 4] = ramp[k]; im.data[i * 4 + 1] = ramp[k + 1]; im.data[i * 4 + 2] = ramp[k + 2]; im.data[i * 4 + 3] = d[i] ? 255 : 0 }
  ctx.putImageData(im, 0, 0); return c
}

export type Levels = { side: 1 | -1; stop: number; take: number }
type Props = { f: Forecast; share?: number; candles?: boolean; grid?: boolean; levels?: Levels | null; onLevels?: (l: Levels) => void; actual?: number[]; compact?: boolean; className?: string; busy?: boolean }

export function Fan({ f, share = 0.55, candles, grid, levels, onLevels, actual, compact, className = '', busy }: Props) {
  const pal = usePalette(), theme = useTheme(), { h, back, sum, H } = f, n = h.c.length, s0 = h.c[n - 1]
  const img = useMemo(() => paintDensity(f.dens, f.W, f.R, densityRamp()), [f, theme]) // eslint-disable-line react-hooks/exhaustive-deps
  const ramp = useMemo(densityRamp, [theme]), prog = useRef(1), [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const ln = (p: number) => Math.log(p / s0)
  const geo = (w: number, hh: number) => {
    const small = w < 620, hist = compact ? (small ? 44 : 84) : small ? 52 : 116, R = small ? 58 : 70, T = 10, B = 26, strip = compact ? 0 : small ? 34 : 46
    const iw = w - R - hist - 10, ih = hh - T - B - strip - (strip ? 14 : 0), fx = back ? iw * (1 - share) : 0
    return { small, hist, R, T, B, strip, iw, ih, fx, y: (v: number) => T + ((f.y1 - v) / (f.y1 - f.y0)) * ih, px: (i: number) => (back ? (i / back) * fx : 0), ft: (k: number) => fx + (k / H) * (iw - fx), hx: iw + 10 }
  }
  const { ref, size, redraw } = useCanvas((ctx, w, hh) => {
    const g = geo(w, hh), { iw, ih, fx, T } = g, y = g.y, p = prog.current
    ctx.clearRect(0, 0, w, hh); ctx.font = '13px ' + FONT; ctx.lineWidth = 1
    // сетка цен
    const pr = niceTicks(s0 * Math.exp(f.y0), s0 * Math.exp(f.y1), ih < 260 ? 4 : 6)
    ctx.strokeStyle = pal.line; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
    for (const v of pr) { const yy = Math.round(y(ln(v))) + 0.5; if (yy < T + 4 || yy > T + ih - 2) continue; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(iw, yy); ctx.stroke(); if (Math.abs(yy - y(0)) > 15) { ctx.fillStyle = pal.fg3; ctx.fillText(money(v), w - g.R + 8, yy) } }
    // веер или сетка вероятностей
    const fw = iw - fx
    ctx.save(); ctx.beginPath(); ctx.rect(fx, 0, fw * p, hh); ctx.clip()
    if (grid) {
      const cw = fw / f.cols, rh = ih / f.rows; let m = 0; for (const v of f.cells) m = Math.max(m, v)
      const end = f.cells.filter((_, i) => i % f.cols === f.cols - 1); m = Math.min(m, Math.max(...end) * 2.2)
      for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) { const v = f.cells[r * f.cols + c]; if (v <= 0) continue; const k = Math.round(255 * Math.min(1, Math.pow(v / m, 0.6))) * 3; ctx.fillStyle = `rgb(${ramp[k]},${ramp[k + 1]},${ramp[k + 2]})`; ctx.fillRect(fx + c * cw + 0.5, T + r * rh + 0.5, cw - 1, rh - 1) }
    } else {
      ctx.imageSmoothingEnabled = true; ctx.drawImage(img, fx, T, fw, ih)
      // границы 80 % интервала по шагам
      ctx.strokeStyle = pal.model; ctx.setLineDash([2, 4]); ctx.globalAlpha = 0.85
      for (const q of bands) { ctx.beginPath(); ctx.moveTo(fx, y(0)); q.forEach((v, k) => ctx.lineTo(g.ft(k + 1), y(v))); ctx.stroke() }
      ctx.setLineDash([]); ctx.globalAlpha = 1
    }
    ctx.restore()
    // случившееся
    if (back) {
      const a = n - 1 - back
      if (candles) {
        const cw = Math.max(1, Math.min(7, (fx / back) * 0.62))
        for (let i = 1; i <= back; i++) { const k = a + i, x = g.px(i), up = h.c[k] >= h.o[k], t = y(ln(Math.max(h.c[k], h.o[k]))), b = y(ln(Math.min(h.c[k], h.o[k]))); ctx.strokeStyle = ctx.fillStyle = up ? pal.market : pal.s[1]; ctx.beginPath(); ctx.moveTo(x, y(ln(h.h[k]))); ctx.lineTo(x, y(ln(h.l[k]))); ctx.stroke(); if (up) { ctx.fillStyle = pal.bg; ctx.fillRect(x - cw / 2, t, cw, Math.max(1, b - t)); ctx.strokeRect(x - cw / 2, t, cw, Math.max(1, b - t)) } else ctx.fillRect(x - cw / 2, t, cw, Math.max(1, b - t)) }
      } else { ctx.strokeStyle = pal.market; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.beginPath(); for (let i = 0; i <= back; i++) { const x = g.px(i), yy = y(ln(h.c[a + i])); if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy) } ctx.stroke(); ctx.lineWidth = 1 }
    }
    if (actual?.length) { ctx.strokeStyle = pal.bg; ctx.lineJoin = 'round'; for (const [c, lw] of [[pal.bg, 5], [pal.market, 2]] as const) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(fx, y(0)); actual.forEach((v, k) => ctx.lineTo(g.ft(k + 1), Math.max(T, Math.min(T + ih, y(ln(v)))))); ctx.stroke() } ctx.lineWidth = 1 }
    ctx.fillStyle = pal.market; ctx.beginPath(); ctx.arc(fx, y(0), 3.5, 0, 7); ctx.fill()
    // текущая цена на шкале
    ctx.fillStyle = pal.fg; ctx.textAlign = 'left'; ctx.fillText(money(s0), w - g.R + 8, y(0))
    // распределение в конце срока: тонкие линии, две тональности
    const bins = Math.max(24, Math.floor(ih / 5)), ct = new Float32Array(bins); let mx = 0
    for (const v of f.hist) { const b = Math.floor(((f.y1 - v) / (f.y1 - f.y0)) * bins); if (b >= 0 && b < bins) mx = Math.max(mx, ++ct[b]) }
    ctx.lineWidth = Math.max(1, ih / bins - 2)
    for (let b = 0; b < bins; b++) { if (!ct[b]) continue; const yy = T + ((b + 0.5) / bins) * ih; ctx.strokeStyle = yy < y(0) ? pal.model : pal.s[1]; ctx.beginPath(); ctx.moveTo(g.hx, yy); ctx.lineTo(g.hx + (ct[b] / mx) * (g.hist - 12) * p, yy); ctx.stroke() }
    ctx.lineWidth = 1
    // стоп и тейк
    if (levels) for (const [v, name] of [[levels.side * levels.take, 'тейк'], [-levels.side * levels.stop, 'стоп']] as const) { const yy = y(Math.log1p(v)); if (yy < T || yy > T + ih) continue; ctx.strokeStyle = pal.fg2; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(fx, yy); ctx.lineTo(iw, yy); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = pal.fg; ctx.textAlign = 'left'; haloText(ctx, name, fx + 8, yy - 9, pal.bg) }
    // волатильность
    if (g.strip) {
      const y0 = hh - g.B, past: number[] = []; for (let i = 1; i <= back; i++) past.push(Math.abs(h.r[n - 1 - back + i - 1]))
      const m = Math.max(...past, ...f.vol, 1e-9); ctx.strokeStyle = pal.line; ctx.beginPath(); ctx.moveTo(0, y0 + 0.5); ctx.lineTo(iw, y0 + 0.5); ctx.stroke()
      ctx.strokeStyle = pal.s[1]; past.forEach((v, i) => { const x = g.px(i + 1); ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 - (v / m) * g.strip); ctx.stroke() })
      ctx.strokeStyle = pal.model; ctx.lineWidth = Math.max(1, Math.min(3, (fw / H) * 0.3)); f.vol.forEach((v, k) => { const x = g.ft(k + 0.5); if (x > fx + fw * p) return; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 - (v / m) * g.strip); ctx.stroke() }); ctx.lineWidth = 1
      if (!g.small) { ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.fillText('колебания', g.hx, y0 - g.strip / 2) }
    }
    // время
    ctx.fillStyle = pal.fg3; ctx.textBaseline = 'alphabetic'
    const cr = h.mode.kind === 'crypto', last = h.t[n - 1], hm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    if (back && fx > 130) { ctx.textAlign = 'left'; ctx.fillText(cr ? hm(h.t[n - 1 - back]) : when(h.mode, h.t[n - 1 - back]), 0, hh - 7) }
    ctx.textAlign = back ? 'center' : 'left'; ctx.fillStyle = pal.fg2; ctx.fillText(cr ? hm(last) : when(h.mode, last), fx, hh - 7)
    ctx.textAlign = 'right'; ctx.fillStyle = pal.fg3; ctx.fillText(cr ? hm(last + H * 300000) : `+${H} дн.`, iw, hh - 7)
    // перекрестие
    if (hover && hover.x <= iw && hover.y >= T && hover.y <= T + ih) { ctx.strokeStyle = pal.fg3; ctx.beginPath(); ctx.moveTo(Math.round(hover.x) + 0.5, T); ctx.lineTo(Math.round(hover.x) + 0.5, T + ih); ctx.moveTo(0, Math.round(hover.y) + 0.5); ctx.lineTo(iw, Math.round(hover.y) + 0.5); ctx.stroke() }
  }, [f, pal, img, share, candles, grid, levels, actual, hover, compact])

  const bands = useMemo(() => { const N = f.paths.length / H, lo: number[] = [], hi: number[] = [], c = new Float32Array(N); for (let k = 0; k < H; k++) { for (let i = 0; i < N; i++) c[i] = f.paths[i * H + k]; c.sort(); lo.push(c[Math.floor(N * 0.1)]); hi.push(c[Math.floor(N * 0.9)]) } return [lo, hi] }, [f, H])

  // появление от текущей точки вправо, только когда пришли новые данные
  const key = `${h.id}|${f.model}|${H}|${h.t[n - 1]}|${back}`
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) { prog.current = 1; redraw(); return }
    let id = 0, t0 = 0; prog.current = 0
    const step = (t: number) => { t0 ||= t; const u = Math.min(1, (t - t0) / 900); prog.current = 1 - (1 - u) ** 3; redraw(); if (u < 1) id = requestAnimationFrame(step) }
    id = requestAnimationFrame(step); return () => { cancelAnimationFrame(id); prog.current = 1 }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const g = size.w ? geo(size.w, size.h) : null
  const read = () => {
    if (!g || !hover || hover.x > g.iw || hover.y < g.T || hover.y > g.T + g.ih) return null
    const lv = f.y1 - ((hover.y - g.T) / g.ih) * (f.y1 - f.y0), price = s0 * Math.exp(lv)
    if (hover.x < g.fx) { const i = n - 1 - back + Math.round((hover.x / g.fx) * back); return `${when(h.mode, h.t[i])}: ${money(h.c[i])}` }
    const k = Math.max(0, Math.min(H - 1, Math.round(((hover.x - g.fx) / (g.iw - g.fx)) * H) - 1)); let a = 0; const N = f.paths.length / H; for (let i = 0; i < N; i++) if (f.paths[i * H + k] > lv) a++
    return `${h.mode.kind === 'crypto' ? when(h.mode, h.t[n - 1] + (k + 1) * 300000) : `через ${k + 1} дн.`}: выше ${money(price)} окажется с вероятностью ${pc(a / N)}`
  }
  const text = read()
  const grip = (kind: 'stop' | 'take') => {
    if (!g || !levels || !onLevels) return null
    const dir = kind === 'take' ? levels.side : (-levels.side as 1 | -1), v = levels[kind], yy = Math.max(g.T, Math.min(g.T + g.ih, g.y(Math.log1p(dir * v))))
    const set = (x: number) => onLevels({ ...levels, [kind]: Math.max(0.0005, Math.min(0.6, x)) })
    const move = (e: PointerEvent<HTMLButtonElement>) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const b = ref.current!.getBoundingClientRect(), lv = f.y1 - ((e.clientY - b.top - g.T) / g.ih) * (f.y1 - f.y0); set(dir * Math.expm1(Math.max(f.y0, Math.min(f.y1, lv)))) }
    const keys = (e: KeyboardEvent) => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); set(v + d * dir * 0.02 * sum.q[5]) } }
    return <button key={kind} type="button" role="slider" aria-label={kind === 'take' ? 'Тейк' : 'Стоп'} aria-orientation="vertical" aria-valuenow={+(v * 100).toFixed(2)} aria-valuetext={pc(v, 2)} className="grip" style={{ top: yy, left: g.iw - 1 }} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={move} onKeyDown={keys}><span /></button>
  }
  return (
    <figure className={'fan ' + className} aria-busy={busy}>
      <div className="relative">
        <canvas ref={ref} className="block h-full w-full" style={{ height: 'var(--fan-h)' }} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHover({ x: e.clientX - b.left, y: e.clientY - b.top }) }} onPointerLeave={() => setHover(null)}
          role="img" aria-label={`Веер возможных цен: через срок половина путей окажется между ${money(s0 * Math.exp(sum.q[2]))} и ${money(s0 * Math.exp(sum.q[4]))}, 80 % между ${money(s0 * Math.exp(sum.q[1]))} и ${money(s0 * Math.exp(sum.q[5]))}`} />
        {grip('take')}{grip('stop')}
      </div>
      <figcaption className="fan-read">{text ?? (actual ? 'Синее посчитано заранее, сплошная линия поверх него: что случилось на самом деле.' : grid ? 'В клетке доля путей, которые окажутся в ней в этот момент. Наведите, чтобы узнать вероятность.' : 'Чем ярче, тем больше путей прошло через точку. Пунктир: границы 80 % интервала.')}</figcaption>
    </figure>
  )
}
