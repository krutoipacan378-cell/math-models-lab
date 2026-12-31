/**
 * Правило сделки для экрана «Анализ»: оценка −100…+100 → сторона, вход, стоп, цель.
 * Всё считается по свечам без подгонки под конкретный актив; ту же функцию прогоняет проверка на истории (backtest),
 * поэтому показанная статистика относится ровно к тому правилу, которое выдаёт уровни (кроме новостей и funding —
 * их прошлых значений в бесплатных источниках нет).
 */
import { adx, atr, ema, macd, rsi } from '../lib/ta'

export type Bars = { t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[] }
export type Side = 1 | -1
export type Part = { key: string; name: string; pts: number; max: number; why: string }
export type Plan = { side: Side; kind: 'market' | 'limit'; entry: number; sl: number; tp: number; dist: number; rr: number; hold: number }
export type Ind = { e20: number[]; e50: number[]; e200: number[]; rsi: number[]; hist: number[]; atr: number[]; adx: number[] }

export const THRESHOLD = 30, RR = 2, LIMIT_BARS = 12, MAX_HOLD = 60, WARMUP = 210
/** комиссия и проскальзывание за вход + выход, доля цены */
export const COST = 0.0015

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const pc = (x: number) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1) + '%'

export function indicators(b: Bars): Ind {
  return { e20: ema(b.c, 20), e50: ema(b.c, 50), e200: ema(b.c, 200), rsi: rsi(b.c), hist: macd(b.c).hist, atr: atr(b.h, b.l, b.c), adx: adx(b.h, b.l, b.c).adx }
}
function range20(b: Bars, i: number) {
  let hi = -Infinity, lo = Infinity
  for (let k = Math.max(0, i - 19); k <= i; k++) { hi = Math.max(hi, b.h[k]); lo = Math.min(lo, b.l[k]) }
  return { hi, lo }
}

/** Техническая часть оценки на баре i (использует только бары ≤ i). */
export function techParts(b: Bars, x: Ind, i: number): Part[] {
  const c = b.c[i], weak = x.adx[i] < 18
  const up = [c > x.e200[i], c > x.e50[i], x.e50[i] > x.e200[i]]
  const trend = ((up[0] ? 15 : -15) + (up[1] ? 10 : -10) + (up[2] ? 10 : -10)) * (weak ? 0.6 : 1)
  const r = x.rsi[i], rp = r > 75 ? -5 : r > 55 ? 10 : r >= 45 ? 0 : r >= 25 ? -10 : 5
  const { hi, lo } = range20(b, i), pos = hi > lo ? (c - lo) / (hi - lo) : 0.5
  return [
    { key: 'trend', name: 'Тренд', pts: trend, max: 35, why: `цена ${up[0] ? 'выше' : 'ниже'} EMA200 (${pc(c / x.e200[i] - 1)}) и ${up[1] ? 'выше' : 'ниже'} EMA50; ADX ${x.adx[i].toFixed(0)}${weak ? ' — тренд слабый, вес снижен' : ''}` },
    { key: 'mom', name: 'Импульс', pts: rp + (x.hist[i] > 0 ? 10 : -10), max: 20, why: `RSI ${r.toFixed(0)}${r > 75 ? ' — перегрев' : r < 25 ? ' — перепродан' : ''}, MACD ${x.hist[i] > 0 ? 'выше' : 'ниже'} сигнальной линии` },
    { key: 'range', name: 'Место в диапазоне', pts: (pos - 0.5) * 30, max: 15, why: `${(pos * 100).toFixed(0)}% диапазона последних 20 свечей (0% — низ, 100% — верх)` },
  ]
}
export const total = (p: Part[]) => p.reduce((a, x) => a + x.pts, 0)
export const sideOf = (score: number): Side | 0 => (score >= THRESHOLD ? 1 : score <= -THRESHOLD ? -1 : 0)

/** Вход, стоп и цель. Цена убежала от EMA20 дальше 1,5 ATR → лимитный вход на откате, иначе вход по текущей. */
export function makePlan(b: Bars, x: Ind, i: number, side: Side): Plan {
  const a = x.atr[i], c = b.c[i], stretched = ((c - x.e20[i]) * side) / a > 1.5
  const entry = stretched ? x.e20[i] + side * 0.8 * a : c
  let swing = side > 0 ? Infinity : -Infinity
  for (let k = Math.max(0, i - 9); k <= i; k++) swing = side > 0 ? Math.min(swing, b.l[k]) : Math.max(swing, b.h[k])
  const dist = Math.min(clamp((entry - swing) * side + 0.2 * a, 1.2 * a, 3 * a), entry * 0.45)
  return { side, kind: stretched ? 'limit' : 'market', entry, sl: entry - side * dist, tp: entry + side * RR * dist, dist, rr: RR, hold: MAX_HOLD }
}
/** Условный план «если цена пробьёт границу диапазона» — когда сигнала нет. */
export function breakoutPlan(b: Bars, x: Ind, i: number, side: Side): Plan {
  const { hi, lo } = range20(b, i), entry = side > 0 ? hi : lo, dist = Math.min(2 * x.atr[i], entry * 0.45)
  return { side, kind: 'limit', entry, sl: entry - side * dist, tp: entry + side * RR * dist, dist, rr: RR, hold: MAX_HOLD }
}

export type Trade = { i: number; side: Side; r: number; t: number }
export type BtSide = { n: number; win: number; avg: number }
export type Backtest = { trades: Trade[]; all: BtSide; long: BtSide; short: BtSide; from: number; to: number; missed: number }

/**
 * Прогон правила по истории, одна сделка за раз. Сигнал — по закрытию бара i, вход — со следующего бара.
 * Если внутри одной свечи задеты и стоп, и цель, считаем, что сработал стоп. Результат в R: 1R = расстояние до стопа.
 */
export function backtest(b: Bars, x = indicators(b)): Backtest {
  const n = b.c.length, tr: Trade[] = []
  let missed = 0
  for (let i = WARMUP; i < n - 2;) {
    const side = sideOf(total(techParts(b, x, i)))
    if (!side) { i++; continue }
    const p = makePlan(b, x, i, side)
    let k = i + 1, entry = b.o[k]
    if (p.kind === 'limit') {
      const last = Math.min(n - 1, i + LIMIT_BARS)
      while (k <= last && (side > 0 ? b.l[k] > p.entry : b.h[k] < p.entry)) k++
      if (k > last) { missed++; i = last; continue }
      entry = side > 0 ? Math.min(p.entry, b.o[k]) : Math.max(p.entry, b.o[k])
    }
    const sl = entry - side * p.dist, tp = entry + side * RR * p.dist
    let out = NaN, j = k
    for (; j < n && j < k + MAX_HOLD; j++) {
      if (side > 0 ? b.l[j] <= sl : b.h[j] >= sl) { out = j > k && (side > 0 ? b.o[j] < sl : b.o[j] > sl) ? b.o[j] : sl; break }
      // на свече лимитного входа цель не засчитываем: неизвестно, что было раньше — вход или цель
      if (!(j === k && p.kind === 'limit') && (side > 0 ? b.h[j] >= tp : b.l[j] <= tp)) { out = tp; break }
    }
    if (Number.isNaN(out)) { if (j >= n) break; j--; out = b.c[j] }
    tr.push({ i, side, r: ((out - entry) * side - entry * COST) / p.dist, t: b.t[i] })
    i = Math.max(j, i + 1)
  }
  return summary(tr, b, missed)
}
const st = (a: Trade[]): BtSide => ({ n: a.length, win: a.length ? a.filter((q) => q.r > 0).length / a.length : NaN, avg: a.length ? a.reduce((s, q) => s + q.r, 0) / a.length : NaN })
const summary = (tr: Trade[], b: Bars, missed: number): Backtest => ({ trades: tr, all: st(tr), long: st(tr.filter((q) => q.side > 0)), short: st(tr.filter((q) => q.side < 0)), from: b.t[Math.min(WARMUP, b.t.length - 1)], to: b.t[b.t.length - 1], missed })

/* ---------------------------------------------------------------------------------------------
 * Проверенное правило (по умолчанию). Выбрано из 288 вариантов на данных до 2024 г. и проверено на данных после.
 *  • Только лонг: шорты на акциях стабильно теряли деньги, на монетах давали около нуля.
 *  • Монеты: свечи 4 часа, восходящий тренд + закрытие выше максимума 20 предыдущих свечей, до 30 свечей в сделке.
 *  • Остальное: дневные свечи, техническая оценка от +30, до 90 дней в сделке.
 *  • Стоп и цель — по 4 ATR. Новости и funding на сигнал не влияют: проверить их на истории нельзя.
 * ------------------------------------------------------------------------------------------- */
export const ATR_K = 4
export type Cond = { ok: boolean; text: string }
const prevHigh = (b: Bars, i: number) => { let hi = -Infinity; for (let k = Math.max(0, i - 20); k < i; k++) hi = Math.max(hi, b.h[k]); return hi }
export const holdOf = (crypto: boolean) => (crypto ? 30 : 90)
export function signal2(b: Bars, x: Ind, i: number, crypto: boolean) {
  return crypto ? b.c[i] > x.e200[i] && x.e50[i] > x.e200[i] && b.c[i] > prevHigh(b, i) : total(techParts(b, x, i)) >= THRESHOLD
}
/** Условия входа по одному — чтобы показать, чего не хватает. level — цена пробоя (только монеты). */
export function conditions(b: Bars, x: Ind, i: number, crypto: boolean): { list: Cond[]; level: number | null } {
  if (!crypto) { const s = Math.round(total(techParts(b, x, i))); return { list: [{ ok: s >= THRESHOLD, text: `техническая оценка ${s >= 0 ? '+' : '−'}${Math.abs(s)}, нужно от +${THRESHOLD}` }], level: null } }
  // порог на следующую свечу: максимум последних 20 закрытых
  const hi = prevHigh(b, i), next = prevHigh(b, i + 1)
  return { list: [
    { ok: b.c[i] > x.e200[i], text: 'цена выше EMA200' }, { ok: x.e50[i] > x.e200[i], text: 'EMA50 выше EMA200 (тренд вверх)' },
    { ok: b.c[i] > hi, text: 'последняя свеча закрылась выше максимума 20 предыдущих' },
  ], level: next }
}
export function plan2(price: number, atrV: number, crypto: boolean): Plan {
  const dist = Math.min(ATR_K * atrV, price * 0.45)
  return { side: 1, kind: 'market', entry: price, sl: price - dist, tp: price + dist, dist, rr: 1, hold: holdOf(crypto) }
}
export function backtest2(b: Bars, crypto: boolean, x = indicators(b)): Backtest {
  const n = b.c.length, tr: Trade[] = [], hold = holdOf(crypto)
  for (let i = WARMUP; i < n - 2;) {
    if (!signal2(b, x, i, crypto)) { i++; continue }
    const k = i + 1, { entry, sl, tp, dist } = plan2(b.o[k], x.atr[i], crypto)
    let out = NaN, j = k
    for (; j < n && j < k + hold; j++) {
      if (b.l[j] <= sl) { out = j > k && b.o[j] < sl ? b.o[j] : sl; break }
      if (b.h[j] >= tp) { out = tp; break }
    }
    if (Number.isNaN(out)) { if (j >= n) break; j--; out = b.c[j] }
    tr.push({ i, side: 1, r: (out - entry - entry * COST) / dist, t: b.t[i] })
    i = Math.max(j, i + 1)
  }
  return summary(tr, b, 0)
}
