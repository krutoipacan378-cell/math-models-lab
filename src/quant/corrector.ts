/**
 * ИИ-корректор Монте-Карло: маленькая нейросеть, которая смотрит на рынок и на последние промахи GARCH
 * и говорит, во сколько раз растянуть или сжать разброс путей. Середину и направление она не трогает.
 * Без DOM: этот же файл исполняют браузер, журнал и обучение (scripts/corrector.ts).
 */
import type { Garch } from './engine.ts'

export const MIN = 700 // столько доходностей нужно, чтобы увидеть рынок и 20 своих последних промахов
const PAST = 20, WIN = { crypto: [6, 12, 24, 72, 288, 700], daily: [3, 5, 10, 22, 66, 250, 700] }
export const GROUPS = ['stock', 'index', 'bond', 'commodity', 'crypto'] as const
export type Kind = 'crypto' | 'daily'
/** σ суммы H шагов по GARCH: от дисперсии следующего шага v0 к долгосрочной. */
export function garchSd(v0: number, g: Garch, H: number) { const p = g.alpha + g.beta, inf = g.omega / Math.max(1e-9, 1 - p); return Math.sqrt(Math.max(1e-16, H * inf + (v0 - inf) * (p < 1 ? (1 - p ** H) / (1 - p) : H))) }
export type Seen = { x: number[]; sd: number; miss: number[]; names: string[] }
/** Что видит нейросеть. r: прошлые доходности, последняя закрыта в момент t (мс). miss: |ход| / σ прошлых прогнозов, последний в конце. */
export function look(r: ArrayLike<number>, t: number, g: Garch, H: number, kind: Kind, group: string): Seen | null {
  const n0 = r.length; if (n0 < MIN) return null
  const o = n0 - MIN, n = MIN, pre = new Float64Array(n + 1), v = new Float64Array(n + 1); let s = 0
  for (let i = 0; i < n; i++) s += r[o + i] ** 2
  v[0] = s / n || 1e-12
  for (let i = 0; i < n; i++) { const e = r[o + i] - g.mu; pre[i + 1] = pre[i] + e * e; v[i + 1] = g.omega + g.alpha * e * e + g.beta * v[i] }
  const sd = garchSd(v[n], g, H), one = sd / Math.sqrt(H), rt = (a: number, b: number) => Math.log((Math.sqrt((pre[b] - pre[a]) / (b - a)) + one * 0.05) / one), x: number[] = [], names: string[] = []
  const add = (k: string, y: number) => { names.push(k); x.push(Number.isFinite(y) ? Math.max(-4, Math.min(4, y)) : 0) }
  for (const w of WIN[kind]) add('vol' + w, rt(n - w, n))
  const miss: number[] = []; let q = 0, l = 0
  for (let k = PAST; k >= 1; k--) { const a = n - k * H, b = a + H; if (a < 50) continue; let m = 0; for (let i = a; i < b; i++) m += r[o + i] - g.mu; const z = Math.abs(m) / garchSd(v[a], g, H); miss.push(z); q += Math.min(z, 4) ** 2; l += Math.log(z + 0.1) }
  add('miss', 0.5 * Math.log((q + 2) / (miss.length + 2))); add('missLog', l / miss.length + 0.6)
  const d = new Date(t)
  if (kind === 'crypto') {
    for (const k of [1, 2, 7]) add('same' + k, k * 288 <= n ? rt(n - k * 288, n - k * 288 + H) : 0) // то же время вчера и позавчера
    const mid = new Date(t + H * 150000), u = (mid.getUTCHours() + mid.getUTCMinutes() / 60) / 24 * 2 * Math.PI, we = mid.getUTCDay() % 6 === 0 ? 1 : 0
    for (const k of [1, 2, 3]) { add('sin' + k, Math.sin(k * u)); add('cos' + k, Math.cos(k * u)) }
    add('weekend', we)
  } else { for (let k = 1; k <= 5; k++) add('day' + k, H === 1 && d.getUTCDay() === k ? 1 : 0); for (const k of GROUPS.slice(0, 4)) add(k, group === k ? 1 : 0) }
  return { x, sd, miss, names }
}
export type Net = { d: number; h: number; w: number[]; mean: number[]; std: number[] }
/** Ответ сети: логарифм множителя разброса, не дальше exp(±1). */
export function run(net: Net, x: ArrayLike<number>) {
  const { d, h, w, mean, std } = net; let out = w[h * (d + 1) + h]
  for (let j = 0; j < h; j++) { let a = w[j * (d + 1) + d]; for (let i = 0; i < d; i++) a += w[j * (d + 1) + i] * ((x[i] - mean[i]) / std[i]); out += w[h * (d + 1) + j] * Math.tanh(a) }
  return Math.tanh(out)
}
/** Растягивает пути вокруг их дрейфа, на месте. */
export function stretch(p: Float32Array, H: number, k: number, mu: number) { for (let i = 0; i < p.length; i++) { const m = mu * ((i % H) + 1); p[i] = m + k * (p[i] - m) } return p }
/** Поправка и её причины: на сколько изменился бы разброс, если бы сеть не видела этой группы признаков. */
export type Fix = { k: number; seen: boolean; parts: { key: string; d: number }[]; miss: number[] }
const PART = (n: string) => (n.startsWith('vol') ? 'vol' : n.startsWith('miss') ? 'miss' : n.startsWith('same') ? 'same' : n.startsWith('sin') || n.startsWith('cos') ? 'hour' : n === 'weekend' || n.startsWith('day') ? 'day' : 'kind')
export function fix(nets: Net[] | undefined, r: ArrayLike<number>, t: number, g: Garch, H: number, kind: Kind, group: string): Fix {
  const s = nets?.length ? look(r, t, g, H, kind, group) : null; if (!s) return { k: 1, seen: false, parts: [], miss: [] }
  const all = (x: number[]) => nets!.reduce((a, n) => a + run(n, x) / nets!.length, 0), lk = all(s.x), keys = [...new Set(s.names.map(PART))].filter((k) => k !== 'kind' && !(k === 'day' && kind === 'daily' && H > 1))
  return { k: Math.exp(lk), seen: true, miss: s.miss, parts: keys.map((key) => ({ key, d: Math.exp(lk - all(s.x.map((v, i) => (PART(s.names[i]) === key ? nets![0].mean[i] : v)))) - 1 })) }
}
