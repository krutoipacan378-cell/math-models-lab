/**
 * Сцены роликов 1080×1920. Всё рисуется из реальных данных, числа и вывод считаются здесь и руками не меняются:
 * в студии можно поменять только заголовок. Цвета всегда тёмные, тема сайта на ролик не влияет.
 */
import { FONT } from '../lib/font'
import { money, pc, spc } from '../quant/data'
import { densityRamp, paintDensity } from '../quant/Fan'
import type { Forecast } from '../quant/useForecast'

export const W = 1080, H = 1920
export const C = { bg: '#05070C', card: '#0B1018', line: '#1B2534', fg: '#F2F6FC', fg2: '#AEBACA', fg3: '#8091A8', model: '#78BCFF', good: '#4FD8A4', bad: '#FF7D87', warn: '#F2B45C' }
const RAMP = ['#05070C', '#0D1C30', '#17314F', '#244F7D', '#3A7BBB', '#78BCFF', '#F4FAFF']
type Ctx = CanvasRenderingContext2D
/** k: доля ролика 0…1. Возвращать ничего не нужно, заголовок, вывод и подпись рисует рамка. */
export type Scene = { title: string; say: string; tone?: string; note: string; draw: (c: Ctx, k: number) => void }

export const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return 1 - (1 - t) ** 3 }
export const part = (k: number, a: number, b: number) => ease((k - a) / (b - a))
const a = (c: string, o: number) => c + Math.round(Math.max(0, Math.min(1, o)) * 255).toString(16).padStart(2, '0')
/** Размер подбирается так, чтобы текст занял не больше строк, чем разрешено. */
export function fitText(c: Ctx, s: string, w: number, size: number, lines: number, weight = 600) {
  for (let z = size; ; z -= 4) {
    c.font = `${weight} ${z}px ${FONT}`; const out: string[] = []; let cur = ''
    for (const t of s.trim().split(/[ \n]+/)) { const q = cur ? cur + ' ' + t : t; if (c.measureText(q).width > w && cur) { out.push(cur); cur = t } else cur = q }
    out.push(cur); if ((out.length <= lines && out.every((x) => c.measureText(x).width <= w)) || z <= 28) return { size: z, lines: out.slice(0, lines) }
  }
}
function text(c: Ctx, s: string, y: number, size: number, lines: number, color: string, weight = 600) { const t = fitText(c, s, W - 144, size, lines, weight); c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; t.lines.forEach((l, i) => c.fillText(l, 72, y + t.size + i * t.size * 1.14)); return y + t.size * (1.14 * t.lines.length + 0.1) }

/** Рамка: марка, заголовок, вывод в последней трети, обязательная мелкая подпись на каждом кадре. Низ и правый край оставлены под кнопки TikTok. */
export function frame(c: Ctx, s: Scene, title: string, k: number) {
  c.globalAlpha = 1; c.fillStyle = C.bg; c.fillRect(0, 0, W, H)
  const g = c.createRadialGradient(W * 0.75, 200, 0, W * 0.75, 200, 1100); g.addColorStop(0, '#12305A99'); g.addColorStop(1, '#05070C00'); c.fillStyle = g; c.fillRect(0, 0, W, H)
  c.fillStyle = C.fg3; c.font = `600 34px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText('ERGODIC', 72, 158)
  c.globalAlpha = part(k, 0, 0.05); text(c, title || s.title, 184, 92, 3, C.fg, 700); c.globalAlpha = 1
  c.save(); s.draw(c, k); c.restore()
  c.globalAlpha = part(k, 0.74, 0.8); text(c, s.say, 1296, 64, 2, s.tone ?? C.fg, 700); c.globalAlpha = 1
  text(c, s.note, 1462, 30, 4, C.fg2, 500)
}

const X0 = 72, X1 = W - 72, Y0 = 600, Y1 = 1250
const line = (c: Ctx, pts: [number, number][], color: string, w: number) => { c.strokeStyle = color; c.lineWidth = w; c.lineJoin = c.lineCap = 'round'; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke() }

/** Веер путей, а если передан actual, то поверх него ложится настоящая цена. */
export function fan(f: Forecast, name: string, o: { title: string; say: string; tone?: string; note: string; actual?: number[] }): Scene {
  const img = paintDensity(f.dens, f.W, f.R, densityRamp(RAMP)), h = f.h, n = h.c.length, back = f.back, s0 = h.c[n - 1], past = h.c.slice(n - back - 1), nx = X0 + (X1 - X0) * 0.36, y = (v: number) => Y0 + ((f.y1 - v) / (f.y1 - f.y0)) * (Y1 - Y0), px = (i: number) => X0 + (i / back) * (nx - X0)
  const P = past.map((v, i): [number, number] => [px(i), y(Math.log(v / s0))]), A = o.actual?.map((v, i): [number, number] => [nx + ((i + 1) / f.H) * (X1 - nx), Math.max(Y0, Math.min(Y1, y(Math.log(v / s0))))])
  return { ...o, draw: (c, k) => {
    const p = part(k, 0.06, 0.24), q = part(k, 0.24, A ? 0.46 : 0.66), r = part(k, 0.5, 0.74)
    c.strokeStyle = C.line; c.lineWidth = 2; c.setLineDash([4, 10]); c.beginPath(); c.moveTo(X0, y(0)); c.lineTo(X1, y(0)); c.stroke(); c.setLineDash([])
    c.save(); c.beginPath(); c.rect(nx, Y0 - 40, (X1 - nx) * q, Y1 - Y0 + 80); c.clip(); c.globalAlpha = A ? 1 - 0.45 * r : 1; c.imageSmoothingEnabled = true; c.drawImage(img, nx, Y0, X1 - nx, Y1 - Y0); c.globalAlpha = 1
    for (const z of [f.sum.q[1], f.sum.q[5]]) if (q >= 1) { c.fillStyle = C.model; c.fillRect(X1 - 46, y(z) - 2, 46, 4) }
    c.restore()
    const m = Math.max(1, Math.ceil(P.length * p)); line(c, P.slice(0, m), C.fg, 5); const e = P[m - 1]; c.fillStyle = a(C.fg, 0.2); c.beginPath(); c.arc(...e, 20, 0, 7); c.fill(); c.fillStyle = C.fg; c.beginPath(); c.arc(...e, 10, 0, 7); c.fill()
    if (A && r > 0) { const u = [[nx, y(0)] as [number, number], ...A], j = Math.max(2, Math.ceil(u.length * r)); line(c, u.slice(0, j), C.bg, 14); line(c, u.slice(0, j), C.fg, 6); const z = u[j - 1]; c.beginPath(); c.fillStyle = C.fg; c.arc(...z, 12, 0, 7); c.fill() }
    c.font = `600 36px ${FONT}`; c.fillStyle = C.fg2; c.textAlign = 'left'; c.fillText(`${name} ${money(s0)}`, X0, Y0 - 24)
    if (!A) { const v = part(k, 0.5, 0.72), up = f.sum.pUp; c.globalAlpha = v; c.font = `700 52px ${FONT}`; c.textAlign = 'right'; c.fillStyle = C.good; c.fillText(`вверх ${pc(up * v)}`, X1, Y0 + 44); c.fillStyle = C.bad; c.fillText(`вниз ${pc((1 - up) * v)}`, X1, Y1 - 10); c.globalAlpha = 1 }
  } }
}

/** Стена: одна клетка, один прогноз. Яркая: сторона угадана. */
export function wall(ok: boolean[], o: Omit<Scene, 'draw'>): Scene {
  const n = ok.length, ww = X1 - X0, hh = Y1 - Y0, cols = Math.ceil(Math.sqrt((n * ww) / hh)), z = ww / cols, gap = z > 9 ? 2.5 : 1
  const cum = new Uint32Array(n + 1); ok.forEach((v, i) => { cum[i + 1] = cum[i] + (v ? 1 : 0) })
  return { ...o, draw: (c, k) => {
    const m = Math.floor(n * Math.max(0, Math.min(1, (k - 0.06) / 0.62)))
    for (let i = 0; i < n; i++) { c.fillStyle = i >= m ? '#0E1521' : ok[i] ? C.model : '#22324A'; c.fillRect(X0 + (i % cols) * z, Y0 + Math.floor(i / cols) * z, z - gap, z - gap) }
    c.font = `600 36px ${FONT}`; c.fillStyle = C.fg2; c.textAlign = 'left'; c.fillText(`угадано ${cum[m].toLocaleString('ru-RU')} из ${m.toLocaleString('ru-RU')}`, X0, Y0 - 24)
  } }
}

/** Итог по сигналам: средняя сделка каждого сигнала после комиссии. */
export function bars(rows: { name: string; v: number }[], o: Omit<Scene, 'draw'>): Scene {
  const m = Math.max(...rows.map((r) => Math.abs(r.v))) || 1, st = (Y1 - Y0) / rows.length, mid = X0 + 640
  return { ...o, draw: (c, k) => {
    c.font = `600 36px ${FONT}`; c.fillStyle = C.fg2; c.textAlign = 'left'; c.fillText('средняя сделка после комиссии', X0, Y0 - 24)
    rows.forEach((r, i) => { const p = part(k, 0.08 + i * 0.05, 0.2 + i * 0.05), y = Y0 + i * st, L = (Math.abs(r.v) / m) * 130 * p; if (p <= 0) return; c.globalAlpha = p; c.textAlign = 'left'; c.font = `600 36px ${FONT}`; c.fillStyle = C.fg; c.fillText(r.name, X0, y + st * 0.62); c.fillStyle = r.v > 0 ? C.good : C.bad; c.beginPath(); c.roundRect(r.v > 0 ? mid : mid - L, y + st * 0.28, Math.max(4, L), st * 0.44, 6); c.fill(); c.textAlign = 'right'; c.fillText(spc(r.v), X1, y + st * 0.62); c.globalAlpha = 1 })
    c.fillStyle = C.line; c.fillRect(mid - 1, Y0, 2, Y1 - Y0)
  } }
}

/** Колокол: тысяча случайных трейдеров падает в столбики, затем появляется модель. */
export function bell(sums: Float64Array, mine: number, o: Omit<Scene, 'draw'>): Scene {
  const pad = (sums[sums.length - 1] - sums[0]) * 0.05, lo = Math.min(sums[0], mine) - pad, hi = Math.max(sums[sums.length - 1], mine) + pad, n = 60, ct = new Float64Array(n), x = (v: number) => X0 + ((v - lo) / (hi - lo)) * (X1 - X0)
  for (const v of sums) ct[Math.min(n - 1, Math.floor(((v - lo) / (hi - lo)) * n))]++
  const mx = Math.max(...ct), bw = (X1 - X0) / n, base = Y1 - 50
  return { ...o, draw: (c, k) => {
    for (let i = 0; i < n; i++) { const p = part(k, 0.06 + (i / n) * 0.3, 0.2 + (i / n) * 0.3), bh = (ct[i] / mx) * (base - Y0 - 90) * p; if (bh <= 0) continue; c.fillStyle = X0 + (i + 0.5) * bw < x(mine) && k > 0.55 ? C.model : '#3A4B63'; c.beginPath(); c.roundRect(X0 + i * bw + 1.5, base - bh, bw - 3, bh, [5, 5, 0, 0]); c.fill() }
    c.fillStyle = C.line; c.fillRect(X0, base, X1 - X0, 2); c.font = `500 32px ${FONT}`; c.fillStyle = C.fg3; c.textAlign = 'left'; c.fillText(spc(lo, 0), X0, Y1); c.textAlign = 'right'; c.fillText(spc(hi, 0), X1, Y1)
    c.font = `600 36px ${FONT}`; c.fillStyle = C.fg2; c.textAlign = 'left'; c.fillText('1 000 случайных трейдеров', X0, Y0 - 24)
    const q = part(k, 0.52, 0.66); if (q > 0) { const X = x(mine); c.globalAlpha = q; c.fillStyle = C.fg; c.fillRect(X - 3, base - (base - Y0 - 50) * q, 6, (base - Y0 - 50) * q); c.font = `700 40px ${FONT}`; const t = `модель ${spc(mine, 0)}`, tw = c.measureText(t).width + 44, tx = Math.max(X0, Math.min(X1 - tw, X - tw / 2)); c.beginPath(); c.roundRect(tx, Y0 - 6, tw, 64, 16); c.fill(); c.fillStyle = C.bg; c.textAlign = 'left'; c.fillText(t, tx + 22, Y0 + 40); c.globalAlpha = 1 }
  } }
}
