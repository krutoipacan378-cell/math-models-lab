/**
 * Симулятор путей цены и базовые модели прогноза. Без DOM и без Vite: этот же файл исполняют браузер (воркер),
 * журнал прогнозов и бэктест (Node). Поэтому только стираемые типы и относительные импорты с расширением .ts.
 *
 * Доходности логарифмические. Модель видит только прошлое: массив r кончается последней ЗАКРЫТОЙ свечой.
 * Результат симуляции: paths[i*H + h] = ln(S_{h+1}/S_0) для пути i.
 */
import { makeRng } from '../lib/rng.ts'

export type ModelId = 'rw' | 'garch' | 'boot' | 'ergo' | 'ai'
export type Garch = { mu: number; omega: number; alpha: number; beta: number; nu: number; n: number }
export type Mode = { kind: 'crypto' | 'daily'; step: number; ctx: number; horizons: number[]; def: number; vol: number; taker: number; maker: number }

/** Два режима: монеты на 5-минутных свечах, остальное на торговых днях. */
export const CRYPTO: Mode = { kind: 'crypto', step: 300, ctx: 96, horizons: [24], def: 24, vol: 12, taker: 0.0005, maker: 0.0002 }
export const DAILY: Mode = { kind: 'daily', step: 86400, ctx: 250, horizons: [1, 5, 20], def: 5, vol: 20, taker: 0.0005, maker: 0.0005 }

export const logReturns = (c: ArrayLike<number>) => { const r = new Float64Array(Math.max(0, c.length - 1)); for (let i = 1; i < c.length; i++) r[i - 1] = Math.log(c[i] / c[i - 1]); return r }
/** Среднеквадратичная доходность за последние n шагов: σ̂. */
export function rms(r: ArrayLike<number>, n: number, end = r.length) { let s = 0, k = 0; for (let i = Math.max(0, end - n); i < end; i++) { s += r[i] * r[i]; k++ } return Math.sqrt(s / Math.max(1, k)) }

/* ───────── GARCH(1,1) с хвостами Стьюдента ───────── */
const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]
export function lgamma(x: number) { let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const g of LG) s += g / ++y; return -t + Math.log((2.5066282746310005 * s) / x) }

/** Минус логарифм правдоподобия на шаг. Стартовая дисперсия: выборочная. */
export function garchNll(r: ArrayLike<number>, g: Garch) {
  const n = r.length, { mu, omega, alpha, beta, nu } = g
  let v = omega / Math.max(1e-9, 1 - alpha - beta), s = 0
  const k = lgamma((nu + 1) / 2) - lgamma(nu / 2) - 0.5 * Math.log(Math.PI * (nu - 2)), half = (nu + 1) / 2
  for (let i = 0; i < n; i++) { const e = r[i] - mu; s += k - 0.5 * Math.log(v) - half * Math.log(1 + (e * e) / (v * (nu - 2))); v = omega + alpha * e * e + beta * v }
  return -s / n
}
function nelderMead(f: (x: number[]) => number, x0: number[], step: number[], iters = 160) {
  const n = x0.length; const P = [x0, ...step.map((d, i) => x0.map((v, j) => (i === j ? v + d : v)))].map((x) => ({ x, y: f(x) }))
  for (let k = 0; k < iters; k++) {
    P.sort((a, b) => a.y - b.y)
    if (Math.abs(P[n].y - P[0].y) < 1e-8) break
    const c = x0.map((_, j) => P.slice(0, n).reduce((s, p) => s + p.x[j], 0) / n), at = (t: number) => { const x = c.map((v, j) => v + t * (P[n].x[j] - v)); return { x, y: f(x) } }
    const a = at(-1)
    if (a.y < P[0].y) { const e = at(-2); P[n] = e.y < a.y ? e : a } else if (a.y < P[n - 1].y) P[n] = a
    else { const q = a.y < P[n].y ? at(-0.5) : at(0.5); if (q.y < Math.min(a.y, P[n].y)) P[n] = q; else for (let i = 1; i <= n; i++) { const x = P[i].x.map((v, j) => (v + P[0].x[j]) / 2); P[i] = { x, y: f(x) } } }
  }
  P.sort((a, b) => a.y - b.y); return P[0].x
}
const sg = (x: number) => 1 / (1 + Math.exp(-x))
/** Подбор параметров максимумом правдоподобия; долгосрочная дисперсия равна выборочной. drift: брать ли среднюю доходность. */
export function fitGarch(r: ArrayLike<number>, drift = false): Garch {
  const n = r.length; let m = 0, v = 0
  for (let i = 0; i < n; i++) m += r[i] / n
  const mu = drift ? m : 0
  for (let i = 0; i < n; i++) v += (r[i] - mu) ** 2 / n
  const mk = (x: number[]): Garch => { const per = 0.9995 * sg(x[0]), al = per * sg(x[1]), nu = 2.1 + Math.exp(Math.min(x[2], 5)); return { mu, omega: v * (1 - per), alpha: al, beta: per - al, nu, n } }
  return mk(nelderMead((x) => garchNll(r, mk(x)), [3.5, -2.2, 1], [1, 0.7, 0.7]))
}
/** Дисперсия следующего шага по прошлому (фильтр). */
export function garchVar(r: ArrayLike<number>, g: Garch) { let v = rms(r, r.length) ** 2 || g.omega / (1 - g.alpha - g.beta); for (let i = 0; i < r.length; i++) v = g.omega + g.alpha * (r[i] - g.mu) ** 2 + g.beta * v; return v }

/* ───────── Симуляция ───────── */
export type SimArgs = { model: Exclude<ModelId, 'ergo' | 'ai'>; r: Float64Array; H: number; N: number; seed: number; volWin: number; garch?: Garch; mu?: number }
const LAMBDA = 0.94, BLOCK = 6

export function simulate({ model, r, H, N, seed, volWin, garch, mu = 0 }: SimArgs): Float32Array {
  const out = new Float32Array(N * H), rng = makeRng(seed)
  if (model === 'rw') {
    const s = rms(r, volWin)
    for (let i = 0; i < N; i++) { let x = 0; for (let h = 0; h < H; h++) { x += s * rng.normal(); out[i * H + h] = x } }
  } else if (model === 'garch') {
    const g = garch!, v0 = garchVar(r, g), nu = g.nu, sc = Math.sqrt((nu - 2) / nu)
    for (let i = 0; i < N; i++) {
      let x = 0, v = v0
      for (let h = 0; h < H; h++) {
        // точный генератор Стьюдента (Bailey, 1994), приведённый к единичной дисперсии
        const t = Math.sqrt(nu * (Math.pow(rng() || 1e-12, -2 / nu) - 1)) * Math.cos(2 * Math.PI * rng()), e = Math.sqrt(v) * sc * t
        x += g.mu + e; out[i * H + h] = x; v = g.omega + g.alpha * e * e + g.beta * v
      }
    }
  } else {
    // блоки реальных доходностей подряд; каждая поделена на волатильность своего времени и умножена на нынешнюю
    const n = r.length, z = new Float64Array(n); let v = rms(r, Math.min(n, 50), Math.min(n, 50)) ** 2
    for (let i = 0; i < n; i++) { z[i] = (r[i] - mu) / Math.sqrt(v || 1e-12); v = LAMBDA * v + (1 - LAMBDA) * (r[i] - mu) ** 2 }
    const w = Math.min(50, n >> 1), m = n - w; let mean = 0, sd = 0
    for (let i = w; i < n; i++) mean += z[i] / m
    for (let i = w; i < n; i++) sd += (z[i] - mean) ** 2 / m
    const s = Math.sqrt(v) / Math.sqrt(sd || 1)
    for (let i = 0; i < N; i++) { let x = 0, j = 0; for (let h = 0; h < H; h++) { if (h % BLOCK === 0) j = w + Math.floor(rng() * m); x += mu + s * (z[j] - mean); if (++j >= n) j = w; out[i * H + h] = x } }
  }
  return out
}

/* ───────── Что следует из путей ───────── */
export const QS = [0.025, 0.1, 0.25, 0.5, 0.75, 0.9, 0.975]
export type Summary = { N: number; H: number; up: number; pUp: number; q: number[]; mean: number; se: number }
export const terminal = (p: Float32Array, H: number) => { const n = p.length / H, t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = p[i * H + H - 1]; return t }
export const quant = (s: ArrayLike<number>, q: number) => { const x = q * (s.length - 1), i = Math.floor(x); return s[i] + (x - i) * ((s[i + 1] ?? s[i]) - s[i]) }
export function summarize(p: Float32Array, H: number): Summary {
  const t = terminal(p, H).sort(), N = t.length; let up = 0, m = 0
  for (let i = 0; i < N; i++) { if (t[i] > 0) up++; m += Math.expm1(t[i]) / N }
  const pUp = up / N
  return { N, H, up, pUp, q: QS.map((q) => quant(t, q)), mean: m, se: Math.sqrt((pUp * (1 - pUp)) / N) }
}

export type Race = { stop: number; take: number; none: number; ev: number; avgNone: number }
/** Шанс, что внутри шага цена успела задеть уровень b, хотя оба конца (x → y) его не достигли: броуновский мост с волатильностью v. */
const bridge = (x: number, y: number, b: number, v: number) => Math.exp((-2 * (b - x) * (b - y)) / (v * v))
/**
 * Что сработает первым. side 1 лонг, −1 шорт; stop и take: доли цены (> 0). fee: комиссия за обе стороны. vol: σ каждого шага.
 * Касания внутри шага учтены мостом. Стоп при разрыве исполняется по цене пути (хуже уровня), тейк ровно по уровню. Если шаг задел оба, засчитан стоп.
 */
export function race(p: Float32Array, H: number, side: 1 | -1, stop: number, take: number, fee: number, vol?: ArrayLike<number>): Race {
  const N = p.length / H, rng = makeRng(77), ls = side * Math.log1p(-side * stop), lt = side * Math.log1p(side * take); let S = 0, T = 0, sum = 0, none = 0
  for (let i = 0; i < N; i++) {
    let res = NaN, x = 0
    for (let h = 0; h < H; h++) {
      const y = side * p[i * H + h], v = vol ? vol[h] : 0
      if (y <= ls) { S++; res = side * Math.expm1(side * y); break }
      if (v && rng() < bridge(x, y, ls, v)) { S++; res = -stop; break }
      if (y >= lt || (v && rng() < bridge(x, y, lt, v))) { T++; res = take; break }
      x = y
    }
    if (res !== res) { res = side * Math.expm1(p[i * H + H - 1]); none += res }
    sum += res
  }
  const K = N - S - T
  return { stop: S / N, take: T / N, none: K / N, ev: sum / N - fee, avgNone: K ? none / K : 0 }
}
/** Сколько путей хотя бы раз дошли до уровня lvl = ln(цель/S₀). */
export function touch(p: Float32Array, H: number, lvl: number, vol?: ArrayLike<number>) {
  const N = p.length / H, rng = makeRng(78), sg1 = lvl >= 0 ? 1 : -1, L = Math.abs(lvl); let k = 0
  for (let i = 0; i < N; i++) { let x = 0; for (let h = 0; h < H; h++) { const y = sg1 * p[i * H + h], v = vol ? vol[h] : 0; if (y >= L || (v && rng() < bridge(x, y, L, v))) { k++; break } x = y } }
  return k
}

/** Плотность путей на пиксельной сетке W×R (строка 0 сверху). Каждый путь даёт клетке не больше 1 за столбец. */
export function raster(p: Float32Array, H: number, W: number, R: number, y0: number, y1: number): Float32Array {
  const d = new Float32Array(W * R), N = p.length / H, k = (R - 1) / (y1 - y0), top = y1 * k
  const at = new Int32Array(W), fr = new Float32Array(W)
  for (let x = 0; x < W; x++) { const u = ((x + 1) / W) * H; at[x] = Math.min(H - 1, Math.floor(u - 1e-9)); fr[x] = u - at[x] }
  for (let i = 0; i < N; i++) {
    const o = i * H; let prev = top
    for (let x = 0; x < W; x++) {
      const h = at[x], a = h ? p[o + h - 1] : 0, y = top - (a + (p[o + h] - a) * fr[x]) * k
      let lo = Math.round(Math.min(prev, y)), hi = Math.round(Math.max(prev, y)); prev = y
      if (hi < 0 || lo >= R) continue
      lo = Math.max(0, lo); hi = Math.min(R - 1, hi); const w = 1 / (hi - lo + 1)
      for (let yy = lo; yy <= hi; yy++) d[yy * W + x] += w
    }
  }
  return d
}
/** Вероятность клетки время × цена: доля путей в ней на конец шага. */
export function cells(p: Float32Array, H: number, cols: number, rows: number, y0: number, y1: number): Float32Array {
  const g = new Float32Array(cols * rows), N = p.length / H
  for (let c = 0; c < cols; c++) { const h = Math.round(((c + 1) / cols) * H) - 1; for (let i = 0; i < N; i++) { const r = Math.floor(((y1 - p[i * H + h]) / (y1 - y0)) * rows); if (r >= 0 && r < rows) g[r * cols + c] += 1 / N } }
  return g
}

/** σ одного шага вперёд: разброс приращений по всем путям. */
export function stepVol(p: Float32Array, H: number) { const N = p.length / H, v = new Float32Array(H); for (let i = 0; i < N; i++) for (let h = 0; h < H; h++) { const d = p[i * H + h] - (h ? p[i * H + h - 1] : 0); v[h] += (d * d) / N } return v.map(Math.sqrt) }

/* ───────── Оценки прогноза против факта ───────── */
/** Логарифм плотности факта x: ядерная оценка по путям + 1 % широкого хвоста, чтобы выброс не давал −∞. Одна формула для всех моделей. */
export function logScore(t: Float32Array, x: number): number {
  const n = t.length; let m = 0, v = 0
  for (let i = 0; i < n; i++) m += t[i] / n
  for (let i = 0; i < n; i++) v += (t[i] - m) ** 2 / n
  const s = Float32Array.from(t).sort(), iqr = (quant(s, 0.75) - quant(s, 0.25)) / 1.349, sd = Math.sqrt(v) || 1e-9, bw = 0.9 * Math.min(sd, iqr || sd) * Math.pow(n, -0.2)
  let k = 0
  for (let i = 0; i < n; i++) { const u = (x - t[i]) / bw; if (u < 6 && u > -6) k += Math.exp(-0.5 * u * u) }
  const w = 3 * sd, z = (x - m) / w, tail = 0.36755 / (w * (1 + (z * z) / 3) ** 2)
  return Math.log((0.99 * k * 0.3989423) / (n * bw) + 0.01 * tail)
}
export function crps(t: Float32Array, x: number) { const s = Float32Array.from(t).sort(), n = s.length; let a = 0, b = 0; for (let i = 0; i < n; i++) { a += Math.abs(s[i] - x); b += (2 * i - n + 1) * s[i] } return a / n - b / (n * n) }
