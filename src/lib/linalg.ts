/** Small dense linear algebra helpers (row-major number[][]). */
export type Mat = number[][]
export type Vec = number[]

export const zeros = (r: number, c: number): Mat => Array.from({ length: r }, () => new Array(c).fill(0))
export const identity = (n: number): Mat => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
export const transpose = (A: Mat): Mat => A[0].map((_, j) => A.map((row) => row[j]))
export function matMul(A: Mat, B: Mat): Mat {
  const r = A.length, c = B[0].length, k = B.length
  const C = zeros(r, c)
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) { let s = 0; for (let t = 0; t < k; t++) s += A[i][t] * B[t][j]; C[i][j] = s }
  return C
}
export const matVec = (A: Mat, x: Vec): Vec => A.map((row) => row.reduce((s, a, j) => s + a * x[j], 0))
export const vecMat = (x: Vec, A: Mat): Vec => A[0].map((_, j) => x.reduce((s, xi, i) => s + xi * A[i][j], 0))
export const dot = (a: Vec, b: Vec) => a.reduce((s, x, i) => s + x * b[i], 0)

/** Cholesky decomposition A = L Lᵀ for symmetric positive-definite A. Throws if not SPD. */
export function cholesky(A: Mat): Mat {
  const n = A.length
  const L = zeros(n, n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j]
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]
      if (i === j) {
        if (s <= 1e-12) throw new Error('Матрица не положительно определена')
        L[i][j] = Math.sqrt(s)
      } else L[i][j] = s / L[j][j]
    }
  }
  return L
}

/** Solve A x = b by Gaussian elimination with partial pivoting. Returns null if singular. */
export function solve(A: Mat, b: Vec): Vec | null {
  const n = A.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

export function inverse(A: Mat): Mat | null {
  const n = A.length
  const cols: Vec[] = []
  for (let j = 0; j < n; j++) {
    const e = new Array(n).fill(0); e[j] = 1
    const x = solve(A, e)
    if (!x) return null
    cols.push(x)
  }
  return transpose(cols)
}

/** Dominant left eigenvector πP = π of a stochastic matrix via power iteration (normalized to sum 1). */
export function stationaryDistribution(P: Mat, iters = 10000, tol = 1e-13): { pi: Vec; iterations: number } {
  const n = P.length
  // Lazy chain (P+I)/2 has the same stationary distribution and converges for periodic chains too.
  let pi = new Array(n).fill(1 / n)
  for (let it = 1; it <= iters; it++) {
    const next = vecMat(pi, P).map((v, i) => 0.5 * v + 0.5 * pi[i])
    const s = next.reduce((a, b) => a + b, 0)
    for (let i = 0; i < n; i++) next[i] /= s
    const diff = next.reduce((m, v, i) => Math.max(m, Math.abs(v - pi[i])), 0)
    pi = next
    if (diff < tol) return { pi, iterations: it }
  }
  return { pi, iterations: iters }
}

/** Generic power iteration for dominant eigenpair of A (right eigenvector). */
export function powerIteration(A: Mat, iters = 1000): { value: number; vector: Vec } {
  let v = new Array(A.length).fill(1)
  let lambda = 0
  for (let i = 0; i < iters; i++) {
    const w = matVec(A, v)
    const norm = Math.hypot(...w)
    if (norm === 0) break
    lambda = dot(v, w) / dot(v, v)
    v = w.map((x) => x / norm)
  }
  return { value: lambda, vector: v }
}
