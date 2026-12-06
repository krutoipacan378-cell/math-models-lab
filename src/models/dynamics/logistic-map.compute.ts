/** Логистическое отображение x → r·x·(1−x): бифуркационная диаграмма, показатель Ляпунова, точки бифуркаций. */
type BifArgs = { r0: number; r1: number; x0: number; x1: number; cols: number; rows: number; transient: number; iters: number }

export function bifurcation({ r0, r1, x0, x1, cols, rows, transient, iters }: BifArgs) {
  const dens = new Uint16Array(cols * rows)
  const lyap: { r: number; lambda: number }[] = []
  for (let c = 0; c < cols; c++) {
    const r = r0 + ((c + 0.5) / cols) * (r1 - r0)
    let x = 0.5
    for (let i = 0; i < transient; i++) x = r * x * (1 - x)
    let ls = 0
    for (let i = 0; i < iters; i++) {
      x = r * x * (1 - x)
      ls += Math.log(Math.abs(r * (1 - 2 * x)) + 1e-300)
      if (x >= x0 && x <= x1) {
        const row = Math.floor(((x - x0) / (x1 - x0)) * rows)
        const k = (rows - 1 - Math.min(rows - 1, row)) * cols + c
        if (dens[k] < 65535) dens[k]++
      }
    }
    lyap.push({ r, lambda: ls / iters })
  }
  return { dens, lyap, cols, rows }
}

/** Период аттрактора (1, 2, 4, … 64) или 0, если не найден (хаос). */
export function period(r: number, transient = 1000000, tol = 1e-5): number {
  let x = 0.5
  for (let i = 0; i < transient; i++) x = r * x * (1 - x)
  const orbit: number[] = [x]
  for (let i = 0; i < 128; i++) { x = r * x * (1 - x); orbit.push(x) }
  for (const p of [1, 2, 4, 8, 16, 32, 64]) {
    let ok = true
    for (let i = 0; i < 64 && ok; i++) if (Math.abs(orbit[i + p] - orbit[i]) > tol) ok = false
    if (ok) return p
  }
  return 0
}
/** Бисекцией ищем r, где период становится больше p. */
export function bifurcationPoint(p: number, lo: number, hi: number) {
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2
    const q = period(m)
    if (q !== 0 && q <= p) lo = m; else hi = m
  }
  return (lo + hi) / 2
}

export const tasks = {
  'logmap.bif': bifurcation,
  'logmap.points': () => {
    const r1 = bifurcationPoint(1, 2.8, 3.2)
    const r2 = bifurcationPoint(2, r1 + 1e-4, 3.5)
    const r3 = bifurcationPoint(4, r2 + 1e-4, 3.56)
    const r4 = bifurcationPoint(8, r3 + 1e-5, 3.568)
    return { points: [r1, r2, r3, r4], delta: [(r2 - r1) / (r3 - r2), (r3 - r2) / (r4 - r3)] }
  },
}
