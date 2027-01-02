/** Закон Бенфорда: цифры, критерий χ² и средняя ошибка долей. Чистые функции, проверяются в scripts/test-quant.ts. */
import { lgamma } from '../../quant/engine.ts'
import { makeRng } from '../../lib/rng.ts'

export const law = (pos: 1 | 2) => (pos === 1 ? Array.from({ length: 9 }, (_, i) => Math.log10(1 + 1 / (i + 1))) : Array.from({ length: 10 }, (_, d) => { let s = 0; for (let k = 1; k < 10; k++) s += Math.log10(1 + 1 / (10 * k + d)); return s }))
/** Первая или вторая значащая цифра. */
export const digit = (x: number, pos: 1 | 2) => +x.toExponential(12)[pos === 1 ? 0 : 2]

/** Верхняя неполная гамма-функция Q(a, x), регуляризованная: ряд при малых x, цепная дробь при больших. */
function gammaQ(a: number, x: number) {
  if (x <= 0) return 1
  const k = Math.exp(-x + a * Math.log(x) - lgamma(a))
  if (x < a + 1) { let s = 1 / a, t = s; for (let n = 1; n < 500; n++) { t *= x / (a + n); s += t; if (t < s * 1e-14) break } return Math.max(0, 1 - s * k) }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d
  for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = 1 / (an * d + b); c = b + an / c; const q = d * c; h *= q; if (Math.abs(q - 1) < 1e-14) break }
  return h * k
}
export const chi2Sf = (x: number, df: number) => gammaQ(df / 2, x / 2)

/** Границы средней ошибки долей по Нигрини (2012): первая и вторая цифра. */
export const LIMITS = { 1: [0.006, 0.012, 0.015], 2: [0.008, 0.01, 0.012] } as const
export const GRADE = ['близко к закону', 'приемлемо', 'на грани', 'не по закону'] as const
export type Ben = { n: number; share: number[]; law: number[]; count: number[]; chi2: number; df: number; p: number; mad: number; grade: number; span: number }
export function benford(x: number[], pos: 1 | 2): Ben | null {
  const v = x.filter((a) => a > 0 && Number.isFinite(a)), n = v.length; if (n < 100) return null
  const L = law(pos), count = L.map(() => 0); for (const a of v) count[digit(a, pos) - (pos === 1 ? 1 : 0)]++
  const share = count.map((c) => c / n), chi2 = count.reduce((s, c, i) => s + (c - n * L[i]) ** 2 / (n * L[i]), 0), mad = share.reduce((s, q, i) => s + Math.abs(q - L[i]), 0) / L.length
  const o = [...v].sort((a, b) => a - b), at = (q: number) => o[Math.floor(q * (n - 1))], g = LIMITS[pos].findIndex((m) => mad <= m)
  return { n, share, law: L, count, chi2, df: L.length - 1, p: chi2Sf(chi2, L.length - 1), mad, grade: g < 0 ? 3 : g, span: Math.log10(at(0.99) / at(0.01)) }
}
/** Заменяет долю чисел выдуманными: порядок величины тот же, а первая цифра равновероятна. */
export function fake(x: number[], part: number, seed = 7) { const r = makeRng(seed); return part <= 0 ? x : x.map((a) => { const u = r(), w = r(); return u < part && a > 0 ? (1 + 9 * w) * 10 ** Math.floor(Math.log10(a)) : a }) }
