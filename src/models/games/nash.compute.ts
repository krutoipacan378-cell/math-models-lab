import { solve } from '../../lib/linalg'

export type Bimatrix = { A: number[][]; B: number[][] } // A — выигрыш строк (игрок 1), B — столбцов (игрок 2)
export type Equilibrium = { p: number[]; q: number[]; u1: number; u2: number; pure: boolean; support: [number[], number[]] }

export function parseBimatrix(text: string): Bimatrix | { error: string } {
  const lines = text.trim().split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const A: number[][] = [], B: number[][] = []
  for (const line of lines) {
    const cells = line.split(/[\s;|]+/).filter(Boolean)
    const ra: number[] = [], rb: number[] = []
    for (const c of cells) {
      const [a, b] = c.split(',').map((v) => parseFloat(v))
      if (!Number.isFinite(a) || !Number.isFinite(b)) return { error: `Не понял ячейку «${c}». Формат: a,b` }
      ra.push(a); rb.push(b)
    }
    A.push(ra); B.push(rb)
  }
  if (!A.length || A.some((r) => r.length !== A[0].length)) return { error: 'Все строки должны иметь одинаковое число ячеек' }
  return { A, B }
}
export const serializeBimatrix = ({ A, B }: Bimatrix) => A.map((r, i) => r.map((a, j) => `${a},${B[i][j]}`).join(' ')).join('\n')

function subsets(n: number): number[][] {
  const out: number[][] = []
  for (let m = 1; m < 1 << n; m++) { const s: number[] = []; for (let i = 0; i < n; i++) if (m & (1 << i)) s.push(i); out.push(s) }
  return out
}

/**
 * Поиск равновесий Нэша перебором носителей (support enumeration).
 * Для каждой пары носителей одинакового размера решаем условия безразличия и проверяем, что
 * вне носителя нет более выгодных стратегий. Работает для невырожденных игр (и находит многие равновесия вырожденных).
 */
export function findNash({ A, B }: Bimatrix): Equilibrium[] {
  const m = A.length, n = A[0].length
  const eqs: Equilibrium[] = []
  const eps = 1e-9
  for (const I of subsets(m)) for (const J of subsets(n)) {
    if (I.length !== J.length) continue
    const k = I.length
    // q на J: A[i]·q = v для i∈I, Σq = 1. Неизвестные: q_J (k) и v
    const M1: number[][] = [], b1: number[] = []
    for (const i of I) { M1.push([...J.map((j) => A[i][j]), -1]); b1.push(0) }
    M1.push([...J.map(() => 1), 0]); b1.push(1)
    const s1 = solve(M1, b1)
    // p на I: p·B[:,j] = w для j∈J
    const M2: number[][] = [], b2: number[] = []
    for (const j of J) { M2.push([...I.map((i) => B[i][j]), -1]); b2.push(0) }
    M2.push([...I.map(() => 1), 0]); b2.push(1)
    const s2 = solve(M2, b2)
    if (!s1 || !s2 || M1.length !== k + 1) continue
    const q = new Array(n).fill(0), p = new Array(m).fill(0)
    J.forEach((j, t) => (q[j] = s1[t])); I.forEach((i, t) => (p[i] = s2[t]))
    if (q.some((x) => x < -eps) || p.some((x) => x < -eps)) continue
    const v = s1[k], w = s2[k]
    // проверка лучших ответов
    let ok = true
    for (let i = 0; i < m && ok; i++) { const u = A[i].reduce((s, a, j) => s + a * q[j], 0); if (u > v + 1e-7) ok = false }
    for (let j = 0; j < n && ok; j++) { const u = p.reduce((s, pi, i) => s + pi * B[i][j], 0); if (u > w + 1e-7) ok = false }
    if (!ok) continue
    const clean = (x: number[]) => x.map((t) => (Math.abs(t) < 1e-12 ? 0 : t))
    const eq = { p: clean(p), q: clean(q), u1: v, u2: w, pure: k === 1, support: [I, J] as [number[], number[]] }
    if (!eqs.some((e) => e.p.every((x, i) => Math.abs(x - eq.p[i]) < 1e-7) && e.q.every((x, j) => Math.abs(x - eq.q[j]) < 1e-7))) eqs.push(eq)
  }
  return eqs
}

export type Dominance = { player: 1 | 2; dominated: number; by: number; strict: boolean }
export function dominance({ A, B }: Bimatrix): Dominance[] {
  const out: Dominance[] = []
  const m = A.length, n = A[0].length
  for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) if (a !== b) {
    const ge = A[b].every((x, j) => x >= A[a][j]), gt = A[b].every((x, j) => x > A[a][j]), any = A[b].some((x, j) => x > A[a][j])
    if (gt) out.push({ player: 1, dominated: a, by: b, strict: true })
    else if (ge && any) out.push({ player: 1, dominated: a, by: b, strict: false })
  }
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b) {
    const col = (j: number) => B.map((r) => r[j])
    const ca = col(a), cb = col(b)
    if (cb.every((x, i) => x > ca[i])) out.push({ player: 2, dominated: a, by: b, strict: true })
    else if (cb.every((x, i) => x >= ca[i]) && cb.some((x, i) => x > ca[i])) out.push({ player: 2, dominated: a, by: b, strict: false })
  }
  return out
}

/** Итеративное удаление строго доминируемых (чистыми) стратегий. */
export function iesds({ A, B }: Bimatrix) {
  let rows = A.map((_, i) => i), cols = A[0].map((_, j) => j)
  const log: string[] = []
  let changed = true
  while (changed) {
    changed = false
    for (const a of rows) {
      const by = rows.find((b) => b !== a && cols.every((j) => A[b][j] > A[a][j]))
      if (by !== undefined) { log.push(`Игрок 1: стратегия ${a + 1} строго доминируется стратегией ${by + 1} — удаляем`); rows = rows.filter((r) => r !== a); changed = true; break }
    }
    if (changed) continue
    for (const a of cols) {
      const by = cols.find((b) => b !== a && rows.every((i) => B[i][b] > B[i][a]))
      if (by !== undefined) { log.push(`Игрок 2: стратегия ${a + 1} строго доминируется стратегией ${by + 1} — удаляем`); cols = cols.filter((c) => c !== a); changed = true; break }
    }
  }
  return { rows, cols, log }
}

/** Лучшие ответы: для каждого столбца — максимальные строки по A, для каждой строки — максимальные столбцы по B */
export function bestResponses({ A, B }: Bimatrix) {
  const br1 = A[0].map((_, j) => { const mx = Math.max(...A.map((r) => r[j])); return A.map((r, i) => (r[j] === mx ? i : -1)).filter((i) => i >= 0) })
  const br2 = B.map((r) => { const mx = Math.max(...r); return r.map((x, j) => (x === mx ? j : -1)).filter((j) => j >= 0) })
  return { br1, br2 }
}

export const tasks = { 'nash.solve': (text: string) => { const g = parseBimatrix(text); return 'error' in g ? g : { eqs: findNash(g) } } }
