/**
 * Торговые стратегии и дивидендная аналитика на реальных ценах.
 * Сигнал считается по закрытию дня i (индикаторы используют только цены ≤ i) и исполняется по тому же закрытию
 * с проскальзыванием; комиссия — с оборота каждой сделки. Позиция — доля капитала от −1 (шорт) до +1 (лонг).
 */
import type { Series } from './marketData'
import { sma, ema, rsi, macd, bollinger } from './ta'
import { std } from './stats'

export type Trade = { side: number; inI: number; outI: number | null; inPx: number; outPx: number | null; ret: number | null }
export type SimResult = { equity: number[]; trades: Trade[]; w: number[] }

/** Общий симулятор с долей позиции: target(i, текущая сторона) → желаемая доля от −1 до 1. */
export function simulateW(c: number[], i0: number, target: (i: number, side: number) => number, fee: number, slip: number, capital: number, band = 0.25): SimResult {
  let cash = capital, units = 0
  const equity: number[] = [], trades: Trade[] = [], w: number[] = []
  for (let i = i0; i < c.length; i++) {
    const px = c[i], eq = cash + units * px, cw = eq > 0 ? (units * px) / eq : 0, side = Math.sign(units)
    const tw = Math.max(-1, Math.min(1, target(i, side)))
    const newSide = Math.sign(tw)
    if (Math.abs(tw - cw) > band || (newSide !== side) || (tw === 0 && units !== 0)) {
      const want = (tw * eq) / px, du = want - units
      if (Math.abs(du) * px > eq * 1e-6) {
        const ex = px * (1 + Math.sign(du) * slip)
        cash -= du * ex + Math.abs(du) * ex * fee
        if (newSide !== side) {
          const t = trades[trades.length - 1]
          if (t && t.outI === null) { t.outI = i; t.outPx = ex; t.ret = t.side * (ex / t.inPx - 1) - 2 * fee }
          if (newSide !== 0) trades.push({ side: newSide, inI: i, outI: null, inPx: ex, outPx: null, ret: null })
        }
        units = want
      }
    }
    equity.push(cash + units * px); w.push(eq > 0 ? (units * px) / (cash + units * px) : 0)
  }
  const t = trades[trades.length - 1]
  if (t && t.outI === null) t.ret = t.side * (c[c.length - 1] / t.inPx - 1) - fee // открытая — по последней цене
  return { equity, trades, w }
}

/* ---------------- дивиденды ---------------- */
/** Цена без дивидендной корректировки (как на бирже, но с поправкой на сплиты), восстановленная из скорректированной и выплат. */
export function rawPrices(s: Series) {
  const c = s.c, N = c.length, raw = new Array<number>(N)
  const dmap = new Map((s.div ?? []).map(([d, a]) => [d, a]))
  let G = 1
  raw[N - 1] = c[N - 1]
  for (let i = N - 1; i > 0; i--) {
    const d = dmap.get(s.t[i])
    if (d) { const prev = c[i - 1] / G + d; G *= 1 - d / prev; raw[i - 1] = prev } else raw[i - 1] = c[i - 1] / G
  }
  return raw
}
export const hasDivs = (s: Series) => (s.div?.length ?? 0) >= 4

/** Скользящая дивидендная доходность за 12 месяцев (по ценам без корректировки). */
export function trailingYield(s: Series, raw = rawPrices(s)) {
  const divs = s.div ?? [], out = new Array<number>(s.c.length).fill(NaN)
  let j0 = 0, j1 = 0, sum = 0
  for (let i = 0; i < s.t.length; i++) {
    const t = s.t[i], from = String(+t.slice(0, 4) - 1) + t.slice(4)
    while (j1 < divs.length && divs[j1][0] <= t) sum += divs[j1++][1]
    while (j0 < j1 && divs[j0][0] <= from) sum -= divs[j0++][1]
    if (i >= 252 && divs.length && divs[0][0] <= from) out[i] = sum / raw[i]
  }
  return out
}

export function divStats(s: Series) {
  if (!hasDivs(s)) return null
  const raw = rawPrices(s), ty = trailingYield(s, raw), divs = s.div!
  const lastY = +s.last.slice(0, 4), byYear: Record<number, number> = {}, cnt: Record<number, number> = {}
  for (const [d, a] of divs) { const y = +d.slice(0, 4); byYear[y] = (byYear[y] ?? 0) + a; cnt[y] = (cnt[y] ?? 0) + 1 }
  const firstY = +s.t[0].slice(0, 4) + (s.t[0].slice(5) > '01-15' ? 1 : 0)
  const years = Object.keys(byYear).map(Number).filter((y) => y >= firstY && y < lastY).sort()
  const annual = years.map((y) => ({ y, sum: byYear[y], n: cnt[y] }))
  const freq = annual.length ? Math.round(annual.slice(-3).reduce((s, x) => s + x.n, 0) / Math.min(3, annual.length)) : 0
  let streak = 0
  for (let k = annual.length - 1; k > 0; k--) { if (annual[k].sum > annual[k - 1].sum * 1.001) streak++; else break }
  const cagr = (n: number) => (annual.length > n && annual[annual.length - 1 - n].sum > 0 ? Math.pow(annual[annual.length - 1].sum / annual[annual.length - 1 - n].sum, 1 / n) - 1 : NaN)
  const L = s.c.length - 1, ttm = divs.filter(([d]) => d > String(lastY - 1) + s.last.slice(4)).reduce((a, [, x]) => a + x, 0)
  const hist = ty.slice(Math.max(0, L - 1260)).filter(Number.isFinite).sort((a, b) => a - b)
  const yNow = ty[L], pct = hist.length ? hist.filter((x) => x <= yNow).length / hist.length : NaN
  const avg5 = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : NaN
  const cuts = annual.filter((x, k) => k > 0 && x.sum < annual[k - 1].sum * 0.95).map((x) => x.y)
  return { raw, ty, annual, freq, streak, cagr3: cagr(3), cagr5: cagr(5), ttm, yNow, avg5, pct, last: divs[divs.length - 1], cuts, priceRet: raw[L] / raw[0] - 1, totalRet: s.c[L] / s.c[0] - 1 }
}

/** Купить и держать: реинвестирование дивидендов (DRIP) против получения их деньгами. */
export function dividendIncome(s: Series, i0: number, capital: number, raw = rawPrices(s)) {
  const units = capital / raw[i0], dmap = new Map((s.div ?? []).map(([d, a]) => [d, a]))
  let cashAcc = 0
  const drip: number[] = [], cash: number[] = [], income: Record<number, { cash: number; drip: number }> = {}
  for (let i = i0; i < s.c.length; i++) {
    const d = i > i0 ? dmap.get(s.t[i]) : undefined
    const dripUnits = (capital / s.c[i0]) * (s.c[i] / raw[i]) // число бумаг при реинвестировании растёт
    if (d) { cashAcc += units * d; const y = +s.t[i].slice(0, 4); (income[y] ??= { cash: 0, drip: 0 }); income[y].cash += units * d; income[y].drip += dripUnits * d }
    drip.push((capital * s.c[i]) / s.c[i0]); cash.push(units * raw[i] + cashAcc)
  }
  return { drip, cash, cashAcc, units, income: Object.entries(income).map(([y, v]) => ({ y: +y, ...v })), yoc: (units * (s.div ?? []).filter(([d]) => d > String(+s.last.slice(0, 4) - 1) + s.last.slice(4)).reduce((a, [, x]) => a + x, 0)) / capital }
}

/* ---------------- стратегии ---------------- */
export type StratDef = { key: string; label: string; group: 'база' | 'тренд' | 'возврат к среднему' | 'дивиденды' | 'риск'; ls: boolean; band?: number; target: (i: number, side: number) => number; note: string }
export type StratParams = { fast: number; slow: number; rsiLow: number; rsiHigh: number; volTarget: number; ls: boolean }

export function buildStrategies(s: Series, p: StratParams, i0: number): StratDef[] {
  const c = s.c, h = s.h, l = s.l
  const f = sma(c, p.fast), sl = sma(c, p.slow), s200 = sma(c, 200), s5 = sma(c, 5)
  const R = rsi(c, 14), R2 = rsi(c, 2), M = macd(c), B = bollinger(c, 20, 2), e50 = ema(c, 50), e200 = ema(c, 200)
  const hiN = (i: number, n: number) => { let m = -Infinity; for (let k = Math.max(0, i - n); k < i; k++) m = Math.max(m, h[k]); return m }
  const loN = (i: number, n: number) => { let m = Infinity; for (let k = Math.max(0, i - n); k < i; k++) m = Math.min(m, l[k]); return m }
  const lr = c.map((x, i) => (i ? Math.log(x / c[i - 1]) : 0))
  const vol20 = (i: number) => (i < 21 ? NaN : std(lr.slice(i - 19, i + 1)) * Math.sqrt(252))
  const LS = (on: boolean | null, side: number) => (on === null ? side : on ? 1 : p.ls ? -1 : 0)
  const out: StratDef[] = [
    { key: 'bh', label: 'Купить и держать', group: 'база', ls: false, target: () => 1, note: 'Эталон для сравнения: купить в первый день и держать.' },
    { key: 'sma', label: `Пересечение SMA ${p.fast}/${p.slow}`, group: 'тренд', ls: true, target: (i, sd) => LS(Number.isFinite(sl[i]) ? f[i] > sl[i] : null, sd), note: 'Лонг, пока быстрая средняя выше медленной.' },
    { key: 'macd', label: 'MACD выше сигнальной', group: 'тренд', ls: true, target: (i, sd) => LS(i > 35 ? M.line[i] > M.signal[i] : null, sd), note: 'Лонг, пока линия MACD (12,26) выше сигнальной (9). Частые сигналы.' },
    { key: 'ema200', label: 'Цена выше EMA200', group: 'тренд', ls: true, target: (i, sd) => LS(Number.isFinite(e200[i]) ? c[i] > e200[i] : null, sd), note: 'Лонг, пока закрытие выше экспоненциальной средней за 200 дней (EMA200 быстрее SMA200 реагирует на разворот). Ниже — в деньгах или шорт.' },
    { key: 'ema200f', label: 'EMA200 с фильтром ±2%', group: 'тренд', ls: true, target: (i, sd) => (!Number.isFinite(e200[i]) ? sd : c[i] > e200[i] * 1.02 ? 1 : c[i] < e200[i] * 0.98 ? (p.ls ? -1 : 0) : sd), note: 'То же, но вход только когда цена выше EMA200 на 2%, выход — когда ниже на 2%. Отсекает «пилу» около средней и экономит на комиссиях.' },
    { key: 'ema50200', label: 'Пересечение EMA 50/200', group: 'тренд', ls: true, target: (i, sd) => LS(Number.isFinite(e200[i]) ? e50[i] > e200[i] : null, sd), note: 'Лонг, пока EMA50 выше EMA200 («золотой крест»), выход при «кресте смерти».' },
    { key: 'donch', label: 'Пробой канала 55/20 (черепахи)', group: 'тренд', ls: true, target: (i, sd) => (i < 56 ? sd : c[i] > hiN(i, 55) ? 1 : c[i] < loN(i, 20) ? (p.ls ? -1 : 0) : sd > 0 ? 1 : sd < 0 ? (c[i] > hiN(i, 20) ? (p.ls ? 1 : 0) : -1) : 0), note: 'Покупка при пробое максимума 55 дней, выход при пробое минимума 20 дней («черепахи» Денниса).' },
    { key: 'mom', label: 'Моментум 12−1 мес.', group: 'тренд', ls: true, target: (i, sd) => LS(i > 252 ? c[i - 21] / c[i - 252] - 1 > 0 : null, sd), note: 'Лонг, если доходность за 12 месяцев без последнего месяца положительна (тайм-серийный моментум).' },
    { key: 'trendvol', label: 'Тренд SMA200 + таргет волатильности', group: 'риск', ls: false, band: 0.1, target: (i) => { const v = vol20(i); return !Number.isFinite(s200[i]) || !Number.isFinite(v) ? 0 : c[i] > s200[i] ? Math.min(1, p.volTarget / Math.max(v, 1e-6)) : 0 }, note: `Только выше SMA200; размер позиции = целевая волатильность ${Math.round(p.volTarget * 100)}% / фактическая за 20 дней (не больше 100%).` },
    { key: 'voltgt', label: 'Таргет волатильности (всегда в рынке)', group: 'риск', ls: false, band: 0.1, target: (i) => { const v = vol20(i); return Number.isFinite(v) ? Math.min(1, p.volTarget / Math.max(v, 1e-6)) : 1 }, note: 'Держит актив, но уменьшает долю в нервные периоды — как риск-паритет для одного актива.' },
    { key: 'rsi', label: `RSI ${p.rsiLow}/${p.rsiHigh}`, group: 'возврат к среднему', ls: false, target: (i, sd) => (!Number.isFinite(R[i]) ? sd : sd > 0 ? (R[i] > p.rsiHigh ? 0 : 1) : R[i] < p.rsiLow ? 1 : 0), note: 'Покупка при перепроданности, продажа при перекупленности.' },
    { key: 'rsi2', label: 'RSI(2) Коннорса над SMA200', group: 'возврат к среднему', ls: false, target: (i, sd) => (!Number.isFinite(s200[i]) ? 0 : sd > 0 ? (c[i] > s5[i] ? 0 : 1) : c[i] > s200[i] && R2[i] < 10 ? 1 : 0), note: 'Покупка короткой просадки (RSI(2) < 10) в восходящем тренде, выход при закрытии выше SMA5.' },
    { key: 'boll', label: 'Полосы Боллинджера: отскок', group: 'возврат к среднему', ls: false, target: (i, sd) => (!Number.isFinite(B.lo[i]) ? 0 : sd > 0 ? (c[i] > B.mid[i] ? 0 : 1) : c[i] < B.lo[i] ? 1 : 0), note: 'Покупка при закрытии ниже нижней полосы (2σ), выход при возврате к средней.' },
  ]
  if (hasDivs(s)) {
    const ty = trailingYield(s)
    const med = (i: number) => { const a = ty.slice(Math.max(0, i - 1260), i).filter(Number.isFinite).sort((x, y) => x - y); return a.length > 120 ? a[a.length >> 1] : NaN }
    const medCache = new Map<number, number>()
    const m = (i: number) => { const k = i - (i % 5); if (!medCache.has(k)) medCache.set(k, med(k)); return medCache.get(k)! }
    out.push({ key: 'divy', label: 'Дивиденды: доходность выше средней', group: 'дивиденды', ls: false, target: (i, sd) => { const mm = m(i); return !Number.isFinite(mm) || !Number.isFinite(ty[i]) ? sd : sd > 0 ? (ty[i] < mm * 0.97 ? 0 : 1) : ty[i] > mm * 1.03 ? 1 : 0 }, note: 'Держит акцию, когда дивидендная доходность за 12 мес. выше своей медианы за 5 лет (акция относительно дешёвая), иначе — в деньгах.' })
  }
  void i0
  return out
}
