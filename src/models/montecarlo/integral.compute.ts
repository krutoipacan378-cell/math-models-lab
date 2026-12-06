import { compile } from 'mathjs'
import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

type Args = { expr: string; a: number; b: number; method: 'mean' | 'hitmiss'; seed: number; fmin: number; fmax: number }
type S = { a: Args; f: (x: number) => number; rng: RNG; n: number; w: Welford; hits: number; log: ConvLog; pts: number[]; drawn: number; batch: number[]; bw: Welford }

export function makeFn(expr: string) {
  const c = compile(expr)
  const scope = { x: 0 }
  return (x: number) => { scope.x = x; const v = c.evaluate(scope); return typeof v === 'number' ? v : Number(v) }
}

/** Адаптивный метод Симпсона — «численный» эталон. */
export function adaptiveSimpson(f: (x: number) => number, a: number, b: number, eps = 1e-10, maxDepth = 40): number {
  const fa = f(a), fb = f(b), m = (a + b) / 2, fm = f(m)
  const whole = ((b - a) / 6) * (fa + 4 * fm + fb)
  const rec = (a: number, b: number, fa: number, fm: number, fb: number, whole: number, eps: number, depth: number): number => {
    const m = (a + b) / 2, lm = (a + m) / 2, rm = (m + b) / 2
    const flm = f(lm), frm = f(rm)
    const left = ((m - a) / 6) * (fa + 4 * flm + fm), right = ((b - m) / 6) * (fm + 4 * frm + fb)
    if (depth <= 0 || Math.abs(left + right - whole) <= 15 * eps) return left + right + (left + right - whole) / 15
    return rec(a, m, fa, flm, fm, left, eps / 2, depth - 1) + rec(m, b, fm, frm, fb, right, eps / 2, depth - 1)
  }
  return rec(a, b, fa, fm, fb, whole, eps, maxDepth)
}

export const tasks = {
  'integral.reference': ({ expr, a, b }: { expr: string; a: number; b: number }) => {
    const f = makeFn(expr)
    const value = adaptiveSimpson(f, a, b)
    const N = 400
    const curve: { x: number; y: number }[] = []
    let fmin = Infinity, fmax = -Infinity
    for (let i = 0; i <= N; i++) { const x = a + ((b - a) * i) / N, y = f(x); curve.push({ x, y }); if (isFinite(y)) { fmin = Math.min(fmin, y); fmax = Math.max(fmax, y) } }
    return { value, curve, fmin: Math.min(0, fmin), fmax: Math.max(0, fmax) }
  },
}

export const sims: Record<string, SimDef<Args, S>> = {
  integral: {
    init: (a) => ({ a, f: makeFn(a.expr), rng: makeRng(a.seed), n: 0, w: new Welford(), hits: 0, log: new ConvLog(), pts: [], drawn: 0, batch: [], bw: new Welford() }),
    done: (s) => s.n,
    step(s, k) {
      const { a, b, method, fmin, fmax } = s.a
      const L = b - a, H = fmax - fmin
      for (let i = 0; i < k; i++) {
        const x = a + s.rng() * L
        const fx = s.f(x)
        let sample: number
        if (method === 'mean') {
          sample = L * fx
          if (s.drawn < 4000) { s.pts.push(x, fx, 1); s.drawn++ }
        } else {
          // попадание между осью и кривой со знаком
          const y = fmin + s.rng() * H
          const inside = fx >= 0 ? y >= 0 && y <= fx : y < 0 && y >= fx
          const sign = inside ? (fx >= 0 ? 1 : -1) : 0
          sample = sign * L * H
          if (s.drawn < 8000) { s.pts.push(x, y, inside ? 1 : 0); s.drawn++ }
        }
        s.w.push(sample); s.bw.push(sample)
        if (s.bw.n === 500) { s.batch.push(s.bw.mean); s.bw = new Welford() }
        s.n++
        if (s.log.due(s.n)) s.log.push(s.n, s.w.mean, s.w.ci95)
      }
    },
    snapshot(s) {
      const pts = s.pts; s.pts = []
      return { n: s.n, est: s.w.mean, half: s.w.ci95, sd: s.w.sd, history: s.log.history, pts, batch: s.batch.slice(-4000) }
    },
  },
}
