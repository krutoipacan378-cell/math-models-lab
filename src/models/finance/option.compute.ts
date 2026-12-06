import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

type Args = { S: number; K: number; r: number; sigma: number; T: number; type: 'call' | 'put'; antithetic: boolean; seed: number; exact: number }
type S = { a: Args; rng: RNG; n: number; price: Welford; delta: Welford; vega: Welford; log: ConvLog; err: { n: number; err: number }[]; nextErr: number }

export const sims: Record<string, SimDef<Args, S>> = {
  option: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, price: new Welford(), delta: new Welford(), vega: new Welford(), log: new ConvLog(), err: [], nextErr: 10 }),
    done: (s) => s.n,
    step(s, k) {
      const { S, K, r, sigma, T, type, antithetic } = s.a
      const disc = Math.exp(-r * T), drift = (r - 0.5 * sigma * sigma) * T, vol = sigma * Math.sqrt(T)
      const one = (z: number) => {
        const ST = S * Math.exp(drift + vol * z)
        const itm = type === 'call' ? ST > K : ST < K
        const pay = type === 'call' ? Math.max(ST - K, 0) : Math.max(K - ST, 0)
        // pathwise-оценки греков: dPayoff/dS = ±1{ITM}·S_T/S, dS_T/dσ = S_T(√T z − σT)
        const sgn = type === 'call' ? 1 : -1
        return [disc * pay, itm ? disc * sgn * ST / S : 0, itm ? disc * sgn * ST * (Math.sqrt(T) * z - sigma * T) : 0]
      }
      for (let it = 0; it < k; it++) {
        const z = s.rng.normal()
        let v = one(z)
        if (antithetic) { const u = one(-z); v = [(v[0] + u[0]) / 2, (v[1] + u[1]) / 2, (v[2] + u[2]) / 2] }
        s.price.push(v[0]); s.delta.push(v[1]); s.vega.push(v[2])
        s.n++
        if (s.log.due(s.n)) s.log.push(s.n, s.price.mean, s.price.ci95)
        if (s.n >= s.nextErr) { s.err.push({ n: s.n, err: Math.abs(s.price.mean - s.a.exact) }); s.nextErr = Math.ceil(s.nextErr * 1.15) }
      }
    },
    snapshot: (s) => ({ n: s.n, price: s.price.mean, half: s.price.ci95, sd: s.price.sd, delta: s.delta.mean, deltaHalf: s.delta.ci95, vega: s.vega.mean, vegaHalf: s.vega.ci95, history: s.log.history, err: s.err }),
  },
}
