import { FONT } from '../lib/font'
import { useRef, useState } from 'react'
import { drawAxes, haloText, makeScale, useCanvas, type View2D } from '../hooks/useCanvas'
import { resolveColor, usePalette, type Palette } from '../hooks/useTheme'
import type { Bin } from '../lib/stats'
import { fmt } from '../lib/format'

type Hover = { x: number; y: number; text: string[] } | null

function HoverTip({ h }: { h: Hover }) {
  if (!h) return null
  return (
    <div className="pointer-events-none absolute z-10 border border-line bg-surface px-2 py-1 text-[13px] " style={{ left: h.x + 12, top: h.y + 12 }}>
      {h.text.map((t, i) => <div key={i} className={'num ' + (i ? 'text-fg' : 'text-fg-3')}>{t}</div>)}
    </div>
  )
}

/**
 * Гистограмма на canvas (быстро для больших выборок). Поддерживает наложенную кривую плотности,
 * вертикальные опорные линии и подсветку диапазона.
 */
export function Histogram({ bins, height = 220, color, overlay, refLines = [], xLabel, density = true, shade, overlayLabel }: {
  bins: Bin[]; height?: number; color?: string; overlay?: { x: number; y: number }[]; refLines?: { v: number; label?: string; color?: string }[]
  xLabel?: string; density?: boolean; shade?: (x0: number, x1: number) => boolean; overlayLabel?: string
}) {
  const pal = usePalette()
  const [hover, setHover] = useState<Hover>(null)
  const scaleRef = useRef<ReturnType<typeof makeScale> | null>(null)
  const val = (b: Bin) => (density ? b.density : b.count)
  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    if (!bins.length) { emptyMsg(ctx, w, h, pal); return }
    let ymax = Math.max(...bins.map(val))
    if (overlay) ymax = Math.max(ymax, ...overlay.map((p) => p.y))
    const v: View2D = { x0: bins[0].x0, x1: bins[bins.length - 1].x1, y0: 0, y1: ymax * 1.08 || 1 }
    const s = drawAxes(ctx, v, w, h, pal)
    scaleRef.current = s
    const c = resolveColor(color, pal.model) // симуляция синяя; реальные данные передают color="var(--market)"
    for (const b of bins) {
      const x0 = s.sx(b.x0), x1 = s.sx(b.x1), y = s.sy(val(b))
      const bw = Math.max(1, x1 - x0 - (x1 - x0 > 4 ? 1.5 : 0))
      const hot = shade?.(b.x0, b.x1)
      ctx.fillStyle = hot ? pal.fg : c
      ctx.globalAlpha = hot ? 0.9 : color ? 0.85 : 0.6
      ctx.fillRect(x0, y, bw, s.sy(0) - y)
    }
    ctx.globalAlpha = 1
    if (overlay && overlay.length) {
      ctx.strokeStyle = color === 'var(--market)' ? pal.model : pal.fg; ctx.lineWidth = 2; ctx.beginPath() // столбцы и кривая всегда разного цвета
      overlay.forEach((p, i) => (i ? ctx.lineTo(s.sx(p.x), s.sy(p.y)) : ctx.moveTo(s.sx(p.x), s.sy(p.y))))
      ctx.stroke()
    }
    ctx.font = '13px ' + FONT
    if (xLabel) { ctx.fillStyle = pal.fg2; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; haloText(ctx, xLabel, s.pad.l + s.iw - 4, s.pad.t + s.ih - 3, pal.surface); ctx.textBaseline = 'alphabetic' }
    // подписи соседних линий не печатаются друг на друге: следующая уходит строкой ниже
    const used: { x0: number; x1: number; row: number }[] = []
    for (const r of refLines) {
      if (r.v < v.x0 || r.v > v.x1) continue
      const x = s.sx(r.v)
      ctx.strokeStyle = resolveColor(r.color, pal.fg2); ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(x, s.pad.t); ctx.lineTo(x, s.pad.t + s.ih); ctx.stroke(); ctx.setLineDash([])
      if (r.label) {
        const tw = ctx.measureText(r.label).width, flip = x + 6 + tw > s.pad.l + s.iw, a = flip ? x - 4 - tw : x + 4
        let row = 0; while (used.some((u) => u.row === row && a < u.x1 + 6 && a + tw > u.x0 - 6)) row++
        used.push({ x0: a, x1: a + tw, row })
        ctx.fillStyle = pal.surface; ctx.globalAlpha = 0.75; ctx.fillRect(a - 2, s.pad.t + 1 + row * 16, tw + 4, 15); ctx.globalAlpha = 1
        ctx.fillStyle = pal.fg2; ctx.textAlign = 'left'; ctx.fillText(r.label, a, s.pad.t + 13 + row * 16)
      }
    }
  }, [bins, pal, overlay, refLines, color, density])
  return (
    <div className="relative" style={{ height }}>
      {overlayLabel && overlay && <div className="pointer-events-none absolute right-3 top-2 text-[13px] text-fg-2">— {overlayLabel}</div>}
      <canvas ref={ref} className="h-full w-full"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const s = scaleRef.current; if (!s || !bins.length) return
          const r = (e.target as HTMLCanvasElement).getBoundingClientRect()
          const px = e.clientX - r.left, py = e.clientY - r.top
          const xv = s.ix(px)
          const b = bins.find((b) => xv >= b.x0 && xv < b.x1)
          setHover(b ? { x: px, y: py, text: [`[${fmt(b.x0, 3)}; ${fmt(b.x1, 3)})`, `n = ${b.count}`, density ? `плотн. ${fmt(b.density, 4)}` : ''].filter(Boolean) } : null)
        }} />
      <HoverTip h={hover} />
    </div>
  )
}

export function emptyMsg(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Palette, msg = 'Нажмите «Запуск»') {
  ctx.fillStyle = pal.fg3; ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(msg, w / 2, h / 2)
}

export type Traj = { pts: [number, number][]; color?: string; label?: string; width?: number }
/**
 * Фазовый портрет: поле направлений (если задано f) + траектории + особые точки.
 * Клик по полю вызывает onPick(x, y) — удобно для выбора начального условия.
 */
export function PhasePortrait({ f, view, trajectories, points = [], height = 320, xLabel, yLabel, onPick, headIndex }: {
  f?: (x: number, y: number) => [number, number]; view: View2D; trajectories: Traj[]; points?: { x: number; y: number; label?: string; color?: string }[]
  height?: number; xLabel?: string; yLabel?: string; onPick?: (x: number, y: number) => void; headIndex?: number
}) {
  const pal = usePalette()
  const scaleRef = useRef<ReturnType<typeof makeScale> | null>(null)
  const [hover, setHover] = useState<Hover>(null)
  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const s = drawAxes(ctx, view, w, h, pal, { xLabel, yLabel })
    scaleRef.current = s
    ctx.save()
    ctx.beginPath(); ctx.rect(s.pad.l, s.pad.t, s.iw, s.ih); ctx.clip()
    if (f) {
      const nx = 20, ny = Math.max(8, Math.round((20 * s.ih) / s.iw))
      ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1; ctx.globalAlpha = 0.55
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const x = view.x0 + ((i + 0.5) / nx) * (view.x1 - view.x0)
        const y = view.y0 + ((j + 0.5) / ny) * (view.y1 - view.y0)
        const [dx, dy] = f(x, y)
        const px = s.sx(x), py = s.sy(y)
        const vx = (dx / (view.x1 - view.x0)) * s.iw, vy = -(dy / (view.y1 - view.y0)) * s.ih
        const L = Math.hypot(vx, vy); if (!L || !isFinite(L)) continue
        const len = Math.min(s.iw / nx, s.ih / ny) * 0.38
        const ux = (vx / L) * len, uy = (vy / L) * len
        ctx.beginPath(); ctx.moveTo(px - ux, py - uy); ctx.lineTo(px + ux, py + uy); ctx.stroke()
        const a = Math.atan2(uy, ux)
        ctx.beginPath(); ctx.moveTo(px + ux, py + uy)
        ctx.lineTo(px + ux - 4 * Math.cos(a - 0.5), py + uy - 4 * Math.sin(a - 0.5))
        ctx.moveTo(px + ux, py + uy)
        ctx.lineTo(px + ux - 4 * Math.cos(a + 0.5), py + uy - 4 * Math.sin(a + 0.5)); ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    trajectories.forEach((t, k) => {
      const n = headIndex !== undefined ? Math.min(t.pts.length, headIndex + 1) : t.pts.length
      if (n < 1) return
      const tc = resolveColor(t.color, pal.s[k % 8])
      ctx.strokeStyle = tc; ctx.lineWidth = t.width ?? 2; ctx.lineJoin = 'round'
      ctx.beginPath()
      for (let i = 0; i < n; i++) { const [x, y] = t.pts[i]; i ? ctx.lineTo(s.sx(x), s.sy(y)) : ctx.moveTo(s.sx(x), s.sy(y)) }
      ctx.stroke()
      const [hx, hy] = t.pts[n - 1]
      ctx.fillStyle = tc; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(s.sx(hx), s.sy(hy), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    })
    ctx.font = '13px ' + FONT
    for (const p of points) {
      ctx.fillStyle = resolveColor(p.color, pal.fg); ctx.strokeStyle = pal.surface; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(s.sx(p.x), s.sy(p.y), 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      if (p.label) { ctx.fillStyle = pal.fg2; ctx.textAlign = 'left'; ctx.fillText(p.label, s.sx(p.x) + 8, s.sy(p.y) - 6) }
    }
    ctx.restore()
  }, [f, view.x0, view.x1, view.y0, view.y1, trajectories, points, pal, headIndex])
  return (
    <div className="relative" style={{ height }}>
      <canvas ref={ref} className={'h-full w-full ' + (onPick ? 'cursor-crosshair' : '')}
        onClick={(e) => {
          const s = scaleRef.current; if (!s || !onPick) return
          const r = (e.target as HTMLCanvasElement).getBoundingClientRect()
          onPick(s.ix(e.clientX - r.left), s.iy(e.clientY - r.top))
        }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const s = scaleRef.current; if (!s) return
          const r = (e.target as HTMLCanvasElement).getBoundingClientRect()
          const px = e.clientX - r.left, py = e.clientY - r.top
          if (px < s.pad.l || py > s.pad.t + s.ih) { setHover(null); return }
          setHover({ x: px, y: py, text: [onPick ? 'клик — новый старт' : 'координаты', `${xLabel ?? 'x'} = ${fmt(s.ix(px), 3)}`, `${yLabel ?? 'y'} = ${fmt(s.iy(py), 3)}`] })
        }} />
      <HoverTip h={hover} />
    </div>
  )
}

/** Обёртка для произвольной отрисовки на canvas с системой координат и осями. */
export function CanvasPlot({ view, height = 300, draw, deps, xLabel, yLabel, onPointer, onClick, cursor, square }: {
  view: View2D; height?: number; draw: (ctx: CanvasRenderingContext2D, s: ReturnType<typeof makeScale>, pal: Palette) => void; deps: unknown[]
  xLabel?: string; yLabel?: string; onPointer?: (x: number, y: number) => string[] | null; onClick?: (x: number, y: number, e: React.MouseEvent) => void; cursor?: string; square?: boolean
}) {
  const pal = usePalette()
  const scaleRef = useRef<ReturnType<typeof makeScale> | null>(null)
  const [hover, setHover] = useState<Hover>(null)
  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const s = drawAxes(ctx, view, w, h, pal, { xLabel, yLabel })
    scaleRef.current = s
    ctx.save(); ctx.beginPath(); ctx.rect(s.pad.l, s.pad.t, s.iw, s.ih); ctx.clip()
    draw(ctx, s, pal)
    ctx.restore()
  }, [pal, view.x0, view.x1, view.y0, view.y1, ...deps])
  const toData = (e: React.MouseEvent) => {
    const s = scaleRef.current; if (!s) return null
    const r = (e.target as HTMLCanvasElement).getBoundingClientRect()
    const px = e.clientX - r.left, py = e.clientY - r.top
    return { px, py, x: s.ix(px), y: s.iy(py), inside: px >= s.pad.l && px <= s.pad.l + s.iw && py >= s.pad.t && py <= s.pad.t + s.ih }
  }
  return (
    <div className={'relative ' + (square ? 'mx-auto aspect-square max-w-full' : '')} style={square ? { height, maxHeight: height } : { height }}>
      <canvas ref={ref} className="h-full w-full" style={{ cursor }}
        onClick={(e) => { const d = toData(e); if (d?.inside && onClick) onClick(d.x, d.y, e) }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          if (!onPointer) return
          const d = toData(e)
          const t = d?.inside ? onPointer(d.x, d.y) : null
          setHover(t && d ? { x: d.px, y: d.py, text: t } : null)
        }} />
      <HoverTip h={hover} />
    </div>
  )
}
