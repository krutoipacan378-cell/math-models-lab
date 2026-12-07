/**
 * Технический анализ и метрики риска на реальных ценах.
 * Все функции чистые: массив цен → массив индикатора той же длины (NaN, пока окна не хватает).
 */
import type { Series } from './marketData'
import { exKurtosis, mean, quantile, skewness, std } from './stats'

export const TD = 252
const nanArr = (n: number) => new Array<number>(n).fill(NaN)

export function sma(c: number[], n: number) {
  const out = nanArr(c.length); let s = 0
  for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) out[i] = s / n }
  return out
}
export function ema(c: number[], n: number) {
  const out = nanArr(c.length), k = 2 / (n + 1)
  if (c.length < n) return out
  let e = mean(c.slice(0, n)); out[n - 1] = e
  for (let i = n; i < c.length; i++) { e = c[i] * k + e * (1 - k); out[i] = e }
  return out
}
/** RSI Уайлдера. */
export function rsi(c: number[], n = 14) {
  const out = nanArr(c.length)
  if (c.length <= n) return out
  let g = 0, l = 0
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d }
  g /= n; l /= n; out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l)
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1]
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l)
  }
  return out
}
export function macd(c: number[], fast = 12, slow = 26, sig = 9) {
  const ef = ema(c, fast), es = ema(c, slow), line = c.map((_, i) => ef[i] - es[i])
  const start = line.findIndex((v) => Number.isFinite(v)), signal = nanArr(c.length)
  if (start >= 0) { const s = ema(line.slice(start), sig); s.forEach((v, i) => { signal[start + i] = v }) }
  return { line, signal, hist: line.map((v, i) => v - signal[i]) }
}
export function bollinger(c: number[], n = 20, k = 2) {
  const mid = sma(c, n), up = nanArr(c.length), lo = nanArr(c.length)
  for (let i = n - 1; i < c.length; i++) { const sd = std(c.slice(i - n + 1, i + 1), false); up[i] = mid[i] + k * sd; lo[i] = mid[i] - k * sd }
  return { mid, up, lo }
}
/** ATR Уайлдера (для рядов только с ценами закрытия — по |ΔC|). */
export function atr(h: number[], l: number[], c: number[], n = 14) {
  const tr = c.map((_, i) => (i === 0 ? h[0] - l[0] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))))
  const out = nanArr(c.length)
  if (c.length <= n) return out
  let a = mean(tr.slice(1, n + 1)); out[n] = a
  for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a }
  return out
}
/** Пересечения быстрой и медленной средней: golden (быстрая снизу вверх) / death (сверху вниз). */
export function crosses(fast: number[], slow: number[]) {
  const out: { i: number; type: 'golden' | 'death' }[] = []
  for (let i = 1; i < fast.length; i++) {
    if (![fast[i], slow[i], fast[i - 1], slow[i - 1]].every(Number.isFinite)) continue
    if (fast[i - 1] <= slow[i - 1] && fast[i] > slow[i]) out.push({ i, type: 'golden' })
    if (fast[i - 1] >= slow[i - 1] && fast[i] < slow[i]) out.push({ i, type: 'death' })
  }
  return out
}
/**
 * Уровни поддержки/сопротивления по локальным экстремумам за последний год:
 * точка — экстремум, если она max/min в окне ±w дней; близкие (в пределах tol) объединяются, сила = число касаний.
 */
export function levels(s: Series, lookback = 252, w = 8, tol = 0.025) {
  const n = s.c.length, from = Math.max(w, n - lookback), piv: { p: number; i: number }[] = []
  for (let i = from; i < n - w; i++) {
    let isH = true, isL = true
    for (let k = i - w; k <= i + w; k++) { if (s.h[k] > s.h[i]) isH = false; if (s.l[k] < s.l[i]) isL = false }
    if (isH) piv.push({ p: s.h[i], i }); if (isL) piv.push({ p: s.l[i], i })
  }
  piv.sort((a, b) => a.p - b.p)
  const cl: { p: number; touches: number; last: number }[] = []
  for (const x of piv) {
    const c = cl[cl.length - 1]
    if (c && x.p / c.p - 1 < tol) { c.p = (c.p * c.touches + x.p) / (c.touches + 1); c.touches++; c.last = Math.max(c.last, x.i) } else cl.push({ p: x.p, touches: 1, last: x.i })
  }
  const px = s.c[n - 1]
  const support = cl.filter((c) => c.p < px).sort((a, b) => b.p - a.p).slice(0, 3)
  const resistance = cl.filter((c) => c.p >= px).sort((a, b) => a.p - b.p).slice(0, 3)
  return { support, resistance }
}
/** Индекс последнего торгового дня не позже даты (строки YYYY-MM-DD сравниваются лексикографически). */
export function idxOnOrBefore(t: string[], d: string) {
  let lo = 0, hi = t.length - 1, ans = -1
  while (lo <= hi) { const m = (lo + hi) >> 1; if (t[m] <= d) { ans = m; lo = m + 1 } else hi = m - 1 }
  return ans
}
export const shiftDate = (d: string, days: number, months = 0, years = 0) => {
  const x = new Date(d + 'T12:00:00Z'); x.setUTCFullYear(x.getUTCFullYear() + years, x.getUTCMonth() + months, x.getUTCDate() + days); return x.toISOString().slice(0, 10)
}
export type PeriodKey = '1D' | '1W' | '1M' | '3M' | 'YTD' | '1Y' | '3Y'
export const PERIODS: PeriodKey[] = ['1D', '1W', '1M', '3M', 'YTD', '1Y', '3Y']
export function startIndex(t: string[], k: PeriodKey) {
  const last = t[t.length - 1]
  const d = k === '1D' ? null : k === '1W' ? shiftDate(last, -7) : k === '1M' ? shiftDate(last, 0, -1) : k === '3M' ? shiftDate(last, 0, -3)
    : k === 'YTD' ? `${Number(last.slice(0, 4)) - 1}-12-31` : k === '1Y' ? shiftDate(last, 0, 0, -1) : shiftDate(last, 0, 0, -3)
  if (d === null) return t.length - 2
  const i = idxOnOrBefore(t, d)
  return i < 0 || (k === '3Y' && t[0] > shiftDate(last, 7, 0, -3)) ? -1 : i
}
export function periodReturns(s: Series) {
  const n = s.c.length, out = {} as Record<PeriodKey, number>
  for (const k of PERIODS) { const i = startIndex(s.t, k); out[k] = i >= 0 && i < n - 1 ? s.c[n - 1] / s.c[i] - 1 : NaN }
  return out
}
export function range52(s: Series) {
  const i = startIndex(s.t, '1Y'), from = i < 0 ? 0 : i
  const hi = Math.max(...s.h.slice(from)), lo = Math.min(...s.l.slice(from)), px = s.c[s.c.length - 1]
  return { hi, lo, fromHi: px / hi - 1, fromLo: px / lo - 1 }
}

/** Дневные лог-доходности актива и бенчмарка по общим датам (для акций у крипты-бенчмарка пропуски выходных учитываются). */
export function alignedReturns(a: Series, b: Series | null, fromDate?: string) {
  const bi = b ? new Map(b.t.map((d, i) => [d, i])) : null
  const r: number[] = [], m: number[] = [], t: string[] = []
  let prevA = -1, prevB = -1
  for (let i = 0; i < a.t.length; i++) {
    if (fromDate && a.t[i] < fromDate) continue
    const j = bi ? bi.get(a.t[i]) : i
    if (j === undefined) continue
    if (prevA >= 0) { r.push(Math.log(a.c[i] / a.c[prevA])); m.push(b ? Math.log(b.c[j] / b.c[prevB]) : 0); t.push(a.t[i]) }
    prevA = i; prevB = j
  }
  return { r, m, t }
}
/** Число торговых дней в году для ряда: крипта торгуется 365 дней, акции ~252. */
export const periodsPerYear = (s: Series) => {
  const n = Math.min(s.t.length - 1, 400), d0 = new Date(s.t[s.t.length - 1 - n]), d1 = new Date(s.t[s.t.length - 1])
  return Math.round((n / ((+d1 - +d0) / 86400000)) * 365.25)
}
/** Метрики риска/доходности по реальным лог-доходностям. ppy — торговых дней в году. */
export function riskMetrics(r: number[], m: number[] | null, rf: number, ppy = TD) {
  const n = r.length, mu = mean(r), sd = std(r)
  let eq = 1, peak = 1, mdd = 0, mddEnd = 0, mddStart = 0, peakI = 0
  r.forEach((x, i) => { eq *= Math.exp(x); if (eq > peak) { peak = eq; peakI = i + 1 } const dd = eq / peak - 1; if (dd < mdd) { mdd = dd; mddEnd = i + 1; mddStart = peakI } })
  const years = n / ppy, cagr = Math.pow(eq, 1 / years) - 1, vol = sd * Math.sqrt(ppy)
  const arith = mu * ppy + (sd * sd * ppy) / 2 // арифметическая годовая доходность (для Sharpe)
  const down = Math.sqrt(mean(r.map((x) => Math.min(0, x - rf / ppy) ** 2))) * Math.sqrt(ppy)
  const sorted = r.slice().sort((x, y) => x - y)
  const var95 = -quantile(sorted, 0.05), var99 = -quantile(sorted, 0.01)
  const cvar95 = -mean(sorted.slice(0, Math.max(1, Math.floor(n * 0.05))))
  let beta = NaN, corr = NaN, alpha = NaN
  if (m && m.some((x) => x !== 0)) {
    const mm = mean(m), cov = mean(r.map((x, i) => (x - mu) * (m[i] - mm))), sm = std(m, false)
    beta = cov / (sm * sm); corr = cov / (std(r, false) * sm); alpha = (mu - beta * mm) * ppy - rf * (1 - beta)
  }
  return { n, years, total: eq - 1, cagr, vol, sharpe: (arith - rf) / vol, sortino: (arith - rf) / down, mdd, mddStart, mddEnd, calmar: cagr / Math.abs(mdd || 1), beta, alpha, corr, var95, var99, cvar95, skew: skewness(r), kurt: exKurtosis(r) }
}

/* ---------- дополнительные индикаторы ---------- */
const hiLo = (h: number[], l: number[], i: number, n: number) => { let H = -Infinity, L = Infinity; for (let k = i - n + 1; k <= i; k++) { H = Math.max(H, h[k]); L = Math.min(L, l[k]) } return [H, L] }
/** Стохастик %K(n) со сглаживанием и %D. */
export function stochastic(h: number[], l: number[], c: number[], n = 14, smoothK = 3, d = 3) {
  const raw = nanArr(c.length)
  for (let i = n - 1; i < c.length; i++) { const [H, L] = hiLo(h, l, i, n); raw[i] = H > L ? ((c[i] - L) / (H - L)) * 100 : 50 }
  const k = smaNaN(raw, smoothK), dd = smaNaN(k, d)
  return { k, d: dd }
}
function smaNaN(a: number[], n: number) {
  const out = nanArr(a.length)
  for (let i = n - 1; i < a.length; i++) { let s = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { if (!Number.isFinite(a[j])) { ok = false; break } s += a[j] } if (ok) out[i] = s / n }
  return out
}
export function williamsR(h: number[], l: number[], c: number[], n = 14) {
  const out = nanArr(c.length)
  for (let i = n - 1; i < c.length; i++) { const [H, L] = hiLo(h, l, i, n); out[i] = H > L ? ((H - c[i]) / (H - L)) * -100 : -50 }
  return out
}
export function cci(h: number[], l: number[], c: number[], n = 20) {
  const tp = c.map((x, i) => (h[i] + l[i] + x) / 3), m = sma(tp, n), out = nanArr(c.length)
  for (let i = n - 1; i < c.length; i++) { let md = 0; for (let j = i - n + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]); md /= n; out[i] = md > 0 ? (tp[i] - m[i]) / (0.015 * md) : 0 }
  return out
}
/** ADX и направленные индикаторы +DI / −DI (Уайлдер). */
export function adx(h: number[], l: number[], c: number[], n = 14) {
  const N = c.length, pdi = nanArr(N), mdi = nanArr(N), out = nanArr(N)
  if (N < 2 * n + 1) return { adx: out, pdi, mdi }
  let tr = 0, pdm = 0, mdm = 0
  const dx: number[] = nanArr(N)
  for (let i = 1; i < N; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i]
    const p = up > dn && up > 0 ? up : 0, m = dn > up && dn > 0 ? dn : 0
    const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))
    if (i <= n) { tr += t; pdm += p; mdm += m } else { tr = tr - tr / n + t; pdm = pdm - pdm / n + p; mdm = mdm - mdm / n + m }
    if (i >= n && tr > 0) { pdi[i] = (100 * pdm) / tr; mdi[i] = (100 * mdm) / tr; const s = pdi[i] + mdi[i]; dx[i] = s > 0 ? (100 * Math.abs(pdi[i] - mdi[i])) / s : 0 }
  }
  let a = 0
  for (let i = n; i < 2 * n; i++) a += dx[i]
  a /= n; out[2 * n - 1] = a
  for (let i = 2 * n; i < N; i++) { a = (a * (n - 1) + dx[i]) / n; out[i] = a }
  return { adx: out, pdi, mdi }
}
/** On-Balance Volume. */
export function obv(c: number[], v: number[]) {
  const out = new Array<number>(c.length).fill(0)
  for (let i = 1; i < c.length; i++) out[i] = out[i - 1] + (c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0)
  return out
}
/** Money Flow Index (RSI, взвешенный объёмом). */
export function mfi(h: number[], l: number[], c: number[], v: number[], n = 14) {
  const tp = c.map((x, i) => (h[i] + l[i] + x) / 3), out = nanArr(c.length)
  for (let i = n; i < c.length; i++) {
    let pos = 0, neg = 0
    for (let j = i - n + 1; j <= i; j++) { const f = tp[j] * v[j]; if (tp[j] > tp[j - 1]) pos += f; else if (tp[j] < tp[j - 1]) neg += f }
    out[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg)
  }
  return out
}
export const roc = (c: number[], n: number) => c.map((x, i) => (i >= n ? x / c[i - n] - 1 : NaN))
