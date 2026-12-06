import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { cholesky } from '../../lib/linalg'
import type { SimDef } from '../../worker/protocol'

export type VarArgs = { w: number[]; mu: number[]; sigma: number[]; corr: number[][]; h: number; alpha: number; dist: 'normal' | 't'; df: number; V: number; seed: number; center: number; scale: number }
const NB = 3000
type S = { a: VarArgs; rng: RNG; n: number; L: number[][]; bins: Float64Array; lo: number; width: number; log: ConvLog; sumL: number }

function riskFromBins(s: S) {
  const target = s.a.alpha * s.n
  let cum = 0, varV = NaN, idx = NB - 1
  for (let i = 0; i < NB; i++) {
    if (cum + s.bins[i] >= target) { const frac = (target - cum) / Math.max(1, s.bins[i]); varV = s.lo + (i + frac) * s.width; idx = i; break }
    cum += s.bins[i]
  }
  // CVaR: среднее потерь ≥ VaR
  let tailN = 0, tailSum = 0
  for (let i = idx; i < NB; i++) {
    const x0 = s.lo + i * s.width, x1 = x0 + s.width
    let cnt = s.bins[i], mid = (x0 + x1) / 2
    if (i === idx) { const f = (x1 - varV) / s.width; cnt *= f; mid = (varV + x1) / 2 }
    tailN += cnt; tailSum += cnt * mid
  }
  return { VaR: varV, CVaR: tailN ? tailSum / tailN : NaN }
}

export const sims: Record<string, SimDef<VarArgs, S>> = {
  var: {
    init(a) {
      const cov = a.corr.map((row, i) => row.map((c, j) => c)) // корреляции → Холецкий для стандартизованных шоков
      const L = cholesky(cov)
      const lo = a.center - 10 * a.scale, width = (20 * a.scale) / NB
      return { a, rng: makeRng(a.seed), n: 0, L, bins: new Float64Array(NB), lo, width, log: new ConvLog(1.12), sumL: 0 }
    },
    done: (s) => s.n,
    step(s, k) {
      const { w, mu, sigma, h, dist, df, V } = s.a
      const m = w.length
      const z = new Array(m), x = new Array(m)
      const tScale = dist === 't' ? Math.sqrt((df - 2) / df) : 1
      for (let it = 0; it < k; it++) {
        for (let i = 0; i < m; i++) z[i] = s.rng.normal()
        let mult = 1
        if (dist === 't') { let chi = 0; for (let j = 0; j < df; j++) { const g = s.rng.normal(); chi += g * g } mult = Math.sqrt(df / chi) * tScale }
        let ret = 0
        for (let i = 0; i < m; i++) {
          let xi = 0
          for (let j = 0; j <= i; j++) xi += s.L[i][j] * z[j]
          x[i] = xi * mult
          ret += w[i] * (mu[i] * h + sigma[i] * Math.sqrt(h) * x[i])
        }
        const loss = -V * ret
        s.sumL += loss
        const b = Math.floor((loss - s.lo) / s.width)
        s.bins[Math.min(NB - 1, Math.max(0, b))]++
        s.n++
        if (s.log.due(s.n) && s.n > 200) { const r = riskFromBins(s); s.log.push(s.n, r.VaR, 0) }
      }
    },
    snapshot(s) {
      const r = riskFromBins(s)
      // агрегируем в 80 столбиков для гистограммы в видимом диапазоне ±5 масштабов
      const lo = s.a.center - 5 * s.a.scale, hi = s.a.center + 5 * s.a.scale
      const AG = 80, aw = (hi - lo) / AG
      const hist = Array.from({ length: AG }, (_, i) => ({ x0: lo + i * aw, x1: lo + (i + 1) * aw, x: lo + (i + 0.5) * aw, count: 0, density: 0 }))
      for (let i = 0; i < NB; i++) { const x = s.lo + (i + 0.5) * s.width; const j = Math.floor((x - lo) / aw); if (j >= 0 && j < AG) hist[j].count += s.bins[i] }
      hist.forEach((b) => (b.density = s.n ? b.count / (s.n * aw) : 0))
      return { n: s.n, ...r, meanLoss: s.sumL / Math.max(1, s.n), hist, history: s.log.history }
    },
  },
}
