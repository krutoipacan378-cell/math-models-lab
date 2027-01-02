/** Разбор GARCH(1,1) на истории: условная волатильность, срочная структура, память до и после модели. */
import { fitGarch, garchNll, type Garch } from '../../quant/engine.ts'

export function acf(x: ArrayLike<number>, lags: number) {
  const n = x.length; let m = 0, v = 0; for (let i = 0; i < n; i++) m += x[i] / n
  for (let i = 0; i < n; i++) v += (x[i] - m) ** 2
  return Array.from({ length: lags }, (_, k) => { let s = 0; for (let i = k + 1; i < n; i++) s += (x[i] - m) * (x[i - k - 1] - m); return s / v })
}
/** Параметры: подбор или ручные α, β, ν. Долгосрочная дисперсия в обоих случаях равна выборочной. */
export function params(r: ArrayLike<number>, hand?: { alpha: number; beta: number; nu: number }): Garch {
  if (!hand) return fitGarch(r, true)
  const n = r.length; let mu = 0, v = 0; for (let i = 0; i < n; i++) mu += r[i] / n
  for (let i = 0; i < n; i++) v += (r[i] - mu) ** 2 / n
  return { mu, omega: v * (1 - hand.alpha - hand.beta), ...hand, n }
}
export type Path = { sd: Float64Array; z: Float64Array; next: number; long: number; out: number }
export function path(r: ArrayLike<number>, g: Garch): Path {
  const n = r.length, sd = new Float64Array(n), z = new Float64Array(n), long = g.omega / (1 - g.alpha - g.beta); let v = long, out = 0
  for (let i = 0; i < n; i++) { const e = r[i] - g.mu; sd[i] = Math.sqrt(v); z[i] = e / sd[i]; if (Math.abs(z[i]) > 2) out++; v = g.omega + g.alpha * e * e + g.beta * v }
  return { sd, z, next: v, long, out: out / n }
}
/** Ожидаемая дисперсия на h-й шаг вперёд. */
export const ahead = (g: Garch, p: Path, h: number) => p.long + (g.alpha + g.beta) ** (h - 1) * (p.next - p.long)
export const halfLife = (g: Garch) => Math.log(0.5) / Math.log(g.alpha + g.beta)
/** Прирост логарифма правдоподобия против постоянной волатильности с такими же хвостами (степени свободы у неё свои). На той же истории, где модель подбиралась. */
export function gain(r: ArrayLike<number>, g: Garch) {
  const v = g.omega / (1 - g.alpha - g.beta); let best = Infinity
  for (let nu = 2.1; nu < 80; nu *= 1.05) best = Math.min(best, garchNll(r, { ...g, omega: v, alpha: 0, beta: 0, nu }))
  return (best - garchNll(r, g)) * r.length
}
