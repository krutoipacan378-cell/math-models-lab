import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford, histogram } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

/** Равновесная ставка в аукционе первой цены (ценности U[0,1], резерв r, CRRA-коэффициент ρ ∈ (0,1]). */
export function fpaBid(v: number, n: number, r: number, rho: number) {
  if (v < r) return 0
  // нейтральность к риску: b(v) = v − ∫_r^v (t/v)^{n−1} dt = ((n−1)v^n + r^n) / (n v^{n−1})
  // CRRA u = x^ρ: эффективное число соперников (n−1)/ρ
  const m = (n - 1) / rho
  return v - (v - Math.pow(r, m + 1) / Math.pow(v, m)) / (m + 1)
}
export function expectedRevenue(n: number, r: number) {
  return (2 * n * (1 - Math.pow(r, n + 1))) / (n + 1) - (1 - Math.pow(r, n))
}

type Args = { n: number; r: number; rho: number; seed: number }
type S = { a: Args; rng: RNG; k: number; fpa: Welford; spa: Welford; logF: ConvLog; logS: ConvLog; hf: number[]; hs: number[]; sold: number; surplusF: Welford; surplusS: Welford }

export const sims: Record<string, SimDef<Args, S>> = {
  auction: {
    init: (a) => ({ a, rng: makeRng(a.seed), k: 0, fpa: new Welford(), spa: new Welford(), logF: new ConvLog(), logS: new ConvLog(), hf: [], hs: [], sold: 0, surplusF: new Welford(), surplusS: new Welford() }),
    done: (s) => s.k,
    step(s, k) {
      const { n, r, rho } = s.a
      const v = new Array(n)
      for (let it = 0; it < k; it++) {
        let max1 = -1, max2 = -1, i1 = -1
        for (let i = 0; i < n; i++) { v[i] = s.rng(); if (v[i] > max1) { max2 = max1; max1 = v[i]; i1 = i } else if (v[i] > max2) max2 = v[i] }
        // первая цена: выигрывает высшая ставка, платит её
        let revF = 0, revS = 0
        if (max1 >= r) {
          revF = fpaBid(max1, n, r, rho)
          revS = Math.max(r, max2) // вторая цена: честные ставки, платит max(2-я ставка, резерв)
          s.sold++
          s.surplusF.push(max1 - revF); s.surplusS.push(max1 - revS)
        } else { s.surplusF.push(0); s.surplusS.push(0) }
        s.fpa.push(revF); s.spa.push(revS)
        if (s.hf.length < 40000) { s.hf.push(revF); s.hs.push(revS) }
        s.k++
        if (s.logF.due(s.k)) { s.logF.push(s.k, s.fpa.mean, s.fpa.ci95); s.logS.push(s.k, s.spa.mean, s.spa.ci95) }
      }
    },
    snapshot: (s) => ({ k: s.k, fpa: s.fpa.mean, fpaHalf: s.fpa.ci95, fpaSd: s.fpa.sd, spa: s.spa.mean, spaHalf: s.spa.ci95, spaSd: s.spa.sd, histF: s.logF.history, histS: s.logS.history,
      hF: histogram(s.hf, 40, [0, 1]), hS: histogram(s.hs, 40, [0, 1]), sold: s.sold / Math.max(1, s.k), surF: s.surplusF.mean, surS: s.surplusS.mean }),
  },
}
