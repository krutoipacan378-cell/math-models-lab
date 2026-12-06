import { compile } from 'mathjs'
import { makeRng, type RNG } from '../../lib/rng'
import { Welford, exKurtosis, histogram, skewness } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

export type Dist = 'uniform' | 'exponential' | 'bimodal' | 'bernoulli' | 'dice' | 'lognormal' | 'custom'
type Args = { dist: Dist; n: number; seed: number; expr: string; a: number; b: number }

/** Табличный сэмплер по обратной CDF для пользовательской плотности на [a, b]. */
export function customTable(expr: string, a: number, b: number, N = 2000) {
  const c = compile(expr), sc = { x: 0 }
  const xs: number[] = [], cdf: number[] = [0], pdf: number[] = []
  let total = 0
  for (let i = 0; i <= N; i++) { const x = a + ((b - a) * i) / N; sc.x = x; const v = Math.max(0, Number(c.evaluate(sc)) || 0); xs.push(x); pdf.push(v) }
  for (let i = 1; i <= N; i++) { total += ((pdf[i] + pdf[i - 1]) / 2) * ((b - a) / N); cdf.push(total) }
  if (!(total > 0)) throw new Error('Плотность должна быть положительной где-то на [a, b]')
  let m = 0, m2 = 0
  for (let i = 1; i <= N; i++) { const x = (xs[i] + xs[i - 1]) / 2, w = (cdf[i] - cdf[i - 1]) / total; m += x * w; m2 += x * x * w }
  return { xs, cdf: cdf.map((c) => c / total), pdf: pdf.map((p) => p / total), mean: m, sd: Math.sqrt(Math.max(0, m2 - m * m)) }
}

export function moments(a: Args): { mean: number; sd: number } {
  switch (a.dist) {
    case 'uniform': return { mean: 0.5, sd: Math.sqrt(1 / 12) }
    case 'exponential': return { mean: 1, sd: 1 }
    case 'bimodal': return { mean: 0, sd: Math.sqrt(0.25 + 4) } // смесь N(±2, 0.5²)
    case 'bernoulli': return { mean: 0.2, sd: Math.sqrt(0.16) }
    case 'dice': return { mean: 3.5, sd: Math.sqrt(35 / 12) }
    case 'lognormal': return { mean: Math.exp(0.5), sd: Math.sqrt((Math.E - 1) * Math.E) }
    case 'custom': { const t = customTable(a.expr, a.a, a.b); return { mean: t.mean, sd: t.sd } }
  }
}

function makeSampler(a: Args, rng: RNG): () => number {
  switch (a.dist) {
    case 'uniform': return () => rng()
    case 'exponential': return () => rng.exp(1)
    case 'bimodal': return () => (rng() < 0.5 ? -2 : 2) + 0.5 * rng.normal()
    case 'bernoulli': return () => (rng() < 0.2 ? 1 : 0)
    case 'dice': return () => 1 + rng.int(6)
    case 'lognormal': return () => Math.exp(rng.normal())
    case 'custom': {
      const t = customTable(a.expr, a.a, a.b)
      return () => {
        const u = rng(); let lo = 0, hi = t.cdf.length - 1
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.cdf[m] < u) lo = m; else hi = m }
        const f = (u - t.cdf[lo]) / Math.max(1e-12, t.cdf[hi] - t.cdf[lo])
        return t.xs[lo] + f * (t.xs[hi] - t.xs[lo])
      }
    }
  }
}

type S = { a: Args; rng: RNG; draw: () => number; k: number; means: number[]; raw: number[]; w: Welford; mom: { mean: number; sd: number } }
export const sims: Record<string, SimDef<Args, S>> = {
  clt: {
    init(a) { const rng = makeRng(a.seed); return { a, rng, draw: makeSampler(a, rng), k: 0, means: [], raw: [], w: new Welford(), mom: moments(a) } },
    done: (s) => s.k,
    step(s, k) {
      for (let it = 0; it < k; it++) {
        let sum = 0
        for (let i = 0; i < s.a.n; i++) { const x = s.draw(); sum += x; if (s.raw.length < 20000) s.raw.push(x) }
        const m = sum / s.a.n
        s.w.push(m)
        if (s.means.length < 100000) s.means.push(m)
        s.k++
      }
    },
    snapshot(s) {
      const { mean, sd } = s.mom
      const se = sd / Math.sqrt(s.a.n)
      const z = s.means.map((m) => (m - mean) / se)
      return { k: s.k, meanOfMeans: s.w.mean, sdOfMeans: s.w.sd, skew: s.means.length > 10 ? skewness(s.means) : NaN, kurt: s.means.length > 10 ? exKurtosis(s.means) : NaN,
        hz: histogram(z, 50, [-4, 4]), hraw: histogram(s.raw, 50), mom: s.mom }
    },
  },
}

export const tasks = { 'clt.moments': (a: Args) => moments(a) }
