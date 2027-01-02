// ИИ-корректор Монте-Карло: обучение и честная проверка «шагом вперёд». Запуск: node scripts/corrector.ts feat <id> | val | run
// Каждый прогноз проверки сделан сетью, которая училась только на исходах, известных до этого момента.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { CRYPTO, DAILY, fitGarch, lgamma, logReturns, type Garch } from '../src/quant/engine.ts'
import { look, MIN, run, type Net } from '../src/quant/corrector.ts'
import { makeRng } from '../src/lib/rng.ts'

const ASSETS = (JSON.parse(readFileSync('src/lib/assets.config.json', 'utf8')).assets as { id: string; group: string }[]), OUT = 'research/out/'
const load = (f: string) => { const b = readFileSync(f), x = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), n = x.length / 6; return { n, t: Float64Array.from({ length: n }, (_, i) => x[i * 6]), c: Float64Array.from({ length: n }, (_, i) => x[i * 6 + 4]) } }
const [cmd, arg] = process.argv.slice(2)

/** Форма итога GARCH через H шагов [степени свободы, ширина] при ν = NU: снята с самих симуляций (research/shape.ts), без взгляда на исходы. */
const NU = [2.3, 2.6, 3, 3.5, 4, 5, 6, 8, 12, 30], FORM: Record<number, [number, number][]> = {
  1: [[2.3, 0.99], [2.59, 1], [2.94, 1.01], [3.44, 1], [3.92, 1], [4.86, 1], [5.77, 1], [7.7, 1], [11.36, 1], [26.17, 1]],
  5: [[3.12, 0.78], [3.54, 0.9], [4.27, 0.95], [5.14, 0.97], [5.96, 0.98], [7.38, 0.99], [8.9, 0.99], [11.19, 0.99], [14.11, 0.99], [18.49, 0.99]],
  20: [[3.25, 0.76], [3.54, 0.91], [4.09, 0.97], [4.87, 0.99], [5.45, 1], [6.67, 1], [7.58, 1], [8.77, 1], [10.14, 1], [11.84, 1]],
  24: [[3.03, 0.72], [3.25, 0.88], [3.65, 0.95], [4.16, 0.98], [4.66, 0.99], [5.37, 1], [5.94, 1], [6.77, 1], [7.58, 1], [8.64, 1]],
}
function shape(H: number, nu: number): [number, number] { const x = Math.max(NU[0], Math.min(NU[NU.length - 1], nu)); let k = 0; while (k < NU.length - 2 && x > NU[k + 1]) k++; const u = (x - NU[k]) / (NU[k + 1] - NU[k]), [a, b] = [FORM[H][k], FORM[H][k + 1]]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] }

/* строка: t (момент прогноза, с), te (конец срока, с), y = (ход − дрейф) / σ GARCH, признаки; между y и признаками форма распределения */
if (cmd === 'feat') for (const a of ASSETS.filter((x) => x.id === arg)) {
  const cr = a.group === 'crypto', mode = cr ? CRYPTO : DAILY, file = `research/data/${a.id}.${cr ? '5m' : '1d'}.bin`, need = cr ? 8640 : 1000, d = load(file), r = logReturns(d.c)
  if (cr) for (let i = 1; i < d.n; i++) if (d.t[i] - d.t[i - 1] !== 300) r[i - 1] = 0
  for (const H of mode.horizons) {
    const rows: number[] = []; let g: Garch | null = null, fit = -1e9, dim = 0
    for (let i = need; i + H < d.n; i += 1) {
      if (cr && (d.t[i] + 300) % 3600 !== 0) continue
      if (i - fit >= (cr ? 2016 : 60)) { g = fitGarch(r.subarray(i - need, i), !cr); fit = i }
      if (cr && d.t[i + H] - d.t[i - MIN] !== (H + MIN) * 300) continue
      const t = d.t[i] + (cr ? 300 : 0), s = look(r.subarray(i - MIN, i), t * 1000, g!, H, mode.kind, a.group)!, y = (Math.log(d.c[i + H] / d.c[i]) - g!.mu * H) / s.sd
      dim = s.x.length; rows.push(t, d.t[i + H] + (cr ? 300 : 0), y, ...shape(H, g!.nu), ...s.x)
    }
    const f = new Float64Array(rows.length + 1); f[0] = dim + 5; f.set(rows, 1); writeFileSync(`${OUT}cf_${a.id}_${H}.bin`, new Uint8Array(f.buffer)); console.log(a.id, H, rows.length / (dim + 5))
  }
}

type Set = { id: string; H: number; t: Float64Array; te: Float64Array; y: Float64Array; nu: Float64Array; c: Float64Array; x: Float64Array; d: number; n: number }
const read = (id: string, H: number): Set | null => { const p = `${OUT}cf_${id}_${H}.bin`; if (!existsSync(p)) return null; const b = readFileSync(p), f = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), k = f[0], n = (f.length - 1) / k, d = k - 5, col = (j: number) => Float64Array.from({ length: n }, (_, i) => f[1 + i * k + j]), x = new Float64Array(n * d); for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) x[i * d + j] = f[1 + i * k + 5 + j]; return { id, H, t: col(0), te: col(1), y: col(2), nu: col(3), c: col(4), x, d, n } }
/** Логарифм плотности Стьюдента с единичной дисперсией, растянутой в k раз. */
const tll = (y: number, lk: number, [nu, c]: [number, number]) => { lk += Math.log(c); const z = y * Math.exp(-lk); return lgamma((nu + 1) / 2) - lgamma(nu / 2) - 0.5 * Math.log(Math.PI * (nu - 2)) - lk - ((nu + 1) / 2) * Math.log(1 + (z * z) / (nu - 2)) }
const OD: Opt = { h: 16, epochs: 4, lr: 0.004, l2: 1e-4, half: 0 }
type Opt = { h: number; epochs: number; lr: number; l2: number; half: number } // half: период полузабывания старых примеров, лет (0 = не забывать)
/** Обучение на исходах, известных к моменту T. */
function train(S: Set[], T: number, o: Opt, seed = 1): Net | null {
  const d = S[0].d, h = o.h, rng = makeRng(seed), idx: number[] = []; S.forEach((s, k) => { for (let i = 0; i < s.n && s.te[i] < T; i++) idx.push(k * 1e7 + i) }); const N = idx.length; if (N < 3000) return null
  const mean = new Array<number>(d).fill(0), std = new Array<number>(d).fill(0); for (const q of idx) { const s = S[Math.floor(q / 1e7)], i = q % 1e7; for (let j = 0; j < d; j++) { const v = s.x[i * d + j]; mean[j] += v / N; std[j] += (v * v) / N } } for (let j = 0; j < d; j++) std[j] = Math.sqrt(Math.max(0, std[j] - mean[j] ** 2)) || 1; for (let j = 0; j < d; j++) if (std[j] < 1e-6) std[j] = 1
  const P = h * (d + 1) + h + 1, w = new Float64Array(P), m = new Float64Array(P), v = new Float64Array(P), G = new Float64Array(P), a = new Float64Array(h), xs = new Float64Array(d)
  for (let j = 0; j < h; j++) for (let i = 0; i < d; i++) w[j * (d + 1) + i] = rng.normal() / Math.sqrt(d)
  const B = 256; let step = 0; const total = Math.ceil(N / B) * o.epochs
  for (let e = 0; e < o.epochs; e++) {
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)), z = idx[i]; idx[i] = idx[j]; idx[j] = z }
    for (let b = 0; b < N; b += B) {
      G.fill(0); let W = 0
      for (let q = b; q < Math.min(N, b + B); q++) {
        const s = S[Math.floor(idx[q] / 1e7)], i = idx[q] % 1e7, nu = s.nu[i], sc = s.c[i], wt = o.half ? 0.5 ** ((T - s.t[i]) / 31557600 / o.half) : 1; W += wt; let out = w[P - 1]
        for (let j = 0; j < d; j++) xs[j] = (s.x[i * d + j] - mean[j]) / std[j]
        for (let j = 0; j < h; j++) { let u = w[j * (d + 1) + d]; for (let k = 0; k < d; k++) u += w[j * (d + 1) + k] * xs[k]; a[j] = Math.tanh(u); out += w[h * (d + 1) + j] * a[j] }
        const lk = Math.tanh(out), z2 = ((s.y[i] / sc) * Math.exp(-lk)) ** 2, g = wt * (1 - ((nu + 1) * z2) / (nu - 2 + z2)) * (1 - lk * lk) // d(−ll)/d out
        G[P - 1] += g; for (let j = 0; j < h; j++) { G[h * (d + 1) + j] += g * a[j]; const gj = g * w[h * (d + 1) + j] * (1 - a[j] * a[j]); for (let k = 0; k < d; k++) G[j * (d + 1) + k] += gj * xs[k]; G[j * (d + 1) + d] += gj }
      }
      step++; const lr = o.lr * 0.5 * (1 + Math.cos((Math.PI * step) / total)); for (let p = 0; p < P; p++) { const g = G[p] / (W || 1) + o.l2 * w[p]; m[p] = 0.9 * m[p] + 0.1 * g; v[p] = 0.999 * v[p] + 0.001 * g * g; w[p] -= (lr * (m[p] / (1 - 0.9 ** step))) / (Math.sqrt(v[p] / (1 - 0.999 ** step)) + 1e-8) }
    }
  }
  const f = (x: number) => +x.toPrecision(5); return { d, h, w: Array.from(w, f), mean: mean.map(f), std: std.map(f) }
}
const sec = (y: number, m = 0) => Date.UTC(y, m, 1) / 1000
/** Шаг вперёд: сеть для отрезка [cut k, cut k+1) училась на всём, что закончилось до cut k. */
function walk(S: Set[], cuts: number[], end: number, o: Opt, seeds = [1]) { const K = S.map((s) => new Float64Array(s.n)), use = S.map((s) => new Uint8Array(s.n)); let last: Net[] = []; cuts.forEach((c, k) => { const nets = seeds.map((z) => train(S, c, o, z)); const e = cuts[k + 1] ?? end; if (nets[0]) last = nets as Net[]; S.forEach((s, j) => { for (let i = 0; i < s.n; i++) if (s.t[i] >= c && s.t[i] < e) { use[j][i] = 1; if (nets[0]) { const x = s.x.subarray(i * s.d, (i + 1) * s.d); for (const n of nets) K[j][i] += run(n!, x) / nets.length } } }) }); return { K, use, last } }
function report(S: Set[], w: ReturnType<typeof walk>, skip: (s: Set, i: number) => boolean = () => false) { const o: string[] = []; let A = 0, B = 0, n = 0; S.forEach((s, j) => { let a = 0, b = 0, m = 0, q = 0, k0 = 0; for (let i = 0; i < s.n; i++) if (w.use[j][i] && !skip(s, i)) { a += tll(s.y[i], 0, [s.nu[i], s.c[i]]); b += tll(s.y[i], w.K[j][i], [s.nu[i], s.c[i]]); q += w.K[j][i]; k0++; m++ } void k0; if (m) { o.push(`${s.id} ${((b - a) / m).toFixed(4)}`); A += a; B += b; n += m } void q }); return `${((B - A) / n).toFixed(4)} (n ${n}) | ${o.join(' ')}` }
const CR = ASSETS.filter((a) => a.group === 'crypto').map((a) => a.id), DY = ASSETS.filter((a) => a.group !== 'crypto').map((a) => a.id), sets = (ids: string[], H: number) => ids.map((i) => read(i, H)).filter((s): s is Set => !!s && s.n > 0)
if (cmd === 'val') {
  // выбор настроек только на прошлом: монеты 2024–2025, дневные до 2016 года
  if (arg !== 'days') {
  const V: [string, Opt][] = [['h32 3г', { h: 32, epochs: 6, lr: 0.004, l2: 1e-4, half: 3 }], ['h32 1,5г', { h: 32, epochs: 6, lr: 0.004, l2: 1e-4, half: 1.5 }], ['h16 1,5г', { h: 16, epochs: 6, lr: 0.004, l2: 1e-4, half: 1.5 }]]
  const C = sets(CR, 24); for (const [n, o] of V) console.log('монеты', n, report(C, walk(C, [sec(2024), sec(2024, 6), sec(2025), sec(2025, 6)], sec(2026), o))) }
  for (const H of DAILY.horizons) { const D = sets(DY, H); for (const [n, o] of [['h16', OD], ['h8 l2', { ...OD, h: 8, l2: 1e-3 }], ['h16 2 эпохи', { ...OD, epochs: 2 }], ['h16 15л', { ...OD, half: 15 }]] as [string, Opt][]) console.log('дни', H, n, report(D, walk(D, [1985, 1990, 1995, 2000, 2004, 2008, 2012].map((y) => sec(y)), sec(2016), o))) }
}
if (cmd === 'run') {
  // настройки заморожены по 'val'. Монеты: 2026 год, сеть переучивается каждый месяц. Дни: каждый год с 1970-го.
  const OC: Opt = { h: 32, epochs: 6, lr: 0.004, l2: 1e-4, half: 1.5 }, SEEDS = [1, 2, 3], ks: Record<string, Record<string, [number, number][]>> = {}, old = arg === 'days' ? JSON.parse(readFileSync('public/data/quant/ai.json', 'utf8')) : null, nets: Record<string, Net[]> = old ? { 24: old.nets[24] } : {}, stat: any = old ? { 24: old.samples[24] } : {} // days: сеть монет не трогаем
  let end = old?.to ?? 0
  for (const H of old ? DAILY.horizons : [24, ...DAILY.horizons]) {
    const cr = H === 24, S = sets(cr ? CR : DY, H), last = Math.max(...S.map((s) => s.te[s.n - 1])) + 1; end = Math.max(end, last)
    const cuts = cr ? Array.from({ length: 12 }, (_, m) => sec(2026, m)).filter((t) => t < last) : Array.from({ length: 57 }, (_, y) => sec(1970 + y)), w = walk(S, cuts, last, cr ? OC : OD, SEEDS)
    console.log(H, 'проверка', report(S, w)); if (!cr) console.log(H, 'с 2016', report(S, w, (s, i) => s.t[i] < sec(2016)))
    S.forEach((s, j) => { const o: [number, number][] = []; for (let i = 0; i < s.n; i++) if (w.use[j][i]) o.push([s.t[i], +w.K[j][i].toFixed(4)]); (ks[s.id] ??= {})[H] = o })
    nets[H] = SEEDS.map((z) => train(S, last, cr ? OC : OD, z)!); stat[H] = S.reduce((n, s) => n + s.n, 0)
  }
  for (const id in ks) writeFileSync(`${OUT}corr_${id}.json`, JSON.stringify(ks[id]))
  writeFileSync('public/data/quant/ai.json', JSON.stringify({ made: new Date().toISOString(), to: end, samples: stat, nets })); console.log('готово', stat)
}
