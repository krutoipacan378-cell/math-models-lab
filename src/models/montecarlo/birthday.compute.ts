import { makeRng } from '../../lib/rng'
import type { SimDef } from '../../worker/protocol'

type Args = { days: number; maxN: number; seed: number }
type S = { a: Args; rng: ReturnType<typeof makeRng>; n: number; first: Uint32Array; seen: Int32Array; stamp: number }

/** Точная вероятность совпадения дня рождения в группе из n человек. */
export function birthdayExact(n: number, days: number) {
  let q = 1
  for (let i = 0; i < n; i++) q *= (days - i) / days
  return 1 - Math.max(0, q)
}

export const sims: Record<string, SimDef<Args, S>> = {
  birthday: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, first: new Uint32Array(a.maxN + 2), seen: new Int32Array(a.days), stamp: 0 }),
    done: (s) => s.n,
    step(s, k) {
      // Одна итерация: добавляем людей по одному до первого совпадения.
      // Если первое совпадение на k-м человеке, то для всех n ≥ k в группе есть совпадение.
      const { days, maxN } = s.a
      for (let it = 0; it < k; it++) {
        const st = ++s.stamp
        let m = 0
        for (; m < maxN; m++) {
          const d = s.rng.int(days)
          if (s.seen[d] === st) break
          s.seen[d] = st
        }
        s.first[m < maxN ? m + 1 : maxN + 1]++ // индекс человека, на котором совпало (1-based)
        s.n++
      }
    },
    snapshot(s) {
      const { maxN, days } = s.a
      const rows: { n: number; mc: number; exact: number; lo: number; hi: number }[] = []
      let cum = 0
      for (let n = 1; n <= maxN; n++) {
        cum += s.first[n]
        const p = s.n ? cum / s.n : 0
        const h = s.n ? 1.96 * Math.sqrt((p * (1 - p)) / s.n) : 0
        rows.push({ n, mc: p, exact: birthdayExact(n, days), lo: p - h, hi: p + h })
      }
      return { trials: s.n, rows }
    },
  },
}
