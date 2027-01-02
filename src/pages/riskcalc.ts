/** Связи и риск активов за последний год по дневным закрытиям. Чистые функции, проверяются в scripts/test-quant.ts. */
export type Row = { id: string; n: number; vol: number; va: number; worst: number; dd: number; ret: number; beta: number | null }
type In = { t: string[]; c: number[] }
/** Доходности по датам эталона (SPY): у монет выходные входят в понедельник. NaN там, где цены нет. */
export function onDates(s: In, dates: string[]): Float64Array {
  const at = new Map(s.t.map((d, i) => [d, s.c[i]])), out = new Float64Array(dates.length - 1).fill(NaN)
  for (let i = 1; i < dates.length; i++) { const a = at.get(dates[i - 1]), b = at.get(dates[i]); if (a && b) out[i - 1] = b / a - 1 }
  return out
}
/** Корреляция по дням, где есть обе цены; меньше 60 общих дней: нет ответа. */
export function corr(a: ArrayLike<number>, b: ArrayLike<number>): { r: number; n: number; beta: number } | null {
  let n = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0
  for (let i = 0; i < a.length; i++) { const u = a[i], v = b[i]; if (u !== u || v !== v) continue; n++; x += u; y += v; xx += u * u; yy += v * v; xy += u * v }
  if (n < 60) return null
  const c = xy - (x * y) / n, vx = xx - (x * x) / n, vy = yy - (y * y) / n
  return vx > 0 && vy > 0 ? { r: c / Math.sqrt(vx * vy), n, beta: c / vy } : null
}
export function riskRow(id: string, s: In, dates: string[], ref: Float64Array): Row | null {
  const all = onDates(s, dates), r = all.filter((v) => v === v); if (r.length < 60) return null
  const m = r.reduce((a, v) => a + v, 0) / r.length, sd = Math.sqrt(r.reduce((a, v) => a + (v - m) ** 2, 0) / (r.length - 1)), q = Float64Array.from(r).sort(), k = 0.05 * (q.length - 1), i = Math.floor(k)
  const from = dates[0], c = s.c.filter((_, j) => s.t[j] >= from), last = c[c.length - 1]
  return { id, n: r.length, vol: sd * Math.sqrt(252), va: q[i] + (k - i) * (q[i + 1] - q[i]), worst: q[0], dd: last / Math.max(...c) - 1, ret: last / c[0] - 1, beta: corr(all, ref)?.beta ?? null }
}
