import { useVisible } from './Lazy'
import { useEffect, useRef, useState } from 'react'
import { CMAPS, cmap, cmapGradient, type CmapName } from '../lib/colormaps'
import { InfoButton } from './Info'
import { D } from '../details/common'

const CMAP_DETAILS = D('Цвет 3D-поверхности по высоте z. «Как было» — прежняя синяя шкала; цветовые карты красят от минимума (синий) к максимуму (красный), как в матанализе.', 'Не число.', 'Не число.', 'Rainbow и Turbo — максимальный контраст; Viridis и Plasma — для дальтоников и печати; Coolwarm — для отклонений от середины.', 'Как физическая карта рельефа: низины синие, вершины красные.', '\\text{цвет} = \\mathrm{cmap}\\Big(\\frac{\\hl{z} - z_{\\min}}{z_{\\max} - z_{\\min}}\\Big)')
const CMAP_KEY = 'mml:surface-cmap'
import { usePalette } from '../hooks/useTheme'
import { niceTicks } from '../hooks/useCanvas'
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
  const touched = useRef(false)
  const visible = useVisible(ref)
  // «живой» режим: медленное вращение, пока пользователь не взял управление
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0, last = performance.now()
    const tick = (now: number) => {
      if (now - last > 33) { if (!touched.current && !document.hidden && visible.current) setView((v) => ({ ...v, yaw: v.yaw + 0.004 })); last = now }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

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
    const S = Math.min(W, H * 1.2) * 0.255 * zoom
    // нормировка в куб [-1,1]: X — по xs, Y — по ys (глубина), Z — вверх
    const nx = (v: number) => ((v - x0) / (x1 - x0)) * 2 - 1, ny = (v: number) => ((v - y0) / (y1 - y0)) * 2 - 1, nz = (v: number) => ((v - zmin) / (zmax - zmin)) * 1.4 - 0.7
    const P = (X: number, Y: number, Z: number) => {
      const rx = X * cy - Y * sy, ry = X * sy + Y * cy
      const depth = ry * cp - Z * sp, up = ry * sp + Z * cp
      const persp = 1 / (1 + depth * 0.12)
      return { sx: W / 2 + rx * S * persp, sy: H / 2 - 18 - up * S * persp, d: depth }
    }
    const line = (a: { sx: number; sy: number }, b: { sx: number; sy: number }) => { ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke() }
    ctx.font = '10px "JetBrains Mono Variable", ui-monospace, monospace'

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
    ctx.fillStyle = pal.fg2; ctx.font = '11px "Inter Variable", sans-serif'
    { const p = P(0, frontY * 1.32, Zb); ctx.fillText(xLabel, p.sx, p.sy) }
    { const p = P(frontX * 1.32, 0, Zb); ctx.fillText(yLabel, p.sx, p.sy) }
    { const p = P(backX, frontY * 1.2, Zt + 0.16); ctx.fillText(zLabel, p.sx, p.sy) }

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
    const dense = quads.length > 1200
    for (const { i, j } of quads) {
      const a = V[j * nX + i], b = V[j * nX + i + 1], c2 = V[(j + 1) * nX + i + 1], e = V[(j + 1) * nX + i]
      const zz = (z[j][i] + z[j][i + 1] + z[j + 1][i + 1] + z[j + 1][i]) / 4
      // освещение: нормаль из экранных градиентов
      const dzx = (z[j][i + 1] - z[j][i]) / (zmax - zmin) * (nX - 1) * 0.7, dzy = (z[j + 1][i] - z[j][i]) / (zmax - zmin) * (nY - 1) * 0.7
      const shade = 0.72 + 0.28 * (1 / Math.sqrt(1 + dzx * dzx + dzy * dzy))
      const [r, g, bb] = cm === 'classic' ? ramp((zz - zmin) / (zmax - zmin)) : cmap(cm, (zz - zmin) / (zmax - zmin))
      ctx.fillStyle = `rgb(${r * shade | 0},${g * shade | 0},${bb * shade | 0})`
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.lineTo(c2.sx, c2.sy); ctx.lineTo(e.sx, e.sy); ctx.closePath(); ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,' + (dense ? 0.04 : 0.09) + ')'; ctx.stroke()
    }
    // ломаные
    for (const path of paths) {
      ctx.strokeStyle = path.color ?? pal.accent; ctx.lineWidth = 2; ctx.beginPath()
      path.pts.forEach(([x, y, v], k) => { const p = P(nx(x), ny(y), nz(v)); k ? ctx.lineTo(p.sx, p.sy) : ctx.moveTo(p.sx, p.sy) }); ctx.stroke()
    }
    // маркеры
    for (const m of markers) {
      const p = P(nx(m.x), ny(m.y), nz(m.z)), base = P(nx(m.x), ny(m.y), Zb)
      ctx.setLineDash([3, 3]); ctx.strokeStyle = pal.accent; ctx.lineWidth = 1; line(base, p); ctx.setLineDash([])
      ctx.fillStyle = pal.accent; ctx.strokeStyle = pal.bg; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.sx, p.sy, 5, 0, 7); ctx.fill(); ctx.stroke()
      if (m.label) { ctx.font = '11px "Inter Variable", sans-serif'; ctx.textAlign = 'left'; const tw = ctx.measureText(m.label).width; ctx.fillStyle = pal.surface; ctx.globalAlpha = 0.85; ctx.fillRect(p.sx + 6, p.sy - 18, tw + 8, 17); ctx.globalAlpha = 1; ctx.fillStyle = pal.fg; ctx.fillText(m.label, p.sx + 10, p.sy - 9) }
    }
    if (hover) {
      const p = V[hover.j * nX + hover.i]
      if (p && Number.isFinite(p.sy)) { ctx.fillStyle = pal.fg; ctx.beginPath(); ctx.arc(p.sx, p.sy, 4, 0, 7); ctx.fill() }
    }
  }, [xs, ys, z, view, pal, zmin, zmax, markers, paths, hover, xLabel, yLabel, zLabel, cm])

  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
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
    <div className="relative select-none" style={{ height }}>
      <canvas ref={ref} className="h-full w-full cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => { touched.current = true; const r = e.currentTarget.getBoundingClientRect(); drag.current = { x: e.clientX - r.left, y: e.clientY - r.top, yaw: view.yaw, pitch: view.pitch }; setHover(null) }}
        onMouseUp={() => (drag.current = null)} onMouseLeave={() => { drag.current = null; setHover(null) }} onMouseMove={onMove}
        onWheel={(e) => (touched.current = true, setView((v) => ({ ...v, zoom: Math.max(0.5, Math.min(2.5, v.zoom * (e.deltaY < 0 ? 1.08 : 0.93))) })))} />
      {hover && (
        <div className="num pointer-events-none absolute z-10 rounded-[4px] border border-line bg-surface/95 px-2 py-1.5 text-[11px] shadow-lg backdrop-blur" style={{ left: Math.min(hover.x + 14, 9999), top: hover.y + 12 }}>
          <div className="text-fg-3">{xLabel}: <span className="text-fg">{fx(xs[hover.i])}</span></div>
          <div className="text-fg-3">{yLabel}: <span className="text-fg">{fy(ys[hover.j])}</span></div>
          <div className="text-fg-3">{zLabel}: <span className="text-accent">{fz(z[hover.j][hover.i])}</span></div>
        </div>
      )}
      <div className="absolute left-2 top-2 flex items-center gap-1.5">
        <select value={cm} onChange={(e) => pickCm(e.target.value)} aria-label="Раскраска 3D-поверхности" title="Раскраска поверхности"
          className="num rounded-[3px] border border-line bg-[var(--surface-solid)]/80 px-1 py-0.5 text-[10px] text-fg-2 outline-none hover:border-fg-3">
          {CMAPS.map((c) => <option key={c.value} value={c.value}>Цвет: {c.label}</option>)}
          <option value="classic">Цвет: как было</option>
        </select>
        <InfoButton title="Раскраска 3D-поверхности" d={CMAP_DETAILS} />
      </div>
      <div className="num pointer-events-none absolute bottom-2 right-3 text-[9.5px] uppercase tracking-[0.14em] text-fg-3">drag — вращать · wheel — масштаб · auto-rotate</div>
      <div className="pointer-events-none absolute right-3 top-2 flex items-center gap-1.5 text-[9.5px] text-fg-3">
        <span className="num">{fz(zmin)}</span>
        <span className="h-1.5 w-20 rounded-full" style={{ background: cm === 'classic' ? `linear-gradient(90deg, ${RAMP.map((c) => `rgb(${c.join(',')})`).join(',')})` : cmapGradient(cm) }} />
        <span className="num">{fz(zmax)}</span>
      </div>
    </div>
  )
}
