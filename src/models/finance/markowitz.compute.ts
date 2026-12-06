import { makeRng, type RNG } from '../../lib/rng'
import { solve } from '../../lib/linalg'
import type { SimDef } from '../../worker/protocol'

export type Asset = { name: string; mu: number; sigma: number }
export function parseAssets(text: string): Asset[] {
  return text.trim().split(/\n+/).map((l) => l.split(';').map((s) => s.trim())).filter((r) => r.length >= 3)
    .map(([name, mu, sigma]) => ({ name, mu: parseFloat(mu), sigma: parseFloat(sigma) })).filter((a) => Number.isFinite(a.mu) && Number.isFinite(a.sigma))
}
export function parseCorr(text: string, n: number): number[][] {
  const rows = text.trim().split(/\n+/).map((l) => l.trim().split(/[\s,;]+/).map(Number))
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : rows[Math.min(i, j)]?.[Math.max(i, j)] ?? rows[Math.max(i, j)]?.[Math.min(i, j)] ?? 0)))
}
export const covOf = (assets: Asset[], corr: number[][]) => corr.map((r, i) => r.map((c, j) => c * assets[i].sigma * assets[j].sigma))
export const portStats = (w: number[], mu: number[], cov: number[][]) => {
  const m = w.reduce((s, x, i) => s + x * mu[i], 0)
  let v = 0
  for (let i = 0; i < w.length; i++) for (let j = 0; j < w.length; j++) v += w[i] * w[j] * cov[i][j]
  return { mu: m, sigma: Math.sqrt(Math.max(0, v)) }
}

function subsets(n: number) { const out: number[][] = []; for (let m = 1; m < 1 << n; m++) { const s: number[] = []; for (let i = 0; i < n; i++) if (m & (1 << i)) s.push(i); out.push(s) } return out }

/** Портфель минимальной дисперсии без коротких позиций при заданной доходности (точно, перебором активных множеств). */
export function minVarLongOnly(mu: number[], cov: number[][], target: number | null): number[] | null {
  const n = mu.length
  let best: number[] | null = null, bestV = Infinity
  for (const S of subsets(n)) {
    const k = S.length
    const rows: number[][] = [], rhs: number[] = []
    const withTarget = target !== null
    for (let a = 0; a < k; a++) { rows.push([...S.map((j) => 2 * cov[S[a]][j]), 1, ...(withTarget ? [mu[S[a]]] : [])]); rhs.push(0) }
    rows.push([...S.map(() => 1), 0, ...(withTarget ? [0] : [])]); rhs.push(1)
    if (withTarget) { rows.push([...S.map((j) => mu[j]), 0, 0]); rhs.push(target!) }
    const x = solve(rows, rhs)
    if (!x) continue
    const wS = x.slice(0, k)
    if (wS.some((v) => v < -1e-9)) continue
    const w = new Array(n).fill(0); S.forEach((j, t) => (w[j] = Math.max(0, wS[t])))
    const v = portStats(w, mu, cov).sigma
    if (v < bestV - 1e-12) { bestV = v; best = w }
  }
  return best
}
/** Касательный портфель (макс. Шарп) без коротких позиций. */
export function maxSharpeLongOnly(mu: number[], cov: number[][], rf: number): number[] | null {
  let best: number[] | null = null, bestS = -Infinity
  for (const S of subsets(mu.length)) {
    const z = solve(S.map((i) => S.map((j) => cov[i][j])), S.map((i) => mu[i] - rf))
    if (!z) continue
    const sum = z.reduce((a, b) => a + b, 0)
    if (sum <= 0) continue
    const wS = z.map((v) => v / sum)
    if (wS.some((v) => v < -1e-9)) continue
    const w = new Array(mu.length).fill(0); S.forEach((j, t) => (w[j] = Math.max(0, wS[t])))
    const st = portStats(w, mu, cov), sh = (st.mu - rf) / st.sigma
    if (sh > bestS) { bestS = sh; best = w }
  }
  return best
}
/** Граница с разрешёнными короткими позициями (аналитически). */
export function frontierUnconstrained(mu: number[], cov: number[][], targets: number[]) {
  return targets.map((t) => {
    const n = mu.length
    const rows = cov.map((r, i) => [...r.map((c) => 2 * c), 1, mu[i]])
    rows.push([...mu.map(() => 1), 0, 0]); rows.push([...mu, 0, 0])
    const x = solve(rows, [...new Array(n).fill(0), 1, t])
    return x ? portStats(x.slice(0, n), mu, cov).sigma : NaN
  })
}

type Args = { mu: number[]; cov: number[][]; rf: number; seed: number }
type S = { a: Args; rng: RNG; n: number; pts: number[]; bestSharpe: number }
export const sims: Record<string, SimDef<Args, S>> = {
  markowitz: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, pts: [], bestSharpe: -Infinity }),
    done: (s) => s.n,
    step(s, k) {
      const { mu, cov, rf } = s.a
      const n = mu.length
      const w = new Array(n)
      for (let it = 0; it < k; it++) {
        let sum = 0
        const sparse = s.rng() < 0.35
        for (let i = 0; i < n; i++) { w[i] = sparse && s.rng() < 0.4 ? 0 : -Math.log(1 - s.rng()); sum += w[i] }
        if (sum === 0) { w[s.rng.int(n)] = 1; sum = 1 }
        for (let i = 0; i < n; i++) w[i] /= sum
        const st = portStats(w, mu, cov)
        const sh = (st.mu - rf) / st.sigma
        if (sh > s.bestSharpe) s.bestSharpe = sh
        if (s.n < 30000) s.pts.push(st.sigma, st.mu, sh)
        s.n++
      }
    },
    snapshot(s) { const pts = s.pts; s.pts = []; return { n: s.n, pts, bestSharpe: s.bestSharpe } },
  },
}
