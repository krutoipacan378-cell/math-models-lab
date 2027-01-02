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
const rgba = (c: string, a: number) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})` }
/** Плавная шкала плотности из токенов --d0…--d5, начинается с цвета карточки; 256 ступеней. */
export function densityRamp(own?: string[]): Uint8ClampedArray {
  const cs = getComputedStyle(document.documentElement), st = (own ?? ['--surface', '--d0', '--d1', '--d2', '--d3', '--d4', '--d5'].map((n) => cs.getPropertyValue(n))).map(hex), at = [0, 0.05, 0.18, 0.36, 0.58, 0.86, 1], out = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) { const t = i / 255; let k = 0; while (k < 5 && t > at[k + 1]) k++; const u = (t - at[k]) / (at[k + 1] - at[k]); for (let c = 0; c < 3; c++) out[i * 3 + c] = st[k][c] + (st[k + 1][c] - st[k][c]) * u }
  return out
}
/** Редкие пути полупрозрачны: веер растворяется в карточке, сетка цен видна сквозь края. */
export function paintDensity(d: Float32Array, W: number, R: number, ramp: Uint8ClampedArray): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = W; c.height = R
  const ctx = c.getContext('2d')!, im = ctx.createImageData(W, R), tail: number[] = []
  for (let x = Math.floor(W * 0.75); x < W; x += 3) for (let y = 0; y < R; y++) if (d[y * W + x] > 0) tail.push(d[y * W + x])
  tail.sort((a, b) => a - b); const ref = tail[Math.floor(tail.length * 0.95)] || 1
  for (let i = 0; i < d.length; i++) { const t = d[i] ? Math.min(255, Math.round(255 * 0.74 * Math.pow(d[i] / ref, 0.55))) : 0, k = t * 3; im.data[i * 4] = ramp[k]; im.data[i * 4 + 1] = ramp[k + 1]; im.data[i * 4 + 2] = ramp[k + 2]; im.data[i * 4 + 3] = d[i] ? Math.min(255, 40 + t * 3) : 0 }
  ctx.putImageData(im, 0, 0); return c
}
/** Сияние вокруг веера: та же картинка, дважды уменьшенная; при растягивании получается мягкое размытие. */
function blurred(img: HTMLCanvasElement): HTMLCanvasElement {
  let src = img
  for (const k of [4, 5]) { const c = document.createElement('canvas'); c.width = Math.max(8, Math.round(src.width / k)); c.height = Math.max(8, Math.round(src.height / k)); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); src = c }
  return src
}

export type Levels = { side: 1 | -1; stop: number; take: number }
type Props = { f: Forecast; share?: number; candles?: boolean; grid?: boolean; levels?: Levels | null; onLevels?: (l: Levels) => void; actual?: number[]; compact?: boolean; className?: string; busy?: boolean }

export function Fan({ f, share = 0.55, candles, grid, levels, onLevels, actual, compact, className = '', busy }: Props) {
  const pal = usePalette(), theme = useTheme(), { h, back, sum, H } = f, n = h.c.length, s0 = h.c[n - 1], dark = theme === 'dark'
  const img = useMemo(() => paintDensity(f.dens, f.W, f.R, densityRamp()), [f, theme]), halo = useMemo(() => blurred(img), [img]) // eslint-disable-line react-hooks/exhaustive-deps
  const ramp = useMemo(densityRamp, [theme]), prog = useRef(1), [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const ln = (p: number) => Math.log(p / s0)
  const geo = (w: number, hh: number) => {
    const small = w < 620, hist = compact ? (small ? 44 : 92) : small ? 46 : 124, R = small ? 66 : 74, T = 12, B = 30, strip = compact ? 0 : small ? 30 : 44
    const iw = w - R - hist - 12, ih = hh - T - B - strip - (strip ? 20 : 0), fx = back ? iw * (1 - share) : 0
    return { small, hist, R, T, B, strip, iw, ih, fx, y: (v: number) => T + ((f.y1 - v) / (f.y1 - f.y0)) * ih, px: (i: number) => (back ? (i / back) * fx : 0), ft: (k: number) => fx + (k / H) * (iw - fx), hx: iw + 12 }
  }
  const { ref, size, redraw } = useCanvas((ctx, w, hh) => {
    const g = geo(w, hh), { iw, ih, fx, T } = g, y = g.y, p = prog.current, fw = iw - fx, y0 = y(0), base = T + ih, ax = w - g.R + 10, F = '13px ' + FONT, FB = '600 13px ' + FONT
    const line = (x1: number, y1: number, x2: number, y2: number) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke() }
    const tag = (yy: number, text: string, bg: string, fg: string) => { ctx.font = FB; const tw = ctx.measureText(text).width, tx = Math.min(ax, w - tw - 8); ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(tx - 8, yy - 12, tw + 16, 24, 7); ctx.fill(); ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, tx, yy + 0.5); ctx.font = F }
    ctx.clearRect(0, 0, w, hh); ctx.font = F; ctx.lineWidth = 1; ctx.lineJoin = 'round'; ctx.lineCap = 'butt'
    // время: начало, середины, сейчас, конец срока
    const cr = h.mode.kind === 'crypto', last = h.t[n - 1], hm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }), at = (i: number) => (cr ? hm(h.t[i]) : when(h.mode, h.t[i])), gap = cr ? 92 : 128
    const ticks: [number, string, CanvasTextAlign][] = []
    if (back && fx > gap * 1.5) { ticks.push([0, at(n - 1 - back), 'left']); const m = Math.min(4, Math.floor(fx / gap / 1.25)); for (let j = 1; j < m; j++) { const i = Math.round((back * j) / m); ticks.push([g.px(i), at(n - 1 - back + i), 'center']) } }
    if (fw > gap * 2.4 && H > 1) { const k = Math.round(H / 2); ticks.push([g.ft(k), cr ? hm(last + k * 300000) : `+${k} дн.`, 'center']) }
    // сетка цен
    const pr = niceTicks(s0 * Math.exp(f.y0), s0 * Math.exp(f.y1), ih < 260 ? 4 : 6)
    ctx.strokeStyle = pal.grid; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
    for (const [x, , al] of ticks) if (al === 'center') line(Math.round(x) + 0.5, T, Math.round(x) + 0.5, base)
    for (const v of pr) { const yy = Math.round(y(ln(v))) + 0.5; if (yy < T + 4 || yy > base - 2) continue; line(0, yy, iw, yy); if (Math.abs(yy - y0) > 20) { ctx.fillStyle = pal.fg3; ctx.fillText(money(v), ax, yy) } }
    // веер или сетка вероятностей
    ctx.save(); ctx.beginPath(); ctx.rect(fx, 0, fw * p, hh); ctx.clip()
    if (grid) {
      const cw = fw / f.cols, rh = ih / f.rows, gp = cw > 9 && rh > 9 ? 1 : 0.5; let m = 0; for (const v of f.cells) m = Math.max(m, v)
      const end = f.cells.filter((_, i) => i % f.cols === f.cols - 1); m = Math.min(m, Math.max(...end) * 2.2)
      for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) { const v = f.cells[r * f.cols + c]; if (v <= 0) continue; const k = Math.round(255 * Math.min(1, Math.pow(v / m, 0.6))) * 3; ctx.fillStyle = `rgb(${ramp[k]},${ramp[k + 1]},${ramp[k + 2]})`; ctx.beginPath(); ctx.roundRect(fx + c * cw + gp, T + r * rh + gp, cw - 2 * gp, rh - 2 * gp, Math.min(3, cw / 5, rh / 5)); ctx.fill() }
    } else {
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
      ctx.globalAlpha = dark ? 0.5 : 0.35; ctx.drawImage(halo, fx, T, fw, ih); ctx.globalAlpha = 1
      ctx.drawImage(img, fx, T, fw, ih)
      // границы 80 % интервала по шагам
      ctx.strokeStyle = pal.model; ctx.lineWidth = 1.5; ctx.setLineDash([2, 5]); ctx.lineCap = 'round'
      for (const q of bands) { ctx.beginPath(); ctx.moveTo(fx, y0); q.forEach((v, k) => ctx.lineTo(g.ft(k + 1), y(v))); ctx.stroke() }
      ctx.setLineDash([]); ctx.lineWidth = 1; ctx.lineCap = 'butt'
    }
    ctx.restore()
    // стоп и тейк: цветная линия и лёгкая тень за ней
    if (levels) for (const [v, c, name] of [[levels.side * levels.take, pal.good, 'тейк'], [-levels.side * levels.stop, pal.bad, 'стоп']] as const) {
      const yy = y(Math.log1p(v)); if (yy < T || yy > base) continue
      const far = v > 0 ? T : base, gr = ctx.createLinearGradient(0, yy, 0, v > 0 ? Math.max(T, yy - 90) : Math.min(base, yy + 90)); gr.addColorStop(0, rgba(c, dark ? 0.13 : 0.1)); gr.addColorStop(1, rgba(c, 0)); ctx.fillStyle = gr; ctx.fillRect(fx, Math.min(yy, far), fw, Math.abs(far - yy))
      ctx.strokeStyle = c; ctx.lineWidth = 1.5; line(fx, yy, iw, yy); ctx.lineWidth = 1
      if (!onLevels) { ctx.fillStyle = c; ctx.textAlign = 'left'; haloText(ctx, name, fx + 8, yy - 9, pal.surface) }
    }
    // уровень последней цены и граница «сейчас»
    ctx.strokeStyle = rgba(pal.market, dark ? 0.34 : 0.4); ctx.setLineDash([1, 4]); line(0, Math.round(y0) + 0.5, g.hx, Math.round(y0) + 0.5); ctx.setLineDash([])
    if (back) { const gr = ctx.createLinearGradient(0, T, 0, base); gr.addColorStop(0, rgba(pal.market, 0)); gr.addColorStop(0.5, rgba(pal.market, 0.28)); gr.addColorStop(1, rgba(pal.market, 0.05)); ctx.strokeStyle = gr; line(Math.round(fx) + 0.5, T, Math.round(fx) + 0.5, base) }
    // случившееся
    if (back) {
      const a = n - 1 - back
      if (candles) {
        const cw = Math.max(1, Math.min(9, Math.round((fx / back) * 0.64)))
        for (let i = 1; i <= back; i++) { const k = a + i, x = g.px(i), t = y(ln(Math.max(h.c[k], h.o[k]))), b = y(ln(Math.min(h.c[k], h.o[k]))); ctx.strokeStyle = ctx.fillStyle = h.c[k] >= h.o[k] ? pal.good : pal.bad; line(x, y(ln(h.h[k])), x, y(ln(h.l[k]))); ctx.fillRect(x - cw / 2, t, cw, Math.max(1.2, b - t)) }
      } else {
        const path = () => { ctx.beginPath(); for (let i = 0; i <= back; i++) { const x = g.px(i), yy = y(ln(h.c[a + i])); if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy) } }
        const gr = ctx.createLinearGradient(0, T, 0, base); gr.addColorStop(0, rgba(pal.market, dark ? 0.15 : 0.11)); gr.addColorStop(1, rgba(pal.market, 0))
        path(); ctx.lineTo(fx, base); ctx.lineTo(0, base); ctx.closePath(); ctx.fillStyle = gr; ctx.fill()
        path(); ctx.strokeStyle = pal.market; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1
      }
    }
    if (actual?.length) { for (const [c, lw] of [[pal.surface, 6], [pal.market, 2.2]] as const) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(fx, y0); actual.forEach((v, k) => ctx.lineTo(g.ft(k + 1), Math.max(T, Math.min(base, y(ln(v)))))); ctx.stroke() } ctx.lineWidth = 1; const e = y(ln(actual[actual.length - 1])); if (e > T && e < base) { ctx.fillStyle = pal.market; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(iw - 1, e, 4.5, 0, 7); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1 } }
    ctx.fillStyle = rgba(pal.market, 0.18); ctx.beginPath(); ctx.arc(fx, y0, 10, 0, 7); ctx.fill(); ctx.fillStyle = pal.market; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(fx, y0, 5, 0, 7); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1
    // распределение в конце срока: выше нынешней цены мята, ниже коралл
    const bins = Math.max(24, Math.floor(ih / 5)), ct = new Float32Array(bins), bh = ih / bins, len = g.hist - 14; let mx = 0
    for (const v of f.hist) { const b = Math.floor(((f.y1 - v) / (f.y1 - f.y0)) * bins); if (b >= 0 && b < bins) mx = Math.max(mx, ++ct[b]) }
    const fade = (c: string) => { const gr = ctx.createLinearGradient(g.hx, 0, g.hx + len, 0); gr.addColorStop(0, rgba(c, 0.45)); gr.addColorStop(1, c); return gr }, hi = fade(pal.good), lo = fade(pal.bad)
    for (let b = 0; b < bins; b++) { if (!ct[b]) continue; const yy = T + b * bh; ctx.fillStyle = yy + bh / 2 < y0 ? hi : lo; ctx.beginPath(); ctx.roundRect(g.hx, yy + 0.75, Math.max(1.5, (ct[b] / mx) * len * p), Math.max(1, bh - 1.5), [0, 2, 2, 0]); ctx.fill() }
    // волатильность: прошлые шаги белым, будущие голубым
    if (g.strip) {
      const yb = hh - g.B, past: number[] = []; for (let i = 1; i <= back; i++) past.push(Math.abs(h.r[n - 1 - back + i - 1]))
      const m = Math.max(...past, ...f.vol, 1e-9), bar = (x: number, v: number, bw: number) => { const hb = Math.max(1, (v / m) * g.strip); ctx.fillRect(x - bw / 2, yb - hb, bw, hb) }
      ctx.fillStyle = rgba(pal.market, 0.42); const pw = Math.max(1, Math.min(5, (fx / Math.max(1, back)) * 0.6)); past.forEach((v, i) => bar(g.px(i + 1), v, pw))
      ctx.fillStyle = rgba(pal.model, 0.85); const vw = Math.max(1.5, Math.min(8, (fw / H) * 0.34)); f.vol.forEach((v, k) => { const x = g.ft(k + 0.5); if (x <= fx + fw * p) bar(x, v, vw) })
      ctx.strokeStyle = pal.line; line(0, yb + 0.5, iw, yb + 0.5)
      if (!g.small) { ctx.fillStyle = pal.fg3; ctx.textAlign = 'left'; ctx.fillText('колебания', g.hx, yb - 7) }
    }
    // подписи времени
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = pal.fg3
    for (const [x, t, al] of ticks) { ctx.textAlign = al; ctx.fillText(t, x, hh - 8) }
    ctx.textAlign = 'right'; ctx.fillText(cr ? hm(last + H * 300000) : `+${H} дн.`, iw, hh - 8)
    ctx.font = FB; ctx.textAlign = back ? 'center' : 'left'; ctx.fillStyle = pal.fg; ctx.fillText(cr ? hm(last) : when(h.mode, last), fx, hh - 8); ctx.font = F
    // текущая цена на шкале
    const inside = !!hover && hover.x <= iw && hover.y >= T && hover.y <= base, hy = !inside ? 0 : hover!.x < fx ? y(ln(h.c[n - 1 - back + Math.round((hover!.x / fx) * back)])) : hover!.y
    if (!inside || Math.abs(hy - y0) <= 3 || Math.abs(hy - y0) >= 25) tag(y0, money(s0), pal.market, pal.surface)
    // перекрестие
    if (hover && hover.x <= iw && hover.y >= T && hover.y <= base) {
      ctx.strokeStyle = rgba(pal.fg, 0.45); ctx.setLineDash([3, 3]); let X = hover.x, Y = hover.y
      if (X < fx) { const i = Math.round((X / fx) * back); X = g.px(i); Y = y(ln(h.c[n - 1 - back + i])) }
      line(Math.round(X) + 0.5, T, Math.round(X) + 0.5, base); line(0, Math.round(Y) + 0.5, iw, Math.round(Y) + 0.5); ctx.setLineDash([])
      ctx.fillStyle = hover.x < fx ? pal.market : pal.model; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X, Y, 5, 0, 7); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1
      if (Math.abs(Y - y0) > 3) tag(Y, money(s0 * Math.exp(f.y1 - ((Y - T) / ih) * (f.y1 - f.y0))), dark ? '#2A3A52' : '#CBD7E6', pal.fg)
    }
  }, [f, pal, img, halo, share, candles, grid, levels, actual, hover, compact])

  const bands = useMemo(() => { const N = f.paths.length / H, lo: number[] = [], hi: number[] = [], c = new Float32Array(N); for (let k = 0; k < H; k++) { for (let i = 0; i < N; i++) c[i] = f.paths[i * H + k]; c.sort(); lo.push(c[Math.floor(N * 0.1)]); hi.push(c[Math.floor(N * 0.9)]) } return [lo, hi] }, [f, H])

  const redrawRef = useRef(redraw); redrawRef.current = redraw
  // появление от текущей точки вправо, только когда пришли новые данные
  const key = `${h.id}|${f.model}|${H}|${h.t[n - 1]}|${back}`
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) { prog.current = 1; redraw(); return }
    let id = 0, t0 = 0; prog.current = 0
    const step = (t: number) => { t0 ||= t; const u = Math.min(1, (t - t0) / 900); prog.current = 1 - (1 - u) ** 3; redrawRef.current(); if (u < 1) id = requestAnimationFrame(step) }
    // если кадров почти нет (слабая машина, фоновая вкладка), веер всё равно появляется целиком
    const late = window.setTimeout(() => { cancelAnimationFrame(id); prog.current = 1; redrawRef.current() }, 1200)
    id = requestAnimationFrame(step); return () => { cancelAnimationFrame(id); clearTimeout(late); prog.current = 1 }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const g = size.w ? geo(size.w, size.h) : null
  const read = () => {
    if (!g || !hover || hover.x > g.iw || hover.y < g.T || hover.y > g.T + g.ih) return null
    const lv = f.y1 - ((hover.y - g.T) / g.ih) * (f.y1 - f.y0), price = s0 * Math.exp(lv)
    if (hover.x < g.fx) { const i = n - 1 - back + Math.round((hover.x / g.fx) * back); return [when(h.mode, h.t[i]), `Цена ${money(h.c[i])}`] }
    const k = Math.max(0, Math.min(H - 1, Math.round(((hover.x - g.fx) / (g.iw - g.fx)) * H) - 1)); let a = 0; const N = f.paths.length / H; for (let i = 0; i < N; i++) if (f.paths[i * H + k] > lv) a++
    return [h.mode.kind === 'crypto' ? when(h.mode, h.t[n - 1] + (k + 1) * 300000) : `Через ${k + 1} дн.`, `Выше ${money(price)} окажется с вероятностью ${pc(a / N)}`]
  }
  const text = read(), yOf = (k: 'stop' | 'take') => Math.max(g!.T, Math.min(g!.T + g!.ih, g!.y(Math.log1p((k === 'take' ? levels!.side : -levels!.side) * levels![k]))))
  const grip = (kind: 'stop' | 'take') => {
    if (!g || !levels || !onLevels) return null
    const dir = kind === 'take' ? levels.side : (-levels.side as 1 | -1), v = levels[kind], yy = yOf(kind), shift = kind === 'stop' && Math.abs(yOf('take') - yy) < 30 ? (g.small ? 74 : 138) : 0
    const set = (x: number) => onLevels({ ...levels, [kind]: Math.max(0.0005, Math.min(0.6, x)) })
    const move = (e: PointerEvent<HTMLButtonElement>) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const b = ref.current!.getBoundingClientRect(), lv = f.y1 - ((e.clientY - b.top - g.T) / g.ih) * (f.y1 - f.y0); set(dir * Math.expm1(Math.max(f.y0, Math.min(f.y1, lv)))) }
    const keys = (e: KeyboardEvent) => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); set(v + d * dir * 0.02 * sum.q[5]) } }
    return <button key={kind} type="button" role="slider" aria-label={kind === 'take' ? 'Тейк' : 'Стоп'} aria-orientation="vertical" aria-valuenow={+(v * 100).toFixed(2)} aria-valuetext={pc(v, 2)} className="grip" data-k={kind} style={{ top: yy, left: g.iw - 6 - shift }} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={move} onKeyDown={keys}><span><i aria-hidden />{kind === 'take' ? 'Тейк' : 'Стоп'}{!g.small && <b>{money(s0 * (1 + dir * v))}</b>}</span></button>
  }
  return (
    <figure className={'fan ' + className} aria-busy={busy}>
      <div className="relative">
        <canvas ref={ref} className="block h-full w-full" style={{ height: 'var(--fan-h)' }} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHover({ x: e.clientX - b.left, y: e.clientY - b.top }) }} onPointerLeave={() => setHover(null)}
          role="img" aria-label={`Веер возможных цен: через срок половина путей окажется между ${money(s0 * Math.exp(sum.q[2]))} и ${money(s0 * Math.exp(sum.q[4]))}, 80 % между ${money(s0 * Math.exp(sum.q[1]))} и ${money(s0 * Math.exp(sum.q[5]))}`} />
        {grip('take')}{grip('stop')}
        {text && g && hover && <div className="q-tip" style={{ top: Math.max(6, hover.y - 74), ...(hover.x > size.w / 2 ? { right: size.w - hover.x + 14 } : { left: hover.x + 14 }) }}><span>{text[0]}</span><b>{text[1]}</b></div>}
      </div>
      <figcaption className="fan-read">{(actual ? 'Синее посчитано заранее, сплошная линия поверх него: что случилось на самом деле.' : grid ? 'В клетке доля путей, которые окажутся в ней в этот момент. Наведите, чтобы узнать вероятность.' : 'Чем плотнее цвет, тем больше путей прошло через точку. Пунктир: границы 80 % интервала.')}</figcaption>
    </figure>
  )
}
