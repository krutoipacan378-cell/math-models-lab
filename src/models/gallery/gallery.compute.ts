import { compile, complex, type Complex } from 'mathjs'
import type { TaskFn } from '../../worker/protocol'

/** Тяжёлые вычисления 3D-галереи — выполняются в Web Worker. */
type C = [number, number]
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const div = (a: C, b: C): C => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d] }
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]]
const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]]
const cexp = (a: C): C => { const e = Math.exp(a[0]); return [e * Math.cos(a[1]), e * Math.sin(a[1])] }
const csin = (a: C): C => [Math.sin(a[0]) * Math.cosh(a[1]), Math.cos(a[0]) * Math.sinh(a[1])]
const cpow = (a: C, b: C): C => { const r = Math.hypot(a[0], a[1]); if (r === 0) return [0, 0]; const lr = Math.log(r), th = Math.atan2(a[1], a[0]); return cexp([b[0] * lr - b[1] * th, b[0] * th + b[1] * lr]) }

export const PRESET_F: Record<string, (z: C) => C> = {
  sq: (z) => mul(z, z),
  inv: (z) => div([1, 0], z),
  sin: csin,
  exp: cexp,
  mob: (z) => { const z2 = mul(z, z); return div(sub(z2, [1, 0]), add(z2, [1, 0])) },
}

/** Сетка f(z) на квадрате [−R, R]²: модуль и аргумент. */
const complexGrid: TaskFn = ({ fn, expr, R, n, cx = 0, cy = 0 }: { fn: string; expr: string; R: number; n: number; cx?: number; cy?: number }) => {
  let f: (z: C) => C
  if (fn === 'custom') {
    const code = compile(expr)
    f = (z) => { const v = code.evaluate({ z: complex(z[0], z[1]), i: complex(0, 1) }) as Complex | number; return typeof v === 'number' ? [v, 0] : [v.re, v.im] }
  } else f = PRESET_F[fn] ?? PRESET_F.sq
  const abs = new Float32Array(n * n), arg = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const z: C = [cx - R + (2 * R * i) / (n - 1), cy - R + (2 * R * j) / (n - 1)]
    let w: C
    try { w = f(z) } catch { w = [NaN, NaN] }
    abs[j * n + i] = Math.hypot(w[0], w[1]); arg[j * n + i] = Math.atan2(w[1], w[0])
  }
  return { abs, arg, n }
}

// ── Дзета-функция Римана: алгоритм Борвейна для η(s) + функциональное уравнение ──────────
const BW_N = 60
const BW_D = (() => { const d: number[] = []; let s = 0; for (let k = 0; k <= BW_N; k++) { let t = 0; const f = (i: number) => { let r = 1; for (let q = 2; q <= i; q++) r *= q; return r }; t = (BW_N * f(BW_N + k - 1) * 4 ** k) / (f(BW_N - k) * f(2 * k)); s += t; d.push(s) } return d })()
function etaBorwein(s: C): C {
  let acc: C = [0, 0]
  for (let k = 0; k < BW_N; k++) {
    const term = cpow([k + 1, 0], [-s[0], -s[1]]), c = ((k % 2 ? -1 : 1) * (BW_D[k] - BW_D[BW_N])) / BW_D[BW_N]
    acc = add(acc, [term[0] * c, term[1] * c])
  }
  return [-acc[0], -acc[1]]
}
function zetaRight(s: C): C { // Re s > 0
  const twoPow = cpow([2, 0], [1 - s[0], -s[1]])
  return div(etaBorwein(s), sub([1, 0], twoPow))
}
// Комплексная гамма (Ланцош, g = 7)
const LG = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]
function cgamma(z: C): C {
  if (z[0] < 0.5) return div([Math.PI, 0], mul(csin([Math.PI * z[0], Math.PI * z[1]]), cgamma([1 - z[0], -z[1]])))
  const zz: C = [z[0] - 1, z[1]]
  let x: C = [LG[0], 0]
  for (let i = 1; i < 9; i++) x = add(x, div([LG[i], 0], [zz[0] + i, zz[1]]))
  const t: C = [zz[0] + 7.5, zz[1]]
  return mul(mul([Math.sqrt(2 * Math.PI), 0], cpow(t, [zz[0] + 0.5, zz[1]])), mul(cexp([-t[0], -t[1]]), x))
}
export function zeta(s: C): C {
  if (s[0] >= 0.5) return zetaRight(s)
  // ζ(s) = 2^s π^{s−1} sin(πs/2) Γ(1−s) ζ(1−s)
  const one: C = [1 - s[0], -s[1]]
  return mul(mul(mul(cpow([2, 0], s), cpow([Math.PI, 0], [s[0] - 1, s[1]])), csin([Math.PI * s[0] / 2, Math.PI * s[1] / 2])), mul(cgamma(one), zetaRight(one)))
}
const zetaGrid: TaskFn = ({ s0, s1, t0, t1, nx, ny }: { s0: number; s1: number; t0: number; t1: number; nx: number; ny: number }) => {
  const abs = new Float32Array(nx * ny), arg = new Float32Array(nx * ny), line = new Float32Array(ny)
  for (let j = 0; j < ny; j++) {
    const t = t0 + ((t1 - t0) * j) / (ny - 1)
    for (let i = 0; i < nx; i++) {
      const s = s0 + ((s1 - s0) * i) / (nx - 1)
      const w = Math.abs(s - 1) < 1e-6 && Math.abs(t) < 1e-6 ? [Infinity, 0] : zeta([s, t])
      abs[j * nx + i] = Math.hypot(w[0], w[1]); arg[j * nx + i] = Math.atan2(w[1], w[0])
    }
    const w = zeta([0.5, t]); line[j] = Math.hypot(w[0], w[1])
  }
  return { abs, arg, line, nx, ny }
}

// ── Неявные поверхности: marching tetrahedra (вариант marching cubes без больших таблиц) ──────
export const IMPLICIT: Record<string, (x: number, y: number, z: number) => number> = {
  gyroid: (x, y, z) => Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x),
  schwarzP: (x, y, z) => Math.cos(x) + Math.cos(y) + Math.cos(z),
  schwarzD: (x, y, z) => Math.sin(x) * Math.sin(y) * Math.sin(z) + Math.sin(x) * Math.cos(y) * Math.cos(z) + Math.cos(x) * Math.sin(y) * Math.cos(z) + Math.cos(x) * Math.cos(y) * Math.sin(z),
}
const TETS = [[0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6]]
const CORNER = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
const implicitMesh: TaskFn = ({ kind, n, L, iso }: { kind: string; n: number; L: number; iso: number }) => {
  const f = IMPLICIT[kind] ?? IMPLICIT.gyroid
  const N = n + 1, h = (2 * L) / n, val = new Float32Array(N * N * N)
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) val[(k * N + j) * N + i] = f(-L + i * h, -L + j * h, -L + k * h) - iso
  const out: number[] = []
  const P = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] as number[][], V = [0, 0, 0, 0]
  const lerp = (a: number, b: number) => { const t = V[a] / (V[a] - V[b]); return [P[a][0] + t * (P[b][0] - P[a][0]), P[a][1] + t * (P[b][1] - P[a][1]), P[a][2] + t * (P[b][2] - P[a][2])] }
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    for (const t of TETS) {
      let mask = 0
      for (let q = 0; q < 4; q++) {
        const c = CORNER[t[q]], ii = i + c[0], jj = j + c[1], kk = k + c[2]
        V[q] = val[(kk * N + jj) * N + ii]; P[q][0] = -L + ii * h; P[q][1] = -L + jj * h; P[q][2] = -L + kk * h
        if (V[q] < 0) mask |= 1 << q
      }
      if (mask === 0 || mask === 15) continue
      const ins = [0, 1, 2, 3].filter((q) => mask & (1 << q)), outs = [0, 1, 2, 3].filter((q) => !(mask & (1 << q)))
      if (ins.length === 1 || ins.length === 3) {
        const a = ins.length === 1 ? ins[0] : outs[0], o = ins.length === 1 ? outs : ins
        const p1 = lerp(a, o[0]), p2 = lerp(a, o[1]), p3 = lerp(a, o[2])
        out.push(...p1, ...p2, ...p3)
      } else {
        const [a, b] = ins, [c, d] = outs
        const p1 = lerp(a, c), p2 = lerp(a, d), p3 = lerp(b, d), p4 = lerp(b, c)
        out.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4)
      }
    }
  }
  return { pos: new Float32Array(out) }
}

// ── Рельеф множества Мандельброта: сглаженное число итераций до ухода ──────────────
const mandelRelief: TaskFn = ({ cx, cy, R, n, maxIter }: { cx: number; cy: number; R: number; n: number; maxIter: number }) => {
  const h = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x0 = cx - R + (2 * R * i) / (n - 1), y0 = cy - R + (2 * R * j) / (n - 1)
    let x = 0, y = 0, k = 0
    while (k < maxIter && x * x + y * y <= 256) { const t = x * x - y * y + x0; y = 2 * x * y + y0; x = t; k++ }
    h[j * n + i] = k >= maxIter ? maxIter : k + 1 - Math.log2(Math.log(Math.hypot(x, y)))
  }
  return { h, n }
}

// ── Орбитали водорода: выборка точек с плотностью |ψ_nlm|² (метод отбора) ──────────────
function laguerre(n: number, a: number, x: number) { // обобщённый многочлен Лагерра L_n^a(x)
  if (n === 0) return 1
  let l0 = 1, l1 = 1 + a - x
  for (let k = 1; k < n; k++) { const l2 = ((2 * k + 1 + a - x) * l1 - (k + a) * l0) / (k + 1); l0 = l1; l1 = l2 }
  return l1
}
function legendre(l: number, m: number, x: number) { // присоединённый P_l^m(x), m ≥ 0
  let pmm = 1
  const s = Math.sqrt(Math.max(0, 1 - x * x))
  for (let i = 1; i <= m; i++) pmm *= -(2 * i - 1) * s
  if (l === m) return pmm
  let pm1 = x * (2 * m + 1) * pmm
  if (l === m + 1) return pm1
  let pll = 0
  for (let ll = m + 2; ll <= l; ll++) { pll = ((2 * ll - 1) * x * pm1 - (ll + m - 1) * pmm) / (ll - m); pmm = pm1; pm1 = pll }
  return pll
}
/** Вещественная орбиталь: R_nl(r)·P_l^|m|(cosθ)·(cos mφ или sin |m|φ). */
export function psi(n: number, l: number, m: number, x: number, y: number, z: number) {
  const r = Math.hypot(x, y, z), rho = (2 * r) / n
  const R = Math.exp(-rho / 2) * rho ** l * laguerre(n - l - 1, 2 * l + 1, rho)
  const ct = r > 0 ? z / r : 1, ph = Math.atan2(y, x), am = Math.abs(m)
  return R * legendre(l, am, ct) * (m > 0 ? Math.cos(am * ph) : m < 0 ? Math.sin(am * ph) : 1)
}
const hydrogen: TaskFn = ({ n, l, m, count, seed }: { n: number; l: number; m: number; count: number; seed: number }) => {
  let st = seed >>> 0
  const rnd = () => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const Rmax = n * n * 2.6 + 4
  let pmax = 0
  for (let k = 0; k < 40000; k++) { const v = psi(n, l, m, (rnd() * 2 - 1) * Rmax, (rnd() * 2 - 1) * Rmax, (rnd() * 2 - 1) * Rmax); pmax = Math.max(pmax, v * v) }
  pmax *= 1.1
  const pos = new Float32Array(count * 3), sign = new Float32Array(count), dens = new Float32Array(count)
  let got = 0, tries = 0
  while (got < count && tries < count * 4000) {
    tries++
    const x = (rnd() * 2 - 1) * Rmax, y = (rnd() * 2 - 1) * Rmax, z = (rnd() * 2 - 1) * Rmax, v = psi(n, l, m, x, y, z)
    if (rnd() * pmax < v * v) { pos[got * 3] = x; pos[got * 3 + 1] = z; pos[got * 3 + 2] = y; sign[got] = v >= 0 ? 1 : -1; dens[got] = (v * v) / pmax; got++ }
  }
  return { pos: pos.subarray(0, got * 3), sign: sign.subarray(0, got), dens: dens.subarray(0, got), Rmax, got, tries }
}

export const tasks = { 'gallery.complex': complexGrid, 'gallery.zeta': zetaGrid, 'gallery.implicit': implicitMesh, 'gallery.mandel': mandelRelief, 'gallery.hydrogen': hydrogen }
