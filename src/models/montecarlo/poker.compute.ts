import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

export const RANKS = '23456789TJQKA'
export const SUITS = 'shdc'
export const SUIT_SYM = ['♠', '♥', '♦', '♣']
export const CATEGORY_NAMES = ['Старшая карта', 'Пара', 'Две пары', 'Сет', 'Стрит', 'Флеш', 'Фул-хаус', 'Каре', 'Стрит-флеш']

export const cardName = (c: number) => RANKS[c % 13] + SUITS[Math.floor(c / 13)]
export function parseCards(text: string): number[] {
  return text.trim().split(/[\s,]+/).filter(Boolean).map((t) => {
    const r = RANKS.indexOf(t[0]?.toUpperCase()), s = SUITS.indexOf(t[1]?.toLowerCase())
    return r >= 0 && s >= 0 ? s * 13 + r : -1
  }).filter((c, i, a) => c >= 0 && a.indexOf(c) === i)
}

const B = 13
function straightTop(mask: number): number {
  for (let top = 12; top >= 4; top--) if (((mask >> (top - 4)) & 31) === 31) return top
  if ((mask & 0b1000000001111) === 0b1000000001111) return 3 // A-2-3-4-5
  return -1
}
function topRanks(mask: number, k: number, out: number[]) {
  for (let r = 12; r >= 0 && out.length < k; r--) if (mask & (1 << r)) out.push(r)
  return out
}
function score(cat: number, ks: number[]) {
  let s = cat
  for (let i = 0; i < 5; i++) s = s * B + (ks[i] ?? 0)
  return s
}

const rc = new Int32Array(13), sc = new Int32Array(4), sm = new Int32Array(4)
/** Оценка лучшей 5-карточной комбинации из 5–7 карт. Больше — сильнее. */
export function evaluate(cards: ArrayLike<number>, len = cards.length): number {
  rc.fill(0); sc.fill(0); sm.fill(0)
  let mask = 0
  for (let i = 0; i < len; i++) {
    const c = cards[i], r = c % 13, s = (c / 13) | 0
    rc[r]++; sc[s]++; sm[s] |= 1 << r; mask |= 1 << r
  }
  let flushSuit = -1
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) flushSuit = s
  if (flushSuit >= 0) {
    const t = straightTop(sm[flushSuit])
    if (t >= 0) return score(8, [t])
  }
  let quad = -1, trips: number[] = [], pairs: number[] = []
  for (let r = 12; r >= 0; r--) {
    if (rc[r] === 4) quad = r
    else if (rc[r] === 3) trips.push(r)
    else if (rc[r] === 2) pairs.push(r)
  }
  if (quad >= 0) return score(7, [quad, ...topRanks(mask & ~(1 << quad), 1, [])])
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const t = trips[0]
    const p = Math.max(trips[1] ?? -1, pairs[0] ?? -1)
    return score(6, [t, p])
  }
  if (flushSuit >= 0) return score(5, topRanks(sm[flushSuit], 5, []))
  const st = straightTop(mask)
  if (st >= 0) return score(4, [st])
  if (trips.length) return score(3, [trips[0], ...topRanks(mask & ~(1 << trips[0]), 2, [])])
  if (pairs.length >= 2) return score(2, [pairs[0], pairs[1], ...topRanks(mask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1, [])])
  if (pairs.length) return score(1, [pairs[0], ...topRanks(mask & ~(1 << pairs[0]), 3, [])])
  return score(0, topRanks(mask, 5, []))
}
export const categoryOf = (s: number) => Math.floor(s / B ** 5)

type Args = { hand: number[]; board: number[]; opponents: number; seed: number }
type S = { a: Args; rng: RNG; n: number; wins: number; ties: number; eq: Welford; log: ConvLog; deck: number[]; cats: number[]; oppCats: number[]; tmp: number[] }

export const sims: Record<string, SimDef<Args, S>> = {
  poker: {
    init(a) {
      const used = new Set([...a.hand, ...a.board])
      const deck: number[] = []
      for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c)
      return { a, rng: makeRng(a.seed), n: 0, wins: 0, ties: 0, eq: new Welford(), log: new ConvLog(), deck, cats: new Array(9).fill(0), oppCats: new Array(9).fill(0), tmp: new Array(7) }
    },
    done: (s) => s.n,
    step(s, k) {
      const { hand, board, opponents } = s.a
      const need = 5 - board.length + 2 * opponents
      const deck = s.deck, D = deck.length, tmp = s.tmp
      for (let it = 0; it < k; it++) {
        for (let i = 0; i < need; i++) { const j = i + s.rng.int(D - i); const t = deck[i]; deck[i] = deck[j]; deck[j] = t }
        // борд = известные + первые (5 − |board|) из колоды
        let p = 0
        for (let i = 0; i < board.length; i++) tmp[2 + i] = board[i]
        for (let i = board.length; i < 5; i++) tmp[2 + i] = deck[p++]
        tmp[0] = hand[0]; tmp[1] = hand[1]
        const hero = evaluate(tmp, 7)
        s.cats[categoryOf(hero)]++
        let best = -1, nBest = 0
        for (let o = 0; o < opponents; o++) {
          tmp[0] = deck[p++]; tmp[1] = deck[p++]
          const v = evaluate(tmp, 7)
          if (o === 0) s.oppCats[categoryOf(v)]++
          if (v > best) { best = v; nBest = 1 } else if (v === best) nBest++
        }
        let e = 0
        if (hero > best) { s.wins++; e = 1 } else if (hero === best) { s.ties++; e = 1 / (nBest + 1) }
        s.eq.push(e)
        s.n++
        if (s.log.due(s.n)) s.log.push(s.n, s.eq.mean, s.eq.ci95)
      }
    },
    snapshot: (s) => ({ n: s.n, wins: s.wins, ties: s.ties, equity: s.eq.mean, half: s.eq.ci95, history: s.log.history, cats: s.cats.slice(), oppCats: s.oppCats.slice() }),
  },
}
