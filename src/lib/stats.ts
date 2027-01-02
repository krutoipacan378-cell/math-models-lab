/** Descriptive statistics, distributions and special functions. */
export const sum = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s }
export const mean = (a: ArrayLike<number>) => (a.length ? sum(a) / a.length : NaN)
export function variance(a: ArrayLike<number>, sample = true) {
  const n = a.length; if (n < 2) return 0
  const m = mean(a); let s = 0
  for (let i = 0; i < n; i++) s += (a[i] - m) ** 2
  return s / (sample ? n - 1 : n)
}
export const std = (a: ArrayLike<number>, sample = true) => Math.sqrt(variance(a, sample))
/** Quantile with linear interpolation (type 7). */
export function quantile(a: ArrayLike<number>, q: number, sorted = false) {
  const s = sorted ? Array.from(a) : Array.from(a).sort((x, y) => x - y)
  if (!s.length) return NaN
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}
export const median = (a: ArrayLike<number>) => quantile(a, 0.5)

/** Running mean/variance accumulator (Welford). */
export class Welford {
  n = 0; m = 0; s = 0
  push(x: number) { this.n++; const d = x - this.m; this.m += d / this.n; this.s += d * (x - this.m) }
  get mean() { return this.m }
  get variance() { return this.n > 1 ? this.s / (this.n - 1) : 0 }
  get sd() { return Math.sqrt(this.variance) }
  /** 95% CI half width of the mean (normal approximation). */
  get ci95() { return this.n > 1 ? 1.959964 * this.sd / Math.sqrt(this.n) : Infinity }
}

/** 95% CI for a proportion (normal approx) */
export function propCI(successes: number, n: number) {
  const p = n ? successes / n : 0
  const h = n ? 1.959964 * Math.sqrt((p * (1 - p)) / n) : Infinity
  return { p, lo: p - h, hi: p + h, half: h }
}

export type Bin = { x0: number; x1: number; x: number; count: number; density: number }
export function histogram(data: ArrayLike<number>, bins = 30, range?: [number, number]): Bin[] {
  let lo = range ? range[0] : Infinity, hi = range ? range[1] : -Infinity
  if (!range) for (let i = 0; i < data.length; i++) { if (data[i] < lo) lo = data[i]; if (data[i] > hi) hi = data[i] }
  if (!isFinite(lo) || !isFinite(hi)) return []
  if (hi === lo) { hi = lo + 1; lo = lo - 1 }
  const w = (hi - lo) / bins
  const counts = new Array(bins).fill(0)
  let total = 0
  for (let i = 0; i < data.length; i++) {
    const v = data[i]
    if (v < lo || v > hi) continue
    counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++
    total++
  }
  return counts.map((c, i) => ({ x0: lo + i * w, x1: lo + (i + 1) * w, x: lo + (i + 0.5) * w, count: c, density: total ? c / (total * w) : 0 }))
}

// ---- Special functions ----
export function erf(x: number) {
  // Abramowitz–Stegun 7.1.26 refined via high-precision series for |x|<3
  const sign = x < 0 ? -1 : 1; x = Math.abs(x)
  if (x < 3) {
    let sum = x, term = x, x2 = x * x
    for (let n = 1; n < 100; n++) { term *= -x2 / n; const t = term / (2 * n + 1); sum += t; if (Math.abs(t) < 1e-16) break }
    return sign * (2 / Math.sqrt(Math.PI)) * sum
  }
  return sign * (1 - erfcLarge(x))
}
function erfcLarge(x: number) {
  // continued fraction
  let f = 0
  for (let n = 60; n >= 1; n--) f = n / 2 / (x + f)
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f)
}
export const normPdf = (x: number, mu = 0, s = 1) => Math.exp(-0.5 * ((x - mu) / s) ** 2) / (s * Math.sqrt(2 * Math.PI))
export const normCdf = (x: number, mu = 0, s = 1) => {
  const z = (x - mu) / (s * Math.SQRT2)
  return z < -3 ? 0.5 * erfcLarge(-z) : 0.5 * (1 + erf(z))
}
/** Inverse normal CDF (Acklam) */
export function normInv(p: number) {
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239]
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1]
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416]
  const pl = 0.02425
  let q, r
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  q = p - 0.5; r = q * q
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}

export function lgamma(x: number): number {
  const g = 7
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x)
  x -= 1
  let a = c[0]
  const t = x + g + 0.5
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i)
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a)
}
export const betaPdf = (x: number, a: number, b: number) => {
  if (x <= 0 || x >= 1) return 0
  return Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) + lgamma(a + b) - lgamma(a) - lgamma(b))
}
/** Regularized incomplete beta I_x(a,b) via continued fraction (Numerical Recipes). */
export function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0; if (x >= 1) return 1
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x))
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(x, a, b)) / a
  return 1 - (bt * betacf(1 - x, b, a)) / b
}
function betacf(x: number, a: number, b: number) {
  const MAXIT = 300, EPS = 3e-16, FPMIN = 1e-300
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap
  if (Math.abs(d) < FPMIN) d = FPMIN
  d = 1 / d; let h = d
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2))
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN
    d = 1 / d; h *= d * c
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2))
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN
    d = 1 / d
    const del = d * c; h *= del
    if (Math.abs(del - 1) < EPS) break
  }
  return h
}
export const betaInv = (p: number, a: number, b: number) => {
  let lo = 0, hi = 1
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (betaInc(m, a, b) < p) lo = m; else hi = m }
  return (lo + hi) / 2
}
/** Student t distribution */
export const tPdf = (t: number, df: number) => Math.exp(lgamma((df + 1) / 2) - lgamma(df / 2) - 0.5 * Math.log(df * Math.PI) - ((df + 1) / 2) * Math.log(1 + (t * t) / df))
export function tCdf(t: number, df: number) {
  const x = df / (df + t * t)
  const p = 0.5 * betaInc(x, df / 2, 0.5)
  return t >= 0 ? 1 - p : p
}
export function tInv(p: number, df: number) {
  let lo = -1e3, hi = 1e3
  for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (tCdf(m, df) < p) lo = m; else hi = m }
  return (lo + hi) / 2
}
/** Noncentral-t CDF approximation for power: uses normal approx of noncentral t (sufficient for visual). */
export function nctCdf(t: number, df: number, delta: number) {
  // Johnson–Kotz approximation
  const z = (t * (1 - 1 / (4 * df)) - delta) / Math.sqrt(1 + (t * t) / (2 * df))
  return normCdf(z)
}

export function linspace(a: number, b: number, n: number) {
  if (n <= 1) return [a]
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1))
}
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Ordinary least squares polynomial fit of degree d; returns coefficients c0..cd. */
export function polyfit(xs: number[], ys: number[], d: number): number[] | null {
  const n = d + 1
  const A: number[][] = Array.from({ length: n }, () => new Array(n).fill(0))
  const b = new Array(n).fill(0)
  // scale x for numerical stability
  for (let k = 0; k < xs.length; k++) {
    const pw = [1]; for (let i = 1; i < 2 * n; i++) pw.push(pw[i - 1] * xs[k])
    for (let i = 0; i < n; i++) { b[i] += pw[i] * ys[k]; for (let j = 0; j < n; j++) A[i][j] += pw[i + j] }
  }
  // Gaussian elimination
  const M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-14) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k] }
  }
  return M.map((r, i) => r[n] / r[i])
}
export const polyval = (c: number[], x: number) => c.reduceRight((acc, ci) => acc * x + ci, 0)

/** Плотность χ²(df) */
export const chi2Pdf = (x: number, df: number) => (x <= 0 ? 0 : Math.exp((df / 2 - 1) * Math.log(x) - x / 2 - (df / 2) * Math.LN2 - lgamma(df / 2)))
function chiGrid(df: number, n = 400) {
  // сетка по корню из x: при df = 1 плотность χ² в нуле бесконечна, а по корню конечна
  const h = Math.sqrt(df + 12 * Math.sqrt(2 * df) + 20) / n
  const xs: number[] = [], ws: number[] = []
  for (let i = 0; i <= n; i++) { const u = Math.max(1e-6, i * h), x = u * u; xs.push(x); ws.push(((i === 0 || i === n) ? 1 : i % 2 ? 4 : 2) * (h / 3) * 2 * u * chi2Pdf(x, df)) }
  return { xs, ws }
}
const gridCache = new Map<number, ReturnType<typeof chiGrid>>()
const getGrid = (df: number) => { let g = gridCache.get(df); if (!g) { g = chiGrid(df); gridCache.set(df, g) } return g }
/** Нецентральное t: плотность и функция выживания численным интегрированием по χ². */
export function nctPdf(t: number, df: number, delta: number) {
  const { xs, ws } = getGrid(df)
  let s = 0
  for (let i = 0; i < xs.length; i++) { const k = Math.sqrt(xs[i] / df); s += ws[i] * normPdf(t * k - delta) * k }
  return s
}
export function nctSf(t: number, df: number, delta: number) {
  const { xs, ws } = getGrid(df)
  let s = 0
  for (let i = 0; i < xs.length; i++) s += ws[i] * (1 - normCdf(t * Math.sqrt(xs[i] / df) - delta))
  return s
}
export function skewness(a: ArrayLike<number>) {
  const m = mean(a), n = a.length; let m2 = 0, m3 = 0
  for (let i = 0; i < n; i++) { const d = a[i] - m; m2 += d * d; m3 += d * d * d }
  m2 /= n; m3 /= n
  return m3 / Math.pow(m2, 1.5)
}
export function exKurtosis(a: ArrayLike<number>) {
  const m = mean(a), n = a.length; let m2 = 0, m4 = 0
  for (let i = 0; i < n; i++) { const d = a[i] - m; m2 += d * d; m4 += d ** 4 }
  m2 /= n; m4 /= n
  return m4 / (m2 * m2) - 3
}
