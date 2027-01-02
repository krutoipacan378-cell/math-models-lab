import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FONT } from '../lib/font'

/** Canvas с учётом devicePixelRatio и ресайза. draw вызывается с размерами в CSS-пикселях. */
export function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const drawRef = useRef(draw)
  drawRef.current = draw

  useLayoutEffect(() => {
    const c = ref.current
    if (!c) return
    const ro = new ResizeObserver(() => {
      const r = c.getBoundingClientRect()
      setSize((s) => (Math.abs(s.w - r.width) < 0.5 && Math.abs(s.h - r.height) < 0.5 ? s : { w: r.width, h: r.height }))
    })
    ro.observe(c)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = ref.current
    if (!c || !size.w || !size.h) return
    const dpr = window.devicePixelRatio || 1
    if (c.width !== Math.round(size.w * dpr) || c.height !== Math.round(size.h * dpr)) {
      c.width = Math.round(size.w * dpr); c.height = Math.round(size.h * dpr)
    }
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawRef.current(ctx, size.w, size.h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h, ...deps])

  return { ref, size, redraw: () => { const c = ref.current; if (!c || !size.w) return; const ctx = c.getContext('2d')!; const dpr = window.devicePixelRatio || 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawRef.current(ctx, size.w, size.h) } }
}

/** Простая система координат для canvas-графиков. */
export type View2D = { x0: number; x1: number; y0: number; y1: number }
export function makeScale(v: View2D, w: number, h: number, pad = { l: 44, r: 12, t: 10, b: 28 }) {
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b
  return {
    pad, iw, ih,
    sx: (x: number) => pad.l + ((x - v.x0) / (v.x1 - v.x0)) * iw,
    sy: (y: number) => pad.t + (1 - (y - v.y0) / (v.y1 - v.y0)) * ih,
    ix: (px: number) => v.x0 + ((px - pad.l) / iw) * (v.x1 - v.x0),
    iy: (py: number) => v.y0 + (1 - (py - pad.t) / ih) * (v.y1 - v.y0),
  }
}
export function niceTicks(a: number, b: number, n = 5): number[] {
  const span = b - a
  if (!(span > 0) || !isFinite(span)) return [a]
  const step0 = span / n
  const mag = Math.pow(10, Math.floor(Math.log10(step0)))
  const err = step0 / mag
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag
  const out: number[] = []
  for (let t = Math.ceil(a / step) * step; t <= b + step * 1e-9; t += step) out.push(Math.abs(t) < step * 1e-9 ? 0 : t)
  return out
}
/** Подпись поверх данных: обводка цветом фона, чтобы буквы читались на столбцах и точках. */
export function haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, bg: string) {
  ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = bg; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y); ctx.restore()
  ctx.fillText(text, x, y)
}
/** Цвет #RRGGBB с прозрачностью (для градиентов). */
export const withAlpha = (c: string, a: number) => (/^#[0-9a-f]{6}$/i.test(c) ? c + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0') : c)
/** Столбик со скруглённым верхом. */
export function barPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 4) {
  const k = Math.max(0, Math.min(r, w / 2, h)); ctx.beginPath(); ctx.roundRect(x, y, w, h, [k, k, 0, 0])
}

// крупные деления пишем как 20k и 1.2M: при toExponential(0) соседние деления получались одинаковыми
const fmtT = (t: number) => { const a = Math.abs(t); return a >= 1e9 ? t.toExponential(1) : a >= 1e6 ? +(t / 1e6).toPrecision(4) + 'M' : a >= 1e4 ? +(t / 1e3).toPrecision(4) + 'k' : a < 1e-3 && t !== 0 ? t.toExponential(1).replace('.0e', 'e') : String(+t.toPrecision(4)) }

/** Оси без рамки: тихая сетка, одна базовая линия. Название оси X стоит под делениями, оси Y над ними. */
export function drawAxes(ctx: CanvasRenderingContext2D, v: View2D, w: number, h: number, colors: { grid: string; fg3: string; line: string }, opts: { xLabel?: string; yLabel?: string; /** без вертикальных делений (гистограммы) */ calm?: boolean; pad?: { l: number; r: number; t: number; b: number } } = {}) {
  ctx.save()
  ctx.font = '13px ' + FONT
  const t = opts.yLabel ? 28 : 10, b = opts.xLabel ? 44 : 26, yt = niceTicks(v.y0, v.y1, Math.max(2, Math.floor((h - t - b) / 50)))
  const s = makeScale(v, w, h, opts.pad ?? { l: Math.ceil(Math.max(20, ...yt.map((q) => ctx.measureText(fmtT(q)).width))) + 12, r: 12, t, b })
  const base = s.pad.t + s.ih, hline = (y: number) => { ctx.beginPath(); ctx.moveTo(s.pad.l, y); ctx.lineTo(s.pad.l + s.iw, y); ctx.stroke() }
  ctx.lineWidth = 1; ctx.strokeStyle = colors.grid; ctx.fillStyle = colors.fg3
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'
  for (const q of niceTicks(v.x0, v.x1, Math.max(2, Math.floor(s.iw / 80)))) {
    const x = Math.round(s.sx(q)) + 0.5, tw = ctx.measureText(fmtT(q)).width / 2
    if (!opts.calm) { ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(x, s.pad.t); ctx.lineTo(x, base); ctx.stroke(); ctx.globalAlpha = 1 }
    ctx.fillText(fmtT(q), Math.min(x, w - tw - 1), base + 8)
  }
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
  for (const q of opts.pad ? niceTicks(v.y0, v.y1, Math.max(2, Math.floor(s.ih / 50))) : yt) {
    const y = Math.round(s.sy(q)) + 0.5
    hline(y); ctx.fillText(fmtT(q), s.pad.l - 9, y)
  }
  ctx.strokeStyle = colors.line; hline(Math.round(base) + 0.5)
  if (v.y0 < 0 && v.y1 > 0) hline(Math.round(s.sy(0)) + 0.5)
  if (opts.xLabel) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.xLabel, s.pad.l + s.iw / 2, h - 1) }
  if (opts.yLabel) { ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(opts.yLabel, 2, 2) }
  ctx.restore()
  return s
}
