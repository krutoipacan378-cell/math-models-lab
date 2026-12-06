import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { tCdf } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

export type Alt = 'two' | 'greater' | 'less'
export function pValue(t: number, df: number, alt: Alt) {
  if (alt === 'greater') return 1 - tCdf(t, df)
  if (alt === 'less') return tCdf(t, df)
  return 2 * (1 - tCdf(Math.abs(t), df))
}
export function sampleT(rng: RNG, n: number, mu: number, sigma: number, mu0: number) {
  let s1 = 0, s2 = 0
  const xs: number[] = []
  for (let i = 0; i < n; i++) { const x = mu + sigma * rng.normal(); xs.push(x); s1 += x; s2 += x * x }
  const m = s1 / n, sd = Math.sqrt(Math.max(0, (s2 - n * m * m) / (n - 1)))
  return { xs, mean: m, sd, t: (m - mu0) / (sd / Math.sqrt(n)) }
}

type Args = { n: number; mu: number; sigma: number; mu0: number; alpha: number; alt: Alt; seed: number }
type S = { a: Args; rng: RNG; k: number; rej: number; log: ConvLog }
export const sims: Record<string, SimDef<Args, S>> = {
  ttest: {
    init: (a) => ({ a, rng: makeRng(a.seed + 1000), k: 0, rej: 0, log: new ConvLog(1.1) }),
    done: (s) => s.k,
    step(s, k) {
      const { n, mu, sigma, mu0, alpha, alt } = s.a
      for (let i = 0; i < k; i++) {
        const r = sampleT(s.rng, n, mu, sigma, mu0)
        if (pValue(r.t, n - 1, alt) < alpha) s.rej++
        s.k++
        if (s.log.due(s.k)) { const p = s.rej / s.k; s.log.push(s.k, p, 1.96 * Math.sqrt((p * (1 - p)) / s.k)) }
      }
    },
    snapshot: (s) => ({ k: s.k, rate: s.rej / Math.max(1, s.k), history: s.log.history }),
  },
}
