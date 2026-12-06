/** Контурные линии (marching squares) и тепловая заливка для функций двух переменных. */
export type Grid = { nx: number; ny: number; x0: number; x1: number; y0: number; y1: number; z: Float64Array; min: number; max: number }

export function sampleGrid(f: (x: number, y: number) => number, v: { x0: number; x1: number; y0: number; y1: number }, nx = 120, ny = 120): Grid {
  const z = new Float64Array(nx * ny)
  let min = Infinity, max = -Infinity
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = v.x0 + ((v.x1 - v.x0) * i) / (nx - 1), y = v.y0 + ((v.y1 - v.y0) * j) / (ny - 1)
    let val = f(x, y); if (!Number.isFinite(val)) val = NaN
    z[j * nx + i] = val
    if (val < min) min = val; if (val > max) max = val
  }
  return { nx, ny, ...v, z, min, max }
}

export function quantileLevels(g: Grid, count = 14) {
  const vals = Array.from(g.z).filter(Number.isFinite).sort((a, b) => a - b)
  const out: number[] = []
  for (let k = 1; k <= count; k++) {
    const q = Math.pow(k / (count + 1), 2) // гуще у минимума
    out.push(vals[Math.floor(q * (vals.length - 1))])
  }
  return [...new Set(out)]
}

/** Отрезки изолинии уровня level в координатах данных. */
export function isoSegments(g: Grid, level: number): number[] {
  const seg: number[] = []
  const dx = (g.x1 - g.x0) / (g.nx - 1), dy = (g.y1 - g.y0) / (g.ny - 1)
  const lerp = (a: number, b: number) => (level - a) / (b - a)
  for (let j = 0; j < g.ny - 1; j++) for (let i = 0; i < g.nx - 1; i++) {
    const a = g.z[j * g.nx + i], b = g.z[j * g.nx + i + 1], c = g.z[(j + 1) * g.nx + i + 1], d = g.z[(j + 1) * g.nx + i]
    if (!(Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && Number.isFinite(d))) continue
    const x = g.x0 + i * dx, y = g.y0 + j * dy
    const pts: number[] = []
    if ((a < level) !== (b < level)) pts.push(x + lerp(a, b) * dx, y)
    if ((b < level) !== (c < level)) pts.push(x + dx, y + lerp(b, c) * dy)
    if ((d < level) !== (c < level)) pts.push(x + lerp(d, c) * dx, y + dy)
    if ((a < level) !== (d < level)) pts.push(x, y + lerp(a, d) * dy)
    if (pts.length === 4) seg.push(...pts)
    else if (pts.length === 8) seg.push(...pts) // седловая ячейка: две пары
  }
  return seg
}

/** Нарисовать заливку (чем ниже значение — тем насыщеннее цвет) и изолинии. */
export function drawContours(ctx: CanvasRenderingContext2D, g: Grid, sc: { sx: (x: number) => number; sy: (y: number) => number }, fill: string, line: string, levels: number[]) {
  const dx = (g.x1 - g.x0) / (g.nx - 1), dy = (g.y1 - g.y0) / (g.ny - 1)
  const span = Math.log1p(g.max - g.min || 1)
  ctx.fillStyle = fill
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const v = g.z[j * g.nx + i]; if (!Number.isFinite(v)) continue
    const t = Math.log1p(v - g.min) / span
    ctx.globalAlpha = 0.38 * (1 - t) ** 2
    const X0 = sc.sx(g.x0 + (i - 0.5) * dx), X1 = sc.sx(g.x0 + (i + 0.5) * dx), Y0 = sc.sy(g.y0 + (j - 0.5) * dy), Y1 = sc.sy(g.y0 + (j + 0.5) * dy)
    ctx.fillRect(Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0) + 0.6, Math.abs(Y1 - Y0) + 0.6)
  }
  ctx.globalAlpha = 0.55; ctx.strokeStyle = line; ctx.lineWidth = 1
  for (const L of levels) {
    const s = isoSegments(g, L)
    ctx.beginPath()
    for (let k = 0; k < s.length; k += 4) { ctx.moveTo(sc.sx(s[k]), sc.sy(s[k + 1])); ctx.lineTo(sc.sx(s[k + 2]), sc.sy(s[k + 3])) }
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/** Цветная заливка по значению функции цветовой картой (синий = минимум … красный = максимум) + тёмные изолинии.
 *  Шкала логарифмическая: t = ln(1 + f − min) / ln(1 + max − min) — так видны и дно долины, и склоны. */
export function drawColorField(ctx: CanvasRenderingContext2D, g: Grid, sc: { sx: (x: number) => number; sy: (y: number) => number }, color: (t: number) => string, levels: number[], lineColor = 'rgba(0,0,0,0.35)') {
  const dx = (g.x1 - g.x0) / (g.nx - 1), dy = (g.y1 - g.y0) / (g.ny - 1)
  const span = Math.log1p(g.max - g.min || 1)
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const v = g.z[j * g.nx + i]; if (!Number.isFinite(v)) continue
    ctx.fillStyle = color(Math.log1p(v - g.min) / span)
    const X0 = sc.sx(g.x0 + (i - 0.5) * dx), X1 = sc.sx(g.x0 + (i + 0.5) * dx), Y0 = sc.sy(g.y0 + (j - 0.5) * dy), Y1 = sc.sy(g.y0 + (j + 0.5) * dy)
    ctx.fillRect(Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0) + 0.6, Math.abs(Y1 - Y0) + 0.6)
  }
  ctx.strokeStyle = lineColor; ctx.lineWidth = 0.8
  for (const L of levels) {
    const s = isoSegments(g, L)
    ctx.beginPath()
    for (let k = 0; k < s.length; k += 4) { ctx.moveTo(sc.sx(s[k]), sc.sy(s[k + 1])); ctx.lineTo(sc.sx(s[k + 2]), sc.sy(s[k + 3])) }
    ctx.stroke()
  }
}
/** Значение функции, соответствующее t на логарифмической шкале drawColorField. */
export const fieldValueAt = (g: Grid, t: number) => g.min + Math.expm1(t * Math.log1p(g.max - g.min || 1))
