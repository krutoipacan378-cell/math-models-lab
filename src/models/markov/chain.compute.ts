import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import type { SimDef } from '../../worker/protocol'

export function parseMatrix(text: string): number[][] {
  return text.trim().split(/\n+/).map((l) => l.trim().split(/[\s,;]+/).map(Number))
}

type Args = { P: number[][]; pi: number[]; seed: number; start: number }
type S = { a: Args; rng: RNG; n: number; state: number; counts: number[]; log: ConvLog; path: number[]; cum: number[][] }

export const sims: Record<string, SimDef<Args, S>> = {
  markov: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, state: a.start, counts: a.P.map(() => 0), log: new ConvLog(1.1), path: [], cum: a.P.map((row) => { let c = 0; return row.map((p) => (c += p)) }) }),
    done: (s) => s.n,
    step(s, k) {
      const m = s.a.P.length
      for (let it = 0; it < k; it++) {
        const u = s.rng() * s.cum[s.state][m - 1]
        let j = 0
        while (j < m - 1 && u > s.cum[s.state][j]) j++
        s.state = j
        s.counts[j]++
        s.n++
        if (s.n <= 60) s.path.push(j)
        if (s.log.due(s.n)) {
          const tv = 0.5 * s.counts.reduce((t, c, i) => t + Math.abs(c / s.n - s.a.pi[i]), 0)
          s.log.push(s.n, tv, 0)
        }
      }
    },
    snapshot: (s) => ({ n: s.n, state: s.state, freq: s.counts.map((c) => c / Math.max(1, s.n)), tv: s.log.history.map((h) => ({ n: h.n, tv: Math.max(h.est, 1e-6), ref: 1 / Math.sqrt(h.n) })), path: s.path }),
  },
}
