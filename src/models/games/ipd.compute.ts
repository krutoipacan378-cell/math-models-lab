import { makeRng, type RNG } from '../../lib/rng'
import type { SimDef } from '../../worker/protocol'

export const STRATS = [
  { id: 'tft', name: 'Tit-for-Tat', desc: 'Начинает с C, затем повторяет прошлый ход соперника' },
  { id: 'alld', name: 'Always Defect', desc: 'Всегда предаёт' },
  { id: 'allc', name: 'Always Cooperate', desc: 'Всегда сотрудничает' },
  { id: 'random', name: 'Random', desc: 'C или D с вероятностью 1/2' },
  { id: 'grim', name: 'Grim Trigger', desc: 'Сотрудничает до первого предательства, потом всегда D' },
  { id: 'pavlov', name: 'Pavlov (WSLS)', desc: 'Выиграл — повторяй, проиграл — меняй ход' },
  { id: 'tf2t', name: 'Tit-for-Two-Tats', desc: 'Мстит только после двух предательств подряд' },
  { id: 'gtft', name: 'Generous TFT', desc: 'Как TFT, но прощает предательство с вероятностью 1/3' },
] as const

type Hist = { my: number[]; op: number[] }
// 1 = сотрудничество (C), 0 = предательство (D)
function decide(id: string, h: Hist, rng: RNG, P: { T: number; R: number; P: number; S: number }, state: { grim: boolean }): number {
  const n = h.my.length
  const last = n ? h.op[n - 1] : 1
  switch (id) {
    case 'tft': return last
    case 'alld': return 0
    case 'allc': return 1
    case 'random': return rng() < 0.5 ? 1 : 0
    case 'grim': if (n && h.op[n - 1] === 0) state.grim = true; return state.grim ? 0 : 1
    case 'pavlov': { if (!n) return 1; const pay = payoff(h.my[n - 1], h.op[n - 1], P); return pay >= P.R ? h.my[n - 1] : 1 - h.my[n - 1] }
    case 'tf2t': return n >= 2 && h.op[n - 1] === 0 && h.op[n - 2] === 0 ? 0 : 1
    case 'gtft': return last === 1 ? 1 : rng() < 1 / 3 ? 1 : 0
  }
  return 1
}
export function payoff(a: number, b: number, P: { T: number; R: number; P: number; S: number }) {
  return a === 1 ? (b === 1 ? P.R : P.S) : b === 1 ? P.T : P.P
}

export function playMatch(i: string, j: string, rounds: number, noise: number, rng: RNG, P: { T: number; R: number; P: number; S: number }) {
  const hi: Hist = { my: [], op: [] }, hj: Hist = { my: [], op: [] }
  const si = { grim: false }, sj = { grim: false }
  let a = 0, b = 0, coop = 0
  for (let r = 0; r < rounds; r++) {
    let x = decide(i, hi, rng, P, si), y = decide(j, hj, rng, P, sj)
    if (noise > 0 && rng() < noise) x = 1 - x
    if (noise > 0 && rng() < noise) y = 1 - y
    a += payoff(x, y, P); b += payoff(y, x, P); coop += x + y
    hi.my.push(x); hi.op.push(y); hj.my.push(y); hj.op.push(x)
  }
  return { a: a / rounds, b: b / rounds, coop: coop / (2 * rounds), movesI: hi.my, movesJ: hj.my }
}

type Args = { ids: string[]; rounds: number; noise: number; seed: number; T: number; R: number; P: number; S: number }
type S = { a: Args; rng: RNG; k: number; mat: number[][]; coop: number[][] }
export const sims: Record<string, SimDef<Args, S>> = {
  ipd: {
    init: (a) => ({ a, rng: makeRng(a.seed), k: 0, mat: a.ids.map(() => a.ids.map(() => 0)), coop: a.ids.map(() => a.ids.map(() => 0)) }),
    done: (s) => s.k,
    step(s, k) {
      const { ids, rounds, noise } = s.a
      for (let it = 0; it < k; it++) {
        for (let i = 0; i < ids.length; i++) for (let j = i; j < ids.length; j++) {
          const m = playMatch(ids[i], ids[j], rounds, noise, s.rng, s.a)
          s.mat[i][j] += m.a; s.coop[i][j] += m.coop
          if (i !== j) { s.mat[j][i] += m.b; s.coop[j][i] += m.coop }
        }
        s.k++
      }
    },
    snapshot: (s) => ({ k: s.k, mat: s.mat.map((r) => r.map((x) => x / Math.max(1, s.k))), coop: s.coop.map((r) => r.map((x) => x / Math.max(1, s.k))) }),
  },
}
