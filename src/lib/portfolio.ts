/**
 * Портфельная математика на реальных ценах: выравнивание по календарю биржи США, ковариация,
 * оптимизаторы (равные веса, обратная волатильность, минимум дисперсии, паритет риска, максимум Sharpe),
 * динамические стратегии (ротация по моментуму, дивидендный портфель) и walk-forward бэктест
 * с ежемесячной ребалансировкой — веса считаются только по прошлым данным.
 */
import type { Series } from './marketData'
import { idxOnOrBefore, shiftDate } from './ta'
import { mean, quantile, std } from './stats'
import { trailingYield, hasDivs } from './strategies'

export type Aligned = { ids: string[]; dates: string[]; px: number[][]; R: number[][] }

/** Цены активов на торговые даты биржи США (крипта — закрытие на ту же дату). */
export function align(ids: string[], data: Record<string, Series>, cal: Series, years: number): Aligned {
  const end = ids.map((id) => data[id].last).concat(cal.last).sort()[0]
  let start = shiftDate(end, 0, 0, -years)
  const late = ids.map((id) => data[id].t[0]).filter((d) => d > start)
  if (late.length) start = late.sort().pop()!
  const dates = cal.t.filter((d) => d >= start && d <= end)
  const px = ids.map((id) => { const s = data[id]; return dates.map((d) => { const i = idxOnOrBefore(s.t, d); return i < 0 ? NaN : s.c[i] }) })
  const R = px.map((a) => a.slice(1).map((v, k) => v / a[k] - 1))
  return { ids, dates, px, R }
}

export function covMatrix(R: number[][], from = 0, to = R[0]?.length ?? 0, ann = 252) {
  const n = R.length, T = to - from, mu = R.map((r) => { let s = 0; for (let k = from; k < to; k++) s += r[k]; return s / T })
  const C = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    let c = 0; for (let k = from; k < to; k++) c += (R[i][k] - mu[i]) * (R[j][k] - mu[j])
    C[i][j] = C[j][i] = (c / (T - 1)) * ann
  }
  return { C, mu: mu.map((m) => m * ann) }
}
const mv = (C: number[][], w: number[]) => C.map((row) => row.reduce((a, v, j) => a + v * w[j], 0))
export const pVar = (C: number[][], w: number[]) => { const s = mv(C, w); return w.reduce((a, x, i) => a + x * s[i], 0) }
export function riskContrib(C: number[][], w: number[]) { const s = mv(C, w), v = pVar(C, w); return w.map((x, i) => (v > 0 ? (x * s[i]) / v : 0)) }

/** Проекция на симплекс с ограничением сверху: 0 ≤ w ≤ cap, Σw = 1. */
function project(v: number[], cap: number) {
  const n = v.length, c = Math.max(cap, 1 / n + 1e-9)
  let lo = Math.min(...v) - c, hi = Math.max(...v)
  for (let it = 0; it < 60; it++) { const t = (lo + hi) / 2, s = v.reduce((a, x) => a + Math.min(c, Math.max(0, x - t)), 0); if (s > 1) lo = t; else hi = t }
  const t = (lo + hi) / 2
  return v.map((x) => Math.min(c, Math.max(0, x - t)))
}
export const equalW = (n: number) => new Array(n).fill(1 / n)
export function invVolW(C: number[][]) { const iv = C.map((r, i) => 1 / Math.sqrt(Math.max(r[i], 1e-12))); const s = iv.reduce((a, b) => a + b, 0); return iv.map((x) => x / s) }
export function minVarW(C: number[][], cap = 1) {
  let w = invVolW(C); const scale = Math.max(...C.map((r, i) => r[i]))
  for (let it = 0; it < 400; it++) { const g = mv(C, w); w = project(w.map((x, i) => x - (0.5 / scale) * g[i]), cap) }
  return w
}
export function riskParityW(C: number[][]) {
  let w = invVolW(C)
  for (let it = 0; it < 200; it++) {
    const rc = riskContrib(C, w), n = w.length
    w = w.map((x, i) => x * Math.pow(1 / n / Math.max(rc[i], 1e-9), 0.5)); const s = w.reduce((a, b) => a + b, 0); w = w.map((x) => x / s)
  }
  return w
}
/** Максимум Sharpe (касательный портфель) с ограничением доли; ожидаемая доходность сжата к средней (иначе оптимизатор «гонится» за шумом). */
export function maxSharpeW(C: number[][], mu: number[], rf: number, cap = 0.4, shrink = 0.5) {
  const m = mean(mu), muS = mu.map((x) => shrink * m + (1 - shrink) * x)
  const sh = (w: number[]) => (w.reduce((a, x, i) => a + x * muS[i], 0) - rf) / Math.sqrt(Math.max(pVar(C, w), 1e-12))
  let w = project(equalW(mu.length), cap), best = w, bs = sh(w)
  const scale = Math.max(...C.map((r, i) => r[i]))
  for (let it = 0; it < 600; it++) {
    const v = pVar(C, w), sd = Math.sqrt(v), ex = w.reduce((a, x, i) => a + x * muS[i], 0) - rf, s = mv(C, w)
    const g = w.map((_, i) => muS[i] / sd - (ex * s[i]) / (sd * v))
    w = project(w.map((x, i) => x + (0.3 / Math.sqrt(scale)) * g[i] * sd), cap)
    const val = sh(w); if (val > bs) { bs = val; best = w }
  }
  return best
}

export type Method = { key: string; label: string; note: string }
export const METHODS: Method[] = [
  { key: 'cur', label: 'Ваш портфель (веса постоянные)', note: 'Ваши текущие доли, ребалансировка раз в месяц.' },
  { key: 'eq', label: 'Равные веса', note: 'Каждому активу одинаковая доля.' },
  { key: 'iv', label: 'Обратная волатильность', note: 'Доля обратно пропорциональна волатильности за год.' },
  { key: 'mv', label: 'Минимальная дисперсия', note: 'Самый низкий риск портфеля по ковариации за год.' },
  { key: 'rp', label: 'Паритет риска', note: 'Каждый актив даёт одинаковый вклад в риск (как All Weather у Bridgewater).' },
  { key: 'ms', label: 'Максимум Sharpe', note: 'Лучшее соотношение доходность/риск по прошлому году (доходность сжата к средней, доля ≤ лимита).' },
  { key: 'mom', label: 'Ротация по моментуму (топ-3)', note: 'Каждый месяц — 3 актива с лучшей доходностью за 12−1 мес., только с положительным моментумом; остальное в деньгах.' },
  { key: 'div', label: 'Дивидендный (по доходности)', note: 'Только активы с дивидендами, доля пропорциональна дивидендной доходности за 12 мес.' },
]

/** Веса метода по окну [from, to) (без заглядывания в будущее). */
export function weightsFor(key: string, A: Aligned, from: number, to: number, cur: number[], rf: number, cap: number, yields: (number[] | null)[]) {
  const n = A.ids.length
  if (key === 'cur') return cur
  if (key === 'eq') return equalW(n)
  if (key === 'mom') {
    const sc = A.px.map((p) => (to - 21 > 0 && to - 252 >= 0 ? p[to - 21] / p[Math.max(0, to - 252)] - 1 : NaN))
    const top = sc.map((v, i) => [v, i] as const).filter(([v]) => Number.isFinite(v) && v > 0).sort((a, b) => b[0] - a[0]).slice(0, Math.min(3, n))
    const w = new Array(n).fill(0); for (const [, i] of top) w[i] = 1 / 3; return w // недобор — в деньгах
  }
  if (key === 'div') {
    const y = yields.map((yy) => (yy ? yy[to] ?? NaN : NaN)), s = y.reduce((a, v) => a + (Number.isFinite(v) && v > 0 ? v : 0), 0)
    return s > 0 ? y.map((v) => (Number.isFinite(v) && v > 0 ? v / s : 0)) : new Array(n).fill(0)
  }
  const { C, mu } = covMatrix(A.R, from, to)
  if (key === 'iv') return invVolW(C)
  if (key === 'mv') return minVarW(C, cap)
  if (key === 'rp') return riskParityW(C)
  if (key === 'ms') return maxSharpeW(C, mu, rf, cap)
  return equalW(n)
}

/** Доходность в годовых на массиве цен-дат A.dates (индексы цен = индексам дат). */
export function yieldsAligned(ids: string[], data: Record<string, Series>, dates: string[]) {
  return ids.map((id) => {
    const s = data[id]; if (!hasDivs(s)) return null
    const ty = trailingYield(s)
    return dates.map((d) => { const i = idxOnOrBefore(s.t, d); return i < 0 ? NaN : ty[i] })
  })
}

/** Walk-forward: веса пересчитываются в первый торговый день месяца по окну `lookback` дней, издержки — с оборота. */
export function backtest(key: string, A: Aligned, cur: number[], rf: number, cap: number, fee: number, yields: (number[] | null)[], lookback = 252, startAt = 252) {
  const T = A.R[0].length, n = A.ids.length
  let w = new Array(n).fill(0), eq = 1, cash = 1
  const curve: number[] = [], wHist: { k: number; w: number[] }[] = []
  for (let k = startAt; k < T; k++) {
    const newMonth = k === startAt || A.dates[k].slice(5, 7) !== A.dates[k - 1].slice(5, 7)
    if (newMonth) {
      const tw = weightsFor(key, A, Math.max(0, k - lookback), k, cur, rf, cap, yields)
      const turnover = tw.reduce((a, x, i) => a + Math.abs(x - w[i]), 0) + Math.abs((1 - tw.reduce((a, b) => a + b, 0)) - cash)
      eq *= 1 - (fee * turnover) / 2; w = tw.slice(); cash = 1 - w.reduce((a, b) => a + b, 0); wHist.push({ k, w: tw })
    }
    const r = w.reduce((a, x, i) => a + x * A.R[i][k], 0) + cash * (rf / 252)
    eq *= 1 + r; curve.push(eq)
    // дрейф весов внутри месяца
    const tot = w.reduce((a, x, i) => a + x * (1 + A.R[i][k]), 0) + cash * (1 + rf / 252)
    w = w.map((x, i) => (x * (1 + A.R[i][k])) / tot); cash = (cash * (1 + rf / 252)) / tot
  }
  return { curve, wHist, startAt }
}

export function curveStats(curve: number[], rf: number) {
  const eq = [1, ...curve], r = eq.slice(1).map((v, i) => v / eq[i] - 1)
  let peak = 1, mdd = 0
  for (const v of eq) { peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1) }
  const years = r.length / 252, total = eq[eq.length - 1] - 1, cagr = Math.pow(1 + total, 1 / years) - 1, vol = std(r) * Math.sqrt(252)
  const sorted = r.slice().sort((a, b) => a - b), var95 = -quantile(sorted, 0.05, true)
  return { total, cagr, vol, sharpe: vol > 0 ? (cagr - rf) / vol : NaN, mdd, var95, calmar: mdd < 0 ? cagr / -mdd : NaN }
}

/** Случайные портфели для облака «риск–доходность» (распределение Дирихле). */
export function randomPortfolios(C: number[][], mu: number[], k = 2500, seed = 7) {
  let s = seed >>> 0
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  const out: { vol: number; ret: number }[] = []
  for (let t = 0; t < k; t++) {
    const g = mu.map(() => Math.pow(-Math.log(Math.max(1e-12, rnd())), t % 3 === 0 ? 3 : 1)), sg = g.reduce((a, b) => a + b, 0), w = g.map((x) => x / sg)
    out.push({ vol: Math.sqrt(pVar(C, w)) * 100, ret: w.reduce((a, x, i) => a + x * mu[i], 0) * 100 })
  }
  return out
}
