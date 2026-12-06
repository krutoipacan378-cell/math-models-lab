import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import type { SimDef } from '../../worker/protocol'

type Args = { doors: number; opened: number; seed: number }
type S = { a: Args; rng: RNG; n: number; stay: number; sw: number; logS: ConvLog; logW: ConvLog; last: any }

const half = (k: number, n: number) => { const p = k / n; return 1.96 * Math.sqrt((p * (1 - p)) / n) }

export const sims: Record<string, SimDef<Args, S>> = {
  montyhall: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, stay: 0, sw: 0, logS: new ConvLog(), logW: new ConvLog(), last: null }),
    done: (s) => s.n,
    step(s, k) {
      const D = s.a.doors, K = Math.min(s.a.opened, D - 2)
      const r = s.rng
      for (let it = 0; it < k; it++) {
        const car = r.int(D), pick = r.int(D)
        // ведущий открывает K пустых дверей, не трогая выбранную игроком и машину
        const candidates: number[] = []
        for (let d = 0; d < D; d++) if (d !== pick && d !== car) candidates.push(d)
        // частичная перетасовка Фишера–Йетса
        for (let i = 0; i < K; i++) { const j = i + r.int(candidates.length - i); [candidates[i], candidates[j]] = [candidates[j], candidates[i]] }
        const opened = candidates.slice(0, K)
        const closed: number[] = []
        for (let d = 0; d < D; d++) if (d !== pick && !opened.includes(d)) closed.push(d)
        const switchTo = closed[r.int(closed.length)]
        if (pick === car) s.stay++
        if (switchTo === car) s.sw++
        s.n++
        if (it === k - 1) s.last = { car, pick, opened, switchTo }
        if (s.logS.due(s.n)) { s.logS.push(s.n, s.stay / s.n, half(s.stay, s.n)); s.logW.push(s.n, s.sw / s.n, half(s.sw, s.n)) }
      }
    },
    snapshot: (s) => ({ n: s.n, stay: s.stay, sw: s.sw, histS: s.logS.history, histW: s.logW.history, last: s.last }),
  },
}
