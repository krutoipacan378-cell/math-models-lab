import { makeRng, type RNG } from '../../lib/rng'
import type { SimDef } from '../../worker/protocol'

export type Layout = 'random' | 'circle' | 'clusters' | 'grid'
export function makeCities(n: number, layout: Layout, seed: number): [number, number][] {
  const rng = makeRng(seed)
  if (layout === 'circle') return Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [0.5 + 0.45 * Math.cos(a), 0.5 + 0.45 * Math.sin(a)] as [number, number] }).sort(() => rng() - 0.5)
  if (layout === 'grid') { const k = Math.ceil(Math.sqrt(n)), out: [number, number][] = []; for (let i = 0; i < n; i++) out.push([0.05 + (0.9 * (i % k)) / (k - 1), 0.05 + (0.9 * Math.floor(i / k)) / (k - 1)]); return out }
  if (layout === 'clusters') {
    const c = Array.from({ length: 5 }, () => [0.15 + 0.7 * rng(), 0.15 + 0.7 * rng()])
    return Array.from({ length: n }, () => { const q = c[rng.int(5)]; return [Math.min(1, Math.max(0, q[0] + 0.06 * rng.normal())), Math.min(1, Math.max(0, q[1] + 0.06 * rng.normal()))] as [number, number] })
  }
  return Array.from({ length: n }, () => [rng(), rng()] as [number, number])
}

export function tourLength(t: ArrayLike<number>, d: Float64Array, n: number) {
  let L = 0
  for (let i = 0; i < n; i++) L += d[t[i] * n + t[(i + 1) % n]]
  return L
}

/** Жадный «ближайший сосед» — базовая линия для сравнения. */
export function nearestNeighbor(d: Float64Array, n: number) {
  const used = new Uint8Array(n), t = [0]; used[0] = 1
  for (let k = 1; k < n; k++) { const a = t[k - 1]; let b = -1, best = Infinity; for (let j = 0; j < n; j++) if (!used[j] && d[a * n + j] < best) { best = d[a * n + j]; b = j } t.push(b); used[b] = 1 }
  return t
}

type Args = { n: number; layout: Layout; T0: number; T1: number; seed: number; total: number }
type S = { a: Args; rng: RNG; n: number; d: Float64Array; t: Int32Array; L: number; best: Int32Array; bestL: number; k: number; acc: number; tried: number; hist: { k: number; L: number; best: number; T: number; acc: number }[]; nextH: number; nn: number }

export const sims: Record<string, SimDef<Args, S>> = {
  tsp: {
    init(a) {
      const cities = makeCities(a.n, a.layout, a.seed), n = a.n
      const d = new Float64Array(n * n)
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i * n + j] = Math.hypot(cities[i][0] - cities[j][0], cities[i][1] - cities[j][1])
      const rng = makeRng(a.seed + 101)
      const t = Int32Array.from({ length: n }, (_, i) => i)
      for (let i = n - 1; i > 0; i--) { const j = rng.int(i + 1); [t[i], t[j]] = [t[j], t[i]] }
      const L = tourLength(t, d, n)
      return { a, rng, n, d, t, L, best: t.slice(), bestL: L, k: 0, acc: 0, tried: 0, hist: [], nextH: 0, nn: tourLength(nearestNeighbor(d, n), d, n) }
    },
    done: (s) => s.k,
    step(s, k) {
      const { n, d, t, rng } = s
      const ratio = Math.log(s.a.T1 / s.a.T0)
      for (let it = 0; it < k; it++) {
        const T = s.a.T0 * Math.exp((ratio * s.k) / s.a.total)
        // 2-opt: развернуть отрезок t[i+1..j]
        let i = rng.int(n), j = rng.int(n)
        if (i === j) { s.k++; continue }
        if (i > j) [i, j] = [j, i]
        if (i === 0 && j === n - 1) { s.k++; continue }
        const a = t[i], b = t[i + 1], c = t[j], e = t[(j + 1) % n]
        const delta = d[a * n + c] + d[b * n + e] - d[a * n + b] - d[c * n + e]
        s.tried++
        if (delta < 0 || rng() < Math.exp(-delta / T)) {
          for (let l = i + 1, r = j; l < r; l++, r--) { const tmp = t[l]; t[l] = t[r]; t[r] = tmp }
          s.L += delta; s.acc++
          if (s.L < s.bestL - 1e-12) { s.bestL = s.L; s.best.set(t) }
        }
        s.k++
        if (s.k >= s.nextH) {
          s.hist.push({ k: s.k, L: s.L, best: s.bestL, T, acc: s.tried ? s.acc / s.tried : 0 })
          s.acc = 0; s.tried = 0
          s.nextH = s.k + Math.max(1, Math.floor(s.a.total / 300))
        }
      }
      s.L = tourLength(t, d, n) // убираем накопленную ошибку округления
    },
    snapshot: (s) => ({ tour: Array.from(s.t), best: Array.from(s.best), L: s.L, bestL: s.bestL, T: s.a.T0 * Math.exp((Math.log(s.a.T1 / s.a.T0) * s.k) / s.a.total), hist: s.hist.slice(), nn: s.nn }),
  },
}
