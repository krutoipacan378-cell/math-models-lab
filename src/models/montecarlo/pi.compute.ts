import { makeRng, type RNG } from '../../lib/rng'
import type { SimDef } from '../../worker/protocol'
import type { ConvPoint } from '../../components/charts'

type Args = { method: 'circle' | 'buffon'; seed: number; needle: number; spacing: number }
type State = {
  a: Args; rng: RNG; n: number; hits: number
  history: ConvPoint[]; nextLog: number
  pts: number[] // дельта точек для отрисовки: x,y,hit | x1,y1,x2,y2,hit
  batchEst: number[] // оценки по пакетам для гистограммы
  batchHits: number; batchN: number
}
const MAX_DRAW = 20000
const BATCH = 1000

function estimate(s: State) {
  if (s.a.method === 'circle') {
    const p = s.hits / s.n
    const se = Math.sqrt((p * (1 - p)) / s.n)
    return { est: 4 * p, lo: 4 * (p - 1.96 * se), hi: 4 * (p + 1.96 * se) }
  }
  // Бюффон: P = 2l/(πt) (l ≤ t) ⇒ π ≈ 2 l n / (t · hits); ДИ — дельта-методом
  const { needle: l, spacing: t } = s.a
  const p = s.hits / s.n
  if (p === 0) return { est: NaN, lo: NaN, hi: NaN }
  const est = (2 * l) / (t * p)
  const se = est * Math.sqrt((1 - p) / (p * s.n))
  return { est, lo: est - 1.96 * se, hi: est + 1.96 * se }
}

export const sims: Record<string, SimDef<Args, State>> = {
  pi: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, hits: 0, history: [], nextLog: 10, pts: [], batchEst: [], batchHits: 0, batchN: 0 }),
    done: (s) => s.n,
    step(s, k) {
      const r = s.rng
      const draw = s.n < MAX_DRAW
      for (let i = 0; i < k; i++) {
        let hit = 0
        if (s.a.method === 'circle') {
          const x = r() * 2 - 1, y = r() * 2 - 1
          hit = x * x + y * y <= 1 ? 1 : 0
          if (draw && s.n < MAX_DRAW) s.pts.push(x, y, hit)
        } else {
          // центр иглы в полосе [0, t), угол θ ∈ [0, π)
          const t = s.a.spacing, l = s.a.needle
          const yc = r() * t * 6 // 6 полос для красоты
          const th = r() * Math.PI
          const dy = (l / 2) * Math.sin(th)
          const y1 = yc - dy, y2 = yc + dy
          hit = Math.floor(y1 / t) !== Math.floor(y2 / t) ? 1 : 0
          if (draw && s.n < MAX_DRAW) {
            const xc = r() * t * 6
            const dx = (l / 2) * Math.cos(th)
            s.pts.push(xc - dx, y1, xc + dx, y2, hit)
          }
        }
        s.hits += hit
        s.batchHits += hit; s.batchN++
        if (s.batchN === BATCH) {
          const p = s.batchHits / BATCH
          s.batchEst.push(s.a.method === 'circle' ? 4 * p : p > 0 ? (2 * s.a.needle) / (s.a.spacing * p) : NaN)
          s.batchHits = 0; s.batchN = 0
        }
        const n = ++s.n
        if (n >= s.nextLog) {
          const e = estimate(s)
          if (isFinite(e.est)) s.history.push({ n, ...e })
          s.nextLog = Math.ceil(s.nextLog * 1.08)
        }
      }
    },
    snapshot(s) {
      const pts = s.pts; s.pts = []
      const e = estimate(s)
      const batch = s.batchEst.slice(-5000)
      return { n: s.n, hits: s.hits, ...e, history: s.history, pts, batch }
    },
  },
}
