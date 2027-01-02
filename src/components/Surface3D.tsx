import { FONT } from '../lib/font'
import { useEffect, useRef, useState } from 'react'
import { CMAPS, cmap, cmapGradient, type CmapName } from '../lib/colormaps'
import { InfoButton } from './Info'
import { D } from '../details/common'

const CMAP_DETAILS = D('Цвет 3D-поверхности по высоте z. «Плотность» — общая шкала сайта: на чёрном фоне большее светлее, на белом темнее. «Как было» — прежняя синяя шкала.', 'Не число.', 'Не число.', 'Обе шкалы читаются при дальтонизме и в ч/б печати.', 'Гребень поверхности самый светлый.')
const CMAP_KEY = 'mml:surface-cmap'
import { resolveColor, usePalette } from '../hooks/useTheme'
import { haloText, niceTicks } from '../hooks/useCanvas'
import { fmt } from '../lib/format'

export type Marker3D = { x: number; y: number; z: number; label?: string }
type Props = {
  xs: number[]; ys: number[]
  /** z[j][i] — значение в точке (xs[i], ys[j]) */
  z: number[][]
  xLabel?: string; yLabel?: string; zLabel?: string
  xFmt?: (v: number) => string; yFmt?: (v: number) => string; zFmt?: (v: number) => string
  height?: number
  markers?: Marker3D[]
  /** 3D-ломаные поверх поверхности (в координатах данных) */
  paths?: { pts: [number, number, number][]; color?: string }[]
  zDomain?: [number, number]
  initial?: { yaw: number; pitch: number }
}

// последовательная шкала одного тона (тёмный → светлый)
const RAMP = [[8, 28, 58], [22, 78, 150], [51, 140, 237], [140, 196, 250], [226, 241, 255]]
function ramp(t: number) {
  t = Math.min(1, Math.max(0, t)) * (RAMP.length - 1)
  const i = Math.min(RAMP.length - 2, Math.floor(t)), f = t - i
  return RAMP[i].map((a, k) => a + (RAMP[i + 1][k] - a) * f)
}

/** Интерактивная 3D-поверхность на canvas: перетаскивание — вращение, колесо — масштаб, наведение — значение. */
export function Surface3D({ xs, ys, z, xLabel = 'x', yLabel = 'y', zLabel = 'z', xFmt, yFmt, zFmt, height = 440, markers = [], paths = [], zDomain, initial }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  // выбор раскраски (по умолчанию — как было); запоминается для всех 3D-поверхностей
  const [cm, setCm] = useState<'classic' | CmapName>(() => { const v = localStorage.getItem(CMAP_KEY); return v === 'classic' ? 'classic' : 'rainbow' })
  const pickCm = (v: string) => { setCm(v as 'classic' | CmapName); localStorage.setItem(CMAP_KEY, v) }
  const pal = usePalette()
  const [view, setView] = useState({ yaw: initial?.yaw ?? -0.75, pitch: initial?.pitch ?? 0.5, zoom: 1 })
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null)
  const proj = useRef<{ sx: number; sy: number; i: number; j: number }[]>([])
  const [hover, setHover] = useState<{ x: number; y: number; i: number; j: number } | null>(null)

  let zmin = zDomain?.[0] ?? Infinity, zmax = zDomain?.[1] ?? -Infinity
  if (!zDomain) for (const row of z) for (const v of row) if (Number.isFinite(v)) { if (v < zmin) zmin = v; if (v > zmax) zmax = v }
  if (!(zmax > zmin)) { zmax = zmin + 1 }
  const x0 = xs[0], x1 = xs[xs.length - 1], y0 = ys[0], y1 = ys[ys.length - 1]
  const fx = xFmt ?? ((v: number) => fmt(v, 3)), fy = yFmt ?? ((v: number) => fmt(v, 3)), fz = zFmt ?? ((v: number) => fmt(v, 3))

  useEffect(() => {
    const c = ref.current; if (!c) return
    const W = c.clientWidth, H = c.clientHeight, dpr = window.devicePixelRatio || 1
    c.width = W * dpr; c.height = H * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const { yaw, pitch, zoom } = view
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
    const S = Math.min(W * 0.255, H * 0.335) * zoom
    // нормировка в куб [-1,1]: X — по xs, Y — по ys (глубина), Z — вверх
    const nx = (v: number) => ((v - x0) / (x1 - x0)) * 2 - 1, ny = (v: number) => ((v - y0) / (y1 - y0)) * 2 - 1, nz = (v: number) => ((v - zmin) / (zmax - zmin)) * 1.4 - 0.7
    const P = (X: number, Y: number, Z: number) => {
      const rx = X * cy - Y * sy, ry = X * sy + Y * cy
      const depth = ry * cp - Z * sp, up = ry * sp + Z * cp
      const persp = 1 / (1 + depth * 0.12)
      return { sx: W / 2 + rx * S * persp, sy: H / 2 - 18 - up * S * persp, d: depth }
    }
    const line = (a: { sx: number; sy: number }, b: { sx: number; sy: number }) => { ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke() }
    ctx.font = '13px ' + FONT

    // задние стенки куба: выбираем те, что дальше от зрителя
    const backX = P(-1, 0, 0).d > P(1, 0, 0).d ? -1 : 1, backY = P(0, -1, 0).d > P(0, 1, 0).d ? -1 : 1
    const Zb = -0.7, Zt = 0.7
    ctx.lineWidth = 1
    const xt = niceTicks(x0, x1, 5), yt = niceTicks(y0, y1, 5), zt = niceTicks(zmin, zmax, 5)
    ctx.strokeStyle = pal.grid
    for (const t of xt) { const X = nx(t); line(P(X, -1, Zb), P(X, 1, Zb)); line(P(X, backY, Zb), P(X, backY, Zt)) }
    for (const t of yt) { const Y = ny(t); line(P(-1, Y, Zb), P(1, Y, Zb)); line(P(backX, Y, Zb), P(backX, Y, Zt)) }
    for (const t of zt) { const Z = nz(t); line(P(-1, backY, Z), P(1, backY, Z)); line(P(backX, -1, Z), P(backX, 1, Z)) }
    ctx.strokeStyle = pal.line
    for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) line(P(a[0], a[1], Zb), P(b[0], b[1], Zb))
    line(P(backX, backY, Zb), P(backX, backY, Zt))

    // подписи осей
    ctx.fillStyle = pal.fg3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const frontY = -backY, frontX = -backX
    for (const t of xt) { const p = P(nx(t), frontY * 1.12, Zb); ctx.fillText(fx(t), p.sx, p.sy) }
    for (const t of yt) { const p = P(frontX * 1.12, ny(t), Zb); ctx.fillText(fy(t), p.sx, p.sy) }
    for (const t of zt) { const p = P(backX, frontY * 1.0, nz(t)); const q = P(backX * 1.0, frontY * 1.14, nz(t)); ctx.fillText(fz(t), q.sx + (q.sx - p.sx), q.sy) }
    ctx.fillStyle = pal.fg2; ctx.font = '13px ' + FONT
    const edge = (t: string, x: number, y: number) => { const m = ctx.measureText(t).width / 2 + 4; ctx.fillText(t, Math.min(Math.max(x, m), ctx.canvas.clientWidth - m), y) }
    { const p = P(0, frontY * 1.32, Zb); edge(xLabel, p.sx, p.sy) }
    { const p = P(frontX * 1.32, 0, Zb); edge(yLabel, p.sx, p.sy) }
    { const p = P(backX, frontY * 1.2, Zt + 0.16); edge(zLabel, p.sx, p.sy) }

    // грани поверхности, painter's algorithm
    const nX = xs.length, nY = ys.length
    const V: { sx: number; sy: number; d: number }[] = new Array(nX * nY)
    proj.current = []
    for (let j = 0; j < nY; j++) for (let i = 0; i < nX; i++) {
      const v = z[j][i]
      const p = P(nx(xs[i]), ny(ys[j]), Number.isFinite(v) ? nz(Math.min(zmax, Math.max(zmin, v))) : NaN)
      V[j * nX + i] = p
      proj.current.push({ sx: p.sx, sy: p.sy, i, j })
    }
    const quads: { d: number; i: number; j: number }[] = []
    for (let j = 0; j < nY - 1; j++) for (let i = 0; i < nX - 1; i++) {
      const a = V[j * nX + i], b = V[j * nX + i + 1], c2 = V[(j + 1) * nX + i + 1], e = V[(j + 1) * nX + i]
      if ([a, b, c2, e].some((q) => !Number.isFinite(q.sy))) continue
      quads.push({ d: (a.d + b.d + c2.d + e.d) / 4, i, j })
    }
    quads.sort((p, q) => q.d - p.d)
    // грань закрашиваем и обводим её же цветом (без щелей), линии сетки кладём не чаще ~16 на сторону
    const stepI = Math.max(1, Math.round((nX - 1) / 16)), stepJ = Math.max(1, Math.round((nY - 1) / 16)), dark = document.documentElement.classList.contains('dark')
    ctx.lineJoin = 'round'
    for (const { i, j } of quads) {
      const a = V[j * nX + i], b = V[j * nX + i + 1], c2 = V[(j + 1) * nX + i + 1], e = V[(j + 1) * nX + i]
      const zz = (z[j][i] + z[j][i + 1] + z[j + 1][i + 1] + z[j + 1][i]) / 4
      // освещение: нормаль из наклонов, свет сверху и чуть слева
      const dzx = (z[j][i + 1] - z[j][i]) / (zmax - zmin) * (nX - 1) * 0.7, dzy = (z[j + 1][i] - z[j][i]) / (zmax - zmin) * (nY - 1) * 0.7
      const nl = 1 / Math.sqrt(1 + dzx * dzx + dzy * dzy), lit = Math.max(0, (0.86 + 0.34 * dzx - 0.2 * dzy) * nl), shade = Math.min(1.08, 0.7 + 0.36 * lit)
      const [r, g, bb] = (cm === 'classic' ? ramp((zz - zmin) / (zmax - zmin)) : cmap(cm, (zz - zmin) / (zmax - zmin))).map((q) => Math.min(255, q * shade) | 0)
      ctx.fillStyle = ctx.strokeStyle = `rgb(${r},${g},${bb})`; ctx.lineWidth = 0.8
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.lineTo(c2.sx, c2.sy); ctx.lineTo(e.sx, e.sy); ctx.closePath(); ctx.fill(); ctx.stroke()
      ctx.strokeStyle = dark ? 'rgba(235,245,255,0.11)' : 'rgba(255,255,255,0.3)'
      if (j % stepJ === 0) line(a, b)
      if ((j + 1) % stepJ === 0) line(e, c2)
      if (i % stepI === 0) line(a, e)
      if ((i + 1) % stepI === 0) line(b, c2)
    }
    // ломаные
    for (const path of paths) {
      ctx.beginPath()
      path.pts.forEach(([x, y, v], k) => { const p = P(nx(x), ny(y), nz(v)); k ? ctx.lineTo(p.sx, p.sy) : ctx.moveTo(p.sx, p.sy) })
      ctx.strokeStyle = pal.surface; ctx.lineWidth = 5; ctx.globalAlpha = 0.5; ctx.stroke()
      ctx.strokeStyle = resolveColor(path.color, pal.accent); ctx.lineWidth = 2.5; ctx.globalAlpha = 1; ctx.stroke()
    }
    // маркеры
    for (const m of markers) {
      const p = P(nx(m.x), ny(m.y), nz(m.z)), base = P(nx(m.x), ny(m.y), Zb)
      ctx.setLineDash([3, 3]); ctx.strokeStyle = pal.accent; ctx.lineWidth = 1; line(base, p); ctx.setLineDash([])
      ctx.fillStyle = pal.accent; ctx.strokeStyle = pal.bg; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.sx, p.sy, 5, 0, 7); ctx.fill(); ctx.stroke()
      if (m.label) { ctx.font = '13px ' + FONT; ctx.textAlign = 'left'; ctx.fillStyle = pal.fg; haloText(ctx, m.label, p.sx + 11, p.sy - 9, pal.surface) }
    }
    if (hover) {
      const p = V[hover.j * nX + hover.i]
      if (p && Number.isFinite(p.sy)) { ctx.fillStyle = pal.fg; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.sx, p.sy, 5, 0, 7); ctx.fill(); ctx.stroke() }
    }
  }, [xs, ys, z, view, pal, zmin, zmax, markers, paths, hover, xLabel, yLabel, zLabel, cm])

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top
    if (drag.current) {
      const d = drag.current
      setView((v) => ({ ...v, yaw: d.yaw + (mx - d.x) * 0.008, pitch: Math.max(0.05, Math.min(1.45, d.pitch + (my - d.y) * 0.006)) }))
      return
    }
    let best = 26 * 26, hit: { i: number; j: number } | null = null
    for (const q of proj.current) { const dd = (q.sx - mx) ** 2 + (q.sy - my) ** 2; if (dd < best) { best = dd; hit = q } }
    setHover(hit ? { x: mx, y: my, ...hit } : null)
  }
  return (
    <div className="select-none">
      <div className="s3-bar">
        <span className="flex items-center gap-2">
          <select value={cm} onChange={(e) => pickCm(e.target.value)} aria-label="Раскраска 3D-поверхности" title="Раскраска поверхности" className="pp-select is-short">
            {CMAPS.map((c) => <option key={c.value} value={c.value}>Цвет: {c.label}</option>)}
            <option value="classic">Цвет: как было</option>
          </select>
          <InfoButton title="Раскраска 3D-поверхности" d={CMAP_DETAILS} />
        </span>
        <span className="num flex items-center gap-2">
          {fz(zmin)}
          <i className="h-2 w-24 rounded-full" style={{ background: cm === 'classic' ? `linear-gradient(90deg, ${RAMP.map((c) => `rgb(${c.join(',')})`).join(',')})` : cmapGradient(cm) }} />
          {fz(zmax)}
        </span>
      </div>
      <div className="relative" style={{ height }}>
        <canvas ref={ref} className="h-full w-full cursor-grab active:cursor-grabbing" style={{ touchAction: 'pan-y' }}
          onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX - r.left, y: e.clientY - r.top, yaw: view.yaw, pitch: view.pitch }; setHover(null) }}
          onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onPointerLeave={() => { drag.current = null; setHover(null) }} onPointerMove={onMove}
          onWheel={(e) => setView((v) => ({ ...v, zoom: Math.max(0.5, Math.min(2.5, v.zoom * (e.deltaY < 0 ? 1.08 : 0.93))) }))} />
        {hover && (
          <div className="tip is-float" style={{ left: hover.x, top: hover.y, transform: `translate(${hover.x > (ref.current?.clientWidth ?? 0) * 0.6 ? 'calc(-100% - 14px)' : '14px'}, 12px)` }}>
            <div className="tip-r"><span>{xLabel}</span><b>{fx(xs[hover.i])}</b></div>
            <div className="tip-r"><span>{yLabel}</span><b>{fy(ys[hover.j])}</b></div>
            <div className="tip-r"><span>{zLabel}</span><b className="text-accent">{fz(z[hover.j][hover.i])}</b></div>
          </div>
        )}
        <p className="pointer-events-none absolute bottom-0 right-0 text-[13px] text-fg-3">тянуть: вращать, колесо: масштаб</p>
      </div>
    </div>
  )
}
