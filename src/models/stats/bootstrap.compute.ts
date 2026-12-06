import { makeRng, type RNG } from '../../lib/rng'
import { histogram, mean, median, quantile, std } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

export type Stat = 'mean' | 'median' | 'sd' | 'trimmed'
export function statistic(x: ArrayLike<number>, kind: Stat): number {
  if (kind === 'mean') return mean(x)
  if (kind === 'median') return median(x)
  if (kind === 'sd') return std(x)
  const s = Array.from(x).sort((a, b) => a - b), k = Math.floor(s.length * 0.1)
  return mean(s.slice(k, s.length - k))
}

type Args = { data: number[]; stat: Stat; seed: number; conf: number }
type S = { a: Args; rng: RNG; k: number; vals: number[]; buf: Float64Array }

export const sims: Record<string, SimDef<Args, S>> = {
  bootstrap: {
    init: (a) => ({ a, rng: makeRng(a.seed), k: 0, vals: [], buf: new Float64Array(a.data.length) }),
    done: (s) => s.k,
    step(s, k) {
      const d = s.a.data, n = d.length
      for (let it = 0; it < k; it++) {
        for (let i = 0; i < n; i++) s.buf[i] = d[s.rng.int(n)]
        s.vals.push(statistic(s.buf, s.a.stat))
        s.k++
      }
    },
    snapshot(s) {
      const sorted = s.vals.slice().sort((a, b) => a - b)
      const al = (1 - s.a.conf) / 2
      const theta = statistic(s.a.data, s.a.stat)
      const lo = quantile(sorted, al, true), hi = quantile(sorted, 1 - al, true)
      return { k: s.k, theta, lo, hi, basicLo: 2 * theta - hi, basicHi: 2 * theta - lo, se: std(sorted), bias: mean(sorted) - theta, hist: histogram(sorted, 50) }
    },
  },
}
