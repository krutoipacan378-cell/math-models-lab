/**
 * Углублённый анализ актива на реальных ценах: техническая сводка, сезонность, конус волатильности,
 * эпизоды просадок, статистика «что было после похожих ситуаций», реакция цены на отчёты.
 * Всё — чистые функции от ряда цен (Series), без синтетики.
 */
import type { Series } from './marketData'
import { sma, ema, rsi, macd, stochastic, williamsR, cci, adx, mfi, roc, obv, crosses, idxOnOrBefore, periodsPerYear } from './ta'
import { mean, quantile, std } from './stats'

export type Vote = 1 | 0 | -1
export type SigRow = { name: string; info: string; value: string; vote: Vote; note: string }

/* ---------------- техническая сводка (осцилляторы + средние) ---------------- */
export function techSummary(s: Series) {
  const { h, l, c, v } = s, L = c.length - 1, px = c[L]
  const R = rsi(c, 14), st = stochastic(h, l, c), W = williamsR(h, l, c), C = cci(h, l, c), A = adx(h, l, c), M = macd(c), F = s.closeOnly ? null : mfi(h, l, c, v), mom = roc(c, 10)
  const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—')
  const osc: SigRow[] = [
    { name: 'RSI (14)', info: 'rsi', value: f1(R[L]), vote: R[L] < 30 ? 1 : R[L] > 70 ? -1 : 0, note: R[L] < 30 ? 'перепродан' : R[L] > 70 ? 'перекуплен' : 'нейтрально' },
    { name: 'Стохастик %K (14,3,3)', info: 'stoch', value: `${f1(st.k[L])} / ${f1(st.d[L])}`, vote: st.k[L] < 20 && st.k[L] > st.d[L] ? 1 : st.k[L] > 80 && st.k[L] < st.d[L] ? -1 : 0, note: st.k[L] < 20 ? 'зона перепроданности' : st.k[L] > 80 ? 'зона перекупленности' : st.k[L] > st.d[L] ? '%K выше %D' : '%K ниже %D' },
    { name: 'Williams %R (14)', info: 'willr', value: f1(W[L]), vote: W[L] < -80 ? 1 : W[L] > -20 ? -1 : 0, note: W[L] < -80 ? 'перепродан' : W[L] > -20 ? 'перекуплен' : 'нейтрально' },
    { name: 'CCI (20)', info: 'cci', value: f1(C[L], 0), vote: C[L] < -100 ? 1 : C[L] > 100 ? -1 : 0, note: C[L] < -100 ? 'ниже −100' : C[L] > 100 ? 'выше +100' : 'в коридоре ±100' },
    { name: 'ADX (14) и ±DI', info: 'adx', value: `${f1(A.adx[L])} (+${f1(A.pdi[L], 0)}/−${f1(A.mdi[L], 0)})`, vote: A.adx[L] > 20 ? (A.pdi[L] > A.mdi[L] ? 1 : -1) : 0, note: A.adx[L] > 25 ? `сильный тренд ${A.pdi[L] > A.mdi[L] ? 'вверх' : 'вниз'}` : A.adx[L] > 20 ? `тренд формируется ${A.pdi[L] > A.mdi[L] ? 'вверх' : 'вниз'}` : 'тренда нет (боковик)' },
    { name: 'MACD (12,26,9)', info: 'macd', value: `${f1(M.line[L], 2)} / ${f1(M.signal[L], 2)}`, vote: M.line[L] > M.signal[L] ? 1 : -1, note: M.line[L] > M.signal[L] ? 'выше сигнальной' : 'ниже сигнальной' },
    { name: 'Моментум ROC (10)', info: 'roc', value: Number.isFinite(mom[L]) ? (mom[L] * 100).toFixed(1) + '%' : '—', vote: mom[L] > 0 ? 1 : mom[L] < 0 ? -1 : 0, note: 'изменение за 10 дней' },
    ...(F ? [{ name: 'MFI (14)', info: 'mfi', value: f1(F[L]), vote: (F[L] < 20 ? 1 : F[L] > 80 ? -1 : 0) as Vote, note: F[L] < 20 ? 'отток денег, перепродан' : F[L] > 80 ? 'приток денег, перекуплен' : 'нейтрально' }] : []),
  ]
  const ma: SigRow[] = []
  for (const n of [10, 20, 50, 100, 200]) {
    const a = sma(c, n)[L], e = ema(c, n)[L]
    if (Number.isFinite(a)) ma.push({ name: `SMA ${n}`, info: 'sma', value: a.toFixed(2), vote: px > a ? 1 : -1, note: `цена ${px > a ? 'выше' : 'ниже'} на ${Math.abs((px / a - 1) * 100).toFixed(1)}%` })
    if (Number.isFinite(e)) ma.push({ name: `EMA ${n}`, info: 'ema', value: e.toFixed(2), vote: px > e ? 1 : -1, note: `цена ${px > e ? 'выше' : 'ниже'}` })
  }
  const tally = (rows: SigRow[]) => ({ buy: rows.filter((r) => r.vote > 0).length, sell: rows.filter((r) => r.vote < 0).length, neutral: rows.filter((r) => r.vote === 0).length })
  const all = [...osc, ...ma], t = tally(all), score = (t.buy - t.sell) / all.length
  const label = score > 0.5 ? 'Сильные сигналы роста' : score > 0.1 ? 'Скорее рост' : score < -0.5 ? 'Сильные сигналы снижения' : score < -0.1 ? 'Скорее снижение' : 'Нейтрально'
  // OBV: подтверждает ли объём движение цены за 3 месяца
  const ob = s.closeOnly ? null : obv(c, v), k = Math.max(0, L - 63)
  const obvTrend = ob ? Math.sign(ob[L] - ob[k]) : 0, pxTrend = Math.sign(c[L] - c[k])
  return { osc, ma, tOsc: tally(osc), tMa: tally(ma), t, score, label, obvConfirm: ob ? obvTrend === pxTrend : null, obvTrend, pxTrend, series: { st, A, W, C, F, ob } }
}

/* ---------------- сезонность ---------------- */
const MONTHS_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
export function seasonality(s: Series) {
  // месячные доходности по закрытию последнего торгового дня месяца
  const ends: { y: number; m: number; c: number }[] = []
  for (let i = 0; i < s.t.length; i++) { const y = +s.t[i].slice(0, 4), m = +s.t[i].slice(5, 7) - 1; const last = ends[ends.length - 1]; if (last && last.y === y && last.m === m) last.c = s.c[i]; else ends.push({ y, m, c: s.c[i] }) }
  const per: number[][] = MONTHS.map(() => []), years: Record<number, (number | null)[]> = {}
  for (let k = 1; k < ends.length; k++) {
    const isCurrent = k === ends.length - 1
    const r = ends[k].c / ends[k - 1].c - 1
    ;(years[ends[k].y] ??= MONTHS.map(() => null))[ends[k].m] = r
    if (!isCurrent) per[ends[k].m].push(r) // текущий (незакрытый) месяц не входит в статистику
  }
  const months = per.map((a, m) => ({ m: MONTHS[m], full: MONTHS_FULL[m], avg: a.length ? mean(a) : NaN, med: a.length ? quantile(a, 0.5) : NaN, pos: a.length ? a.filter((x) => x > 0).length / a.length : NaN, n: a.length }))
  // день недели
  const dow = [0, 1, 2, 3, 4, 5, 6].map(() => [] as number[])
  for (let i = 1; i < s.c.length; i++) dow[new Date(s.t[i] + 'T12:00:00Z').getUTCDay()].push(s.c[i] / s.c[i - 1] - 1)
  const days = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'].map((d, k) => ({ d, avg: dow[k].length > 20 ? mean(dow[k]) : NaN, pos: dow[k].length > 20 ? dow[k].filter((x) => x > 0).length / dow[k].length : NaN, n: dow[k].length })).filter((x) => x.n > 20)
  const cur = +s.t[s.t.length - 1].slice(5, 7) - 1
  return { months, years, days, cur, MONTHS }
}

/* ---------------- конус волатильности ---------------- */
export function volCone(s: Series) {
  const r = s.c.slice(1).map((x, i) => Math.log(x / s.c[i])), ppy = periodsPerYear(s)
  return [10, 20, 60, 120, 250].filter((w) => r.length > w * 3).map((w) => {
    const vals: number[] = []
    for (let i = w; i <= r.length; i += 1) vals.push(std(r.slice(i - w, i)) * Math.sqrt(ppy))
    const sorted = vals.slice().sort((a, b) => a - b), now = vals[vals.length - 1]
    return { w, min: sorted[0], p25: quantile(sorted, 0.25, true), med: quantile(sorted, 0.5, true), p75: quantile(sorted, 0.75, true), max: sorted[sorted.length - 1], now, pct: sorted.filter((x) => x <= now).length / sorted.length }
  })
}

/* ---------------- эпизоды просадок ---------------- */
export function drawdowns(s: Series, top = 6) {
  const eps: { start: number; bottom: number; end: number | null; depth: number }[] = []
  let peakI = 0, cur: { start: number; bottom: number; end: number | null; depth: number } | null = null
  for (let i = 1; i < s.c.length; i++) {
    if (s.c[i] >= s.c[peakI]) { if (cur) { cur.end = i; eps.push(cur); cur = null } peakI = i; continue }
    const dd = s.c[i] / s.c[peakI] - 1
    if (!cur) cur = { start: peakI, bottom: i, end: null, depth: dd }
    if (dd < cur.depth) { cur.depth = dd; cur.bottom = i }
  }
  if (cur) eps.push(cur)
  const ppy = periodsPerYear(s)
  return eps.filter((e) => e.depth < -0.05).sort((a, b) => a.depth - b.depth).slice(0, top).map((e) => ({
    from: s.t[e.start], bottom: s.t[e.bottom], to: e.end !== null ? s.t[e.end] : null, depth: e.depth,
    fall: e.bottom - e.start, recover: e.end !== null ? e.end - e.bottom : null, ppy, ongoing: e.end === null,
  }))
}

/* ---------------- что было после похожих ситуаций ---------------- */
export type EventStat = { key: string; name: string; info: string; now: boolean; n: number; h: { d: number; win: number; avg: number; med: number }[] }
export function eventStudy(s: Series, horizons = [5, 20, 60]) {
  const c = s.c, N = c.length, L = N - 1
  const R = rsi(c, 14), s50 = sma(c, 50), s200 = sma(c, 200), cr = crosses(s50, s200)
  const hi252 = c.map((_, i) => (i >= 250 ? Math.max(...c.slice(i - 250, i + 1)) : NaN))
  const conds: { key: string; name: string; info: string; at: (i: number) => boolean; recent?: number }[] = [
    { key: 'rsi30', name: 'RSI опустился ниже 30', info: 'rsi', at: (i) => R[i] < 30 },
    { key: 'rsi70', name: 'RSI поднялся выше 70', info: 'rsi', at: (i) => R[i] > 70 },
    { key: 'below200', name: 'Цена ушла ниже SMA200', info: 'sma', at: (i) => c[i] < s200[i] },
    { key: 'above200', name: 'Цена вернулась выше SMA200', info: 'sma', at: (i) => c[i] > s200[i], recent: 20 },
    { key: 'dd20', name: 'Просадка от годового максимума > 20%', info: 'hi52', at: (i) => c[i] / hi252[i] - 1 < -0.2 },
    { key: 'dd35', name: 'Просадка от годового максимума > 35%', info: 'hi52', at: (i) => c[i] / hi252[i] - 1 < -0.35 },
    { key: 'hi52', name: 'Новый 52-недельный максимум', info: 'hi52', at: (i) => c[i] >= hi252[i], recent: 5 },
    { key: 'drop5', name: 'Падение за день хуже −5%', info: 'ret', at: (i) => i > 0 && c[i] / c[i - 1] - 1 < -0.05, recent: 3 },
    { key: 'jump5', name: 'Рост за день больше +5%', info: 'ret', at: (i) => i > 0 && c[i] / c[i - 1] - 1 > 0.05, recent: 3 },
  ]
  const fwd = (i: number, d: number) => (i + d <= L ? c[i + d] / c[i] - 1 : NaN)
  const summarize = (idx: number[]) => horizons.map((d) => { const a = idx.map((i) => fwd(i, d)).filter(Number.isFinite); return { d, win: a.length ? a.filter((x) => x > 0).length / a.length : NaN, avg: a.length ? mean(a) : NaN, med: a.length ? quantile(a, 0.5) : NaN, n: a.length } })
  const stats: EventStat[] = conds.map((cd) => {
    // событие = первый день, когда условие стало истинным (после ≥ 10 дней ложности)
    const idx: number[] = []; let lastTrue = -999
    for (let i = 1; i < N; i++) { const ok = cd.at(i); if (ok && i - lastTrue > 10 && !cd.at(i - 1)) idx.push(i); if (ok) lastTrue = i }
    // состояние (ниже SMA200, просадка, RSI) — «сейчас», пока условие выполняется; разовое событие — если было за последние дни
    const nowState = cd.recent ? idx.some((i) => L - i < cd.recent!) : cd.at(L)
    return { key: cd.key, name: cd.name, info: cd.info, now: nowState, n: idx.length, h: summarize(idx).map(({ d, win, avg, med }) => ({ d, win, avg, med })) }
  })
  const crossStats = (['golden', 'death'] as const).map((type) => {
    const idx = cr.filter((x) => x.type === type).map((x) => x.i), last = idx[idx.length - 1]
    return { key: type, name: type === 'golden' ? 'Золотой крест SMA50/200' : 'Крест смерти SMA50/200', info: 'cross', now: last !== undefined && L - last <= 20, n: idx.length, h: summarize(idx).map(({ d, win, avg, med }) => ({ d, win, avg, med })) }
  })
  const base = horizons.map((d) => { const a: number[] = []; for (let i = 0; i + d <= L; i++) a.push(fwd(i, d)); return { d, win: a.filter((x) => x > 0).length / a.length, avg: mean(a), med: quantile(a, 0.5) } })
  return { rows: [...stats, ...crossStats], base, horizons }
}

/* ---------------- реакция цены на отчёты ---------------- */
export type EarnRow = { date: string; amc: boolean; est?: number | null; act?: number | null; surprise?: number | null }
export function earningsMoves(s: Series, hist: EarnRow[]) {
  const out: (EarnRow & { move: number; base: string })[] = []
  for (const e of hist) {
    if (e.act === null || e.act === undefined) continue
    // отчёт после закрытия (AMC): реакция = закрытие след. дня / закрытие дня отчёта; до открытия — день отчёта / предыдущий
    const i = idxOnOrBefore(s.t, e.date)
    if (i < 1) continue
    const sameDay = s.t[i] === e.date
    const a = e.amc ? (sameDay ? i : i) : sameDay ? i - 1 : i, b = a + 1
    if (b >= s.c.length) continue
    out.push({ ...e, move: s.c[b] / s.c[a] - 1, base: s.t[a] })
  }
  const abs = out.map((x) => Math.abs(x.move))
  const beats = out.filter((x) => (x.surprise ?? 0) > 0)
  return { rows: out, avgAbs: abs.length ? mean(abs) : NaN, maxAbs: abs.length ? Math.max(...abs) : NaN, beatRate: out.length ? beats.length / out.length : NaN, upAfterBeat: beats.length ? beats.filter((x) => x.move > 0).length / beats.length : NaN, n: out.length }
}
