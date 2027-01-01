/** Проверка прогнозов: калибровка, сравнение с монеткой, интервалы доверия. Общая для сайта и скриптов. */
import { makeRng } from '../lib/rng.ts'

/** Интервал Уилсона для доли k из n (95 %). */
export function wilson(k: number, n: number, z = 1.96): [number, number] { if (!n) return [0, 1]; const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), w = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - w) / d, (c + w) / d] }
export type Ci = { mean: number; lo: number; hi: number; p: number; n: number }
/** Среднее и 95 % интервал блочным бутстрапом (соседние прогнозы зависимы). p: двусторонняя вероятность среднего 0. */
export function blockCi(x: ArrayLike<number>, block = 12, B = 800, seed = 11): Ci {
  const n = x.length; if (!n) return { mean: NaN, lo: NaN, hi: NaN, p: 1, n }
  const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i]
  const mean = pre[n] / n, b = Math.max(1, Math.min(block, Math.floor(n / 4) || 1)), k = Math.ceil(n / b), rng = makeRng(seed), m = new Float64Array(B)
  for (let j = 0; j < B; j++) { let s = 0; for (let i = 0; i < k; i++) { const a = Math.floor(rng() * (n - b + 1)); s += pre[a + b] - pre[a] } m[j] = s / (k * b) }
  m.sort(); let v = 0, mm = 0; for (const a of m) mm += a / B; for (const a of m) v += (a - mm) ** 2 / B
  return { mean, lo: m[Math.floor(B * 0.025)], hi: m[Math.floor(B * 0.975)], p: v > 0 ? 2 * (1 - ncdf(Math.abs(mean) / Math.sqrt(v))) : 1, n }
}
export function ncdf(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp((-x * x) / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p }
/** Поправка Холма на множественную проверку. */
export function holm(p: number[]) { const o = p.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), out = new Array<number>(p.length); let m = 0; o.forEach(([v, i], k) => { m = Math.max(m, Math.min(1, v * (p.length - k))); out[i] = m }); return out }

export type Bin = { lo: number; hi: number; n: number; said: number; was: number; ci: [number, number] }
/** «Сказал 55 %: сколько раз сбылось». Берём уверенность в названной стороне: от 50 % и выше. */
export function reliability(p: ArrayLike<number>, up: ArrayLike<number | boolean>, edges = [0.5, 0.51, 0.52, 0.53, 0.54, 0.56, 0.6, 0.7, 1.0001]): Bin[] {
  const out: Bin[] = []
  for (let e = 0; e < edges.length - 1; e++) { let n = 0, s = 0, k = 0; for (let i = 0; i < p.length; i++) { const c = Math.max(p[i], 1 - p[i]); if (c < edges[e] || c >= edges[e + 1]) continue; n++; s += c; if ((p[i] > 0.5) === !!up[i]) k++ } out.push({ lo: edges[e], hi: edges[e + 1], n, said: n ? s / n : NaN, was: n ? k / n : NaN, ci: wilson(k, n) }) }
  return out
}
export const brier = (p: ArrayLike<number>, up: ArrayLike<number | boolean>) => { let s = 0; for (let i = 0; i < p.length; i++) s += (p[i] - (up[i] ? 1 : 0)) ** 2; return s / p.length }
export const logLoss = (p: ArrayLike<number>, up: ArrayLike<number | boolean>) => { let s = 0; for (let i = 0; i < p.length; i++) s -= Math.log(Math.min(0.999, Math.max(0.001, up[i] ? p[i] : 1 - p[i]))); return s / p.length }

export type Money = { sum: number; growth: number; win: number; n: number; curve: Float64Array; eq: Float64Array }
/** Сделка на каждый прогноз: сторона ×, доходность r (доля), издержки cost за обе стороны. */
export function money(side: ArrayLike<number>, r: ArrayLike<number>, cost: number): Money {
  const n = r.length, curve = new Float64Array(n), eq = new Float64Array(n); let s = 0, e = 1, w = 0, k = 0
  for (let i = 0; i < n; i++) { if (side[i]) { const g = side[i] * r[i] - cost; s += g; e *= Math.max(0, 1 + g); k++; if (g > 0) w++ } curve[i] = s; eq[i] = e }
  return { sum: s, growth: e - 1, win: k ? w / k : NaN, n: k, curve, eq }
}
/** Случайные трейдеры: те же моменты и издержки, сторона по монетке. Возвращает их суммы по возрастанию. */
export function coinTraders(r: ArrayLike<number>, cost: number, K = 1000, seed = 5) { const g = makeRng(seed), n = r.length, out = new Float64Array(K); for (let k = 0; k < K; k++) { let s = 0; for (let i = 0; i < n; i++) s += (g() < 0.5 ? r[i] : -r[i]) - cost; out[k] = s } return out.sort() }
