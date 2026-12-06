/** Seeded PRNG: mulberry32 + helpers. Deterministic for a given seed. */
export type RNG = {
  (): number
  normal(): number
  int(n: number): number
  exp(rate: number): number
  seed: number
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function makeRng(seed: number): RNG {
  const u = mulberry32(seed)
  let spare: number | null = null
  const r = (() => u()) as RNG
  r.seed = seed
  r.normal = () => {
    if (spare !== null) { const s = spare; spare = null; return s }
    let x = 0, y = 0, s = 0
    do { x = u() * 2 - 1; y = u() * 2 - 1; s = x * x + y * y } while (s >= 1 || s === 0)
    const m = Math.sqrt((-2 * Math.log(s)) / s)
    spare = y * m
    return x * m
  }
  r.int = (n: number) => Math.floor(u() * n)
  r.exp = (rate: number) => -Math.log(1 - u()) / rate
  return r
}

/** Hash a sub-stream seed from a base seed and an index (for reproducible per-path RNGs). */
export function subSeed(seed: number, i: number): number {
  let h = (seed ^ 0x9e3779b9) + i * 0x85ebca6b
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return (h ^ (h >>> 16)) >>> 0
}

export function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}
