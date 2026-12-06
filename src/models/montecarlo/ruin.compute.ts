import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import type { SimDef } from '../../worker/protocol'
import { histogram } from '../../lib/stats'

type Args = { start: number; target: number; p: number; seed: number; maxSteps: number }
type S = { a: Args; rng: RNG; n: number; ruined: number; durSum: number; log: ConvLog; paths: number[][]; durations: number[]; capped: number; sent: number }

export function ruinExact(i: number, N: number, p: number) {
  const q = 1 - p
  if (Math.abs(p - 0.5) < 1e-12) return { ruin: 1 - i / N, duration: i * (N - i) }
  const r = q / p
  const ruin = (Math.pow(r, i) - Math.pow(r, N)) / (1 - Math.pow(r, N))
  const duration = i / (q - p) - (N / (q - p)) * ((1 - Math.pow(r, i)) / (1 - Math.pow(r, N)))
  return { ruin, duration }
}

export const sims: Record<string, SimDef<Args, S>> = {
  ruin: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, ruined: 0, durSum: 0, log: new ConvLog(), paths: [], durations: [], capped: 0, sent: 0 }),
    done: (s) => s.n,
    step(s, k) {
      const { start, target, p, maxSteps } = s.a
      for (let it = 0; it < k; it++) {
        let x = start, t = 0
        const rec = s.paths.length < 40
        const path = rec ? [x] : null
        while (x > 0 && x < target && t < maxSteps) {
          x += s.rng() < p ? 1 : -1
          t++
          if (path && path.length < 3000) path.push(x)
        }
        if (t >= maxSteps && x > 0 && x < target) s.capped++
        if (x <= 0) s.ruined++
        s.durSum += t
        if (s.durations.length < 50000) s.durations.push(t)
        if (path) s.paths.push(path)
        s.n++
        if (s.log.due(s.n)) { const pr = s.ruined / s.n; s.log.push(s.n, pr, 1.96 * Math.sqrt((pr * (1 - pr)) / s.n)) }
      }
    },
    snapshot(s) {
      const newPaths = s.paths.slice(s.sent); s.sent = s.paths.length
      return { n: s.n, ruined: s.ruined, meanDur: s.durSum / Math.max(1, s.n), history: s.log.history, newPaths, durHist: histogram(s.durations, 40), capped: s.capped }
    },
  },
}
