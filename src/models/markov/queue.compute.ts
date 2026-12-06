import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford, histogram } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

/** Формулы M/M/c (Эрланг C). */
export function mmc(lambda: number, mu: number, c: number) {
  const a = lambda / mu, rho = a / c
  if (rho >= 1) return { rho, stable: false as const }
  let sum = 0, term = 1
  for (let k = 0; k < c; k++) { if (k > 0) term *= a / k; sum += term }
  const last = (term * a) / c / (1 - rho) // a^c / (c! (1−ρ))
  const P0 = 1 / (sum + last)
  const C = last * P0 // вероятность ожидания
  const Lq = (C * rho) / (1 - rho)
  const Wq = Lq / lambda, W = Wq + 1 / mu, L = lambda * W
  return { rho, stable: true as const, P0, C, Lq, Wq, W, L }
}

type Args = { lambda: number; mu: number; c: number; seed: number; warmup: number }
type S = { a: Args; rng: RNG; n: number; t: number; free: Float64Array; W: Welford; Wq: Welford; waited: number; sumSoj: number; t0: number; log: ConvLog; events: number[][]; waits: number[]; lastArrival: number }

export const sims: Record<string, SimDef<Args, S>> = {
  queue: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, t: 0, free: new Float64Array(a.c), W: new Welford(), Wq: new Welford(), waited: 0, sumSoj: 0, t0: 0, log: new ConvLog(1.1), events: [], waits: [], lastArrival: 0 }),
    done: (s) => s.n,
    step(s, k) {
      const { lambda, mu, c, warmup } = s.a
      for (let it = 0; it < k; it++) {
        s.t += s.rng.exp(lambda)
        // FCFS: клиент идёт к серверу, который освободится раньше всех
        let j = 0
        for (let q = 1; q < c; q++) if (s.free[q] < s.free[j]) j = q
        const start = Math.max(s.t, s.free[j])
        const service = s.rng.exp(mu)
        const dep = start + service
        s.free[j] = dep
        s.n++
        if (s.events.length < 600) s.events.push([s.t, start, dep])
        if (s.n === warmup) s.t0 = s.t
        if (s.n > warmup) {
          const wq = start - s.t
          s.W.push(dep - s.t); s.Wq.push(wq)
          if (wq > 0) s.waited++
          s.sumSoj += dep - s.t
          s.lastArrival = s.t
          if (s.waits.length < 30000) s.waits.push(dep - s.t)
          const m = s.n - warmup
          if (s.log.due(m)) s.log.push(m, s.sumSoj / Math.max(1e-9, s.t - s.t0), 0)
        }
      }
    },
    snapshot(s) {
      // траектория числа клиентов в системе по первым событиям
      const ev: [number, number][] = []
      for (const [a, , d] of s.events) { ev.push([a, 1]); ev.push([d, -1]) }
      ev.sort((x, y) => x[0] - y[0])
      let cnt = 0
      const trace: { t: number; N: number }[] = [{ t: 0, N: 0 }]
      const tMax = s.events.length ? s.events[Math.min(s.events.length - 1, 399)][0] : 0
      for (const [t, d] of ev) { if (t > tMax) break; cnt += d; trace.push({ t, N: cnt }) }
      const m = Math.max(1, s.n - s.a.warmup)
      return { n: s.n, W: s.W.mean, Wq: s.Wq.mean, Whalf: s.W.ci95, pWait: s.waited / m, L: s.sumSoj / Math.max(1e-9, s.lastArrival - s.t0), lambdaHat: m / Math.max(1e-9, s.lastArrival - s.t0), history: s.log.history, trace, hist: histogram(s.waits, 40) }
    },
  },
}
