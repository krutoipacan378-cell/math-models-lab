import { makeRng, type RNG } from '../../lib/rng'
import { quantile } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

type Args = { p: number; b: number; T: number; fractions: number[]; seed: number }
type S = { a: Args; rng: RNG; n: number; sumLog: Float64Array[]; finals: number[][]; dd: number[]; dd50: number[]; below: number[]; sample: number[][] | null; ruin: number[] }

export const growthRate = (f: number, p: number, b: number) => (f >= 1 ? -Infinity : p * Math.log(1 + f * b) + (1 - p) * Math.log(1 - f))

export const sims: Record<string, SimDef<Args, S>> = {
  kelly: {
    init: (a) => {
      const K = a.fractions.length
      return { a, rng: makeRng(a.seed), n: 0, sumLog: a.fractions.map(() => new Float64Array(a.T + 1)), finals: a.fractions.map(() => []), dd: new Array(K).fill(0), dd50: new Array(K).fill(0), below: new Array(K).fill(0), sample: null, ruin: new Array(K).fill(0) }
    },
    done: (s) => s.n,
    step(s, k) {
      const { p, b, T, fractions } = s.a
      const K = fractions.length
      const lw = new Float64Array(K), peak = new Float64Array(K), maxDD = new Float64Array(K)
      for (let it = 0; it < k; it++) {
        lw.fill(0); peak.fill(0); maxDD.fill(0)
        const rec = s.sample === null
        const sample = rec ? fractions.map(() => [0]) : null
        for (let t = 1; t <= T; t++) {
          const win = s.rng() < p
          for (let j = 0; j < K; j++) {
            const f = fractions[j]
            lw[j] += win ? Math.log(1 + f * b) : Math.log(Math.max(1e-300, 1 - f))
            if (lw[j] > peak[j]) peak[j] = lw[j]
            const d = 1 - Math.exp(lw[j] - peak[j])
            if (d > maxDD[j]) maxDD[j] = d
            s.sumLog[j][t] += lw[j]
            if (sample) sample[j].push(lw[j])
          }
        }
        for (let j = 0; j < K; j++) {
          if (s.finals[j].length < 50000) s.finals[j].push(lw[j])
          s.dd[j] += maxDD[j]
          if (maxDD[j] >= 0.5) s.dd50[j]++
          if (lw[j] < 0) s.below[j]++
          if (lw[j] < Math.log(0.01)) s.ruin[j]++
        }
        if (sample) s.sample = sample
        s.n++
      }
    },
    snapshot(s) {
      const { T } = s.a
      const stride = Math.max(1, Math.floor(T / 400))
      const meanLog: any[] = []
      for (let t = 0; t <= T; t += stride) { const row: any = { t }; s.sumLog.forEach((arr, j) => (row['m' + j] = arr[t] / Math.max(1, s.n) / Math.LN10)); meanLog.push(row) }
      const sample: any[] = []
      if (s.sample) for (let t = 0; t <= T; t += stride) { const row: any = { t }; s.sample.forEach((arr, j) => (row['s' + j] = arr[t] / Math.LN10)); sample.push(row) }
      return {
        n: s.n, meanLog, sample,
        stats: s.a.fractions.map((f, j) => ({
          f, medianFinal: Math.exp(quantile(s.finals[j], 0.5)), q10: Math.exp(quantile(s.finals[j], 0.1)), q90: Math.exp(quantile(s.finals[j], 0.9)),
          avgDD: s.dd[j] / Math.max(1, s.n), pDD50: s.dd50[j] / Math.max(1, s.n), pBelow: s.below[j] / Math.max(1, s.n), pRuin: s.ruin[j] / Math.max(1, s.n),
          growth: s.sumLog[j][T] / Math.max(1, s.n) / T,
        })),
      }
    },
  },
}
