import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford, histogram } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

type Args = { theta: number; mu: number; sigma: number; x0: number; T: number; n: number; seed: number }

/** Точная дискретизация процесса Орнштейна–Уленбека. */
export function simulateOU(a: Args, rng: RNG) {
  const dt = a.T / a.n, e = Math.exp(-a.theta * dt), sd = a.sigma * Math.sqrt((1 - e * e) / (2 * a.theta))
  const x = new Float64Array(a.n + 1); x[0] = a.x0
  const z = new Float64Array(a.n)
  for (let i = 0; i < a.n; i++) { z[i] = rng.normal(); x[i + 1] = a.mu + (x[i] - a.mu) * e + sd * z[i] }
  return { x, z, dt }
}
/** Оценка (θ, μ, σ) через регрессию AR(1): x_{t+1} = a + b·x_t + ε. */
export function estimateOU(x: ArrayLike<number>, dt: number) {
  const n = x.length - 1
  let sx = 0, sy = 0, sxx = 0, sxy = 0
  for (let i = 0; i < n; i++) { sx += x[i]; sy += x[i + 1]; sxx += x[i] * x[i]; sxy += x[i] * x[i + 1] }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx)
  const a = (sy - b * sx) / n
  let ss = 0
  for (let i = 0; i < n; i++) { const r = x[i + 1] - a - b * x[i]; ss += r * r }
  const se = Math.sqrt(ss / (n - 2))
  const theta = b > 0 && b < 1 ? -Math.log(b) / dt : NaN
  const mu = a / (1 - b)
  const sigma = se * Math.sqrt((2 * theta) / (1 - b * b))
  return { a, b, theta, mu, sigma, halfLife: Math.log(2) / theta }
}

export const tasks = {
  'ou.path': (a: Args) => {
    const rng = makeRng(a.seed)
    const { x, z, dt } = simulateOU(a, rng)
    // ГБД (без возврата к среднему) с теми же шоками и сопоставимой волатильностью σ/μ
    const sv = a.sigma / Math.max(Math.abs(a.mu), 1e-6)
    const rows: { t: number; ou: number; gbm: number }[] = []
    let g = a.x0
    const stride = Math.max(1, Math.floor(a.n / 1500))
    for (let i = 0; i <= a.n; i++) {
      if (i > 0) g = g * Math.exp(-0.5 * sv * sv * dt + sv * Math.sqrt(dt) * z[i - 1])
      if (i % stride === 0) rows.push({ t: i * dt, ou: x[i], gbm: g })
    }
    return { rows, est: estimateOU(x, dt), hist: histogram(x, 40) }
  },
}

type S = { a: Args; rng: RNG; k: number; th: Welford; m: Welford; sg: Welford; log: ConvLog; ths: number[]; mus: number[] }
export const sims: Record<string, SimDef<Args, S>> = {
  'ou.estimates': {
    init: (a) => ({ a, rng: makeRng(a.seed + 777), k: 0, th: new Welford(), m: new Welford(), sg: new Welford(), log: new ConvLog(1.15), ths: [], mus: [] }),
    done: (s) => s.k,
    step(s, k) {
      for (let i = 0; i < k; i++) {
        const { x, dt } = simulateOU(s.a, s.rng)
        const e = estimateOU(x, dt)
        if (Number.isFinite(e.theta)) { s.th.push(e.theta); s.ths.length < 20000 && s.ths.push(e.theta) }
        s.m.push(e.mu); s.mus.length < 20000 && s.mus.push(e.mu)
        if (Number.isFinite(e.sigma)) s.sg.push(e.sigma)
        s.k++
        if (s.log.due(s.k)) s.log.push(s.k, s.th.mean, s.th.ci95)
      }
    },
    snapshot: (s) => ({ k: s.k, theta: s.th.mean, thetaSd: s.th.sd, mu: s.m.mean, muSd: s.m.sd, sigma: s.sg.mean, history: s.log.history, hTheta: histogram(s.ths, 40), hMu: histogram(s.mus, 40) }),
  },
}
