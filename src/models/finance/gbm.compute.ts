import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford, histogram } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

type Args = { S0: number; mu: number; sigma: number; T: number; steps: number; seed: number }
type S = { a: Args; rng: RNG; n: number; w: Welford; log: ConvLog; finals: number[]; paths: number[][]; sent: number; logW: Welford }

export const sims: Record<string, SimDef<Args, S>> = {
  gbm: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, w: new Welford(), log: new ConvLog(1.1), finals: [], paths: [], sent: 0, logW: new Welford() }),
    done: (s) => s.n,
    step(s, k) {
      const { S0, mu, sigma, T, steps } = s.a
      const dt = T / steps, drift = (mu - 0.5 * sigma * sigma) * dt, vol = sigma * Math.sqrt(dt)
      for (let it = 0; it < k; it++) {
        let x = Math.log(S0)
        const rec = s.paths.length < 120
        const path = rec ? [S0] : null
        for (let i = 0; i < steps; i++) { x += drift + vol * s.rng.normal(); if (path) path.push(Math.exp(x)) }
        const ST = Math.exp(x)
        if (path) s.paths.push(path)
        s.w.push(ST); s.logW.push(x)
        if (s.finals.length < 50000) s.finals.push(ST)
        s.n++
        if (s.log.due(s.n)) s.log.push(s.n, s.w.mean, s.w.ci95)
      }
    },
    snapshot(s) {
      const newPaths = s.paths.slice(s.sent); s.sent = s.paths.length
      const sorted = s.finals.slice().sort((a, b) => a - b)
      const hi = sorted[Math.floor(sorted.length * 0.995)] ?? 1
      return { n: s.n, mean: s.w.mean, half: s.w.ci95, sd: s.w.sd, history: s.log.history, newPaths, hist: histogram(s.finals, 50, [0, hi]),
        q05: sorted[Math.floor(sorted.length * 0.05)], q50: sorted[Math.floor(sorted.length * 0.5)], q95: sorted[Math.floor(sorted.length * 0.95)],
        pLoss: sorted.length ? lowerCount(sorted, s.a.S0) / sorted.length : 0 }
    },
  },
}
function lowerCount(sorted: number[], v: number) { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m } return lo }
