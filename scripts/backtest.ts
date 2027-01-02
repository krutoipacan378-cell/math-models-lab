// Исторический бэктест моделей прогноза. Тот же движок, что на сайте.  Запуск: node scripts/backtest.ts [id ...]
// Прогнозы одного актива не перекрываются: следующий начинается там, где закончился предыдущий.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { crps, CRYPTO, DAILY, fitGarch, logReturns, logScore, race, simulate, stepVol, summarize, terminal, type Garch, type ModelId } from '../src/quant/engine.ts'
import { stretch } from '../src/quant/corrector.ts'
import { blockCi, brier, holm, logLoss, wilson } from '../src/quant/score.ts'

const ASSETS = JSON.parse(readFileSync('src/lib/assets.config.json', 'utf8')).assets as { id: string; name: string; group: string }[]
const OUT = 'public/data/quant', N = 2000, only = process.argv.slice(2)
mkdirSync(OUT + '/bt', { recursive: true })
const TEST0 = Date.UTC(2026, 0, 1) / 1000, MODELS = ['rw', 'garch', 'boot'] as const
const SETUPS: [number, number][] = [[1, 1], [0.5, 1], [1, 2]] // стоп и тейк в долях σ прогноза
const hash = (s: string) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7)
const load = (f: string) => { const b = readFileSync(f), x = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), n = x.length / 6, col = (k: number) => Float64Array.from({ length: n }, (_, i) => x[i * 6 + k]); return { n, t: col(0), h: col(2), l: col(3), c: col(4) } }
type Row = { p: number[]; ls: number[]; cr: number[]; q: number[][] }
const empty = (): Row => ({ p: [], ls: [], cr: [], q: [] }), rd = (x: number, d = 4) => +x.toFixed(d), avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length

const only1 = (a: { id: string }) => !only.length || only.includes(a.id)
const sum: any = existsSync(OUT + '/summary.json') && only.length ? JSON.parse(readFileSync(OUT + '/summary.json', 'utf8')) : { assets: {} }
for (const a of ASSETS.filter(only1)) {
  const crypto = a.group === 'crypto', mode = crypto ? CRYPTO : DAILY, file = `research/data/${a.id}.${crypto ? '5m' : '1d'}.bin`
  if (!existsSync(file)) { sum.assets[a.id] = { skip: 'нет истории цен' }; continue }
  const d = load(file), r = logReturns(d.c); if (crypto) for (let i = 1; i < d.n; i++) if (d.t[i] - d.t[i - 1] !== 300) r[i - 1] = 0 // разрыв в данных не доходность
  const need = crypto ? 8640 : 1000, back = crypto ? 1000 : 1000, t0 = Date.now()
  if (d.n < need + 60) { sum.assets[a.id] = { skip: `мало истории: ${d.n} дней, для проверки нужно ${need + 60}` }; console.log(a.id, 'мало истории', d.n); continue }
  // множитель разброса от ИИ-корректора: каждый посчитан сетью, не видевшей будущего (scripts/corrector.ts run)
  const kf = `research/out/corr_${a.id}.json`, K = existsSync(kf) ? JSON.parse(readFileSync(kf, 'utf8')) as Record<string, [number, number][]> : null
  const hs: any = {}, detail: any = { id: a.id, models: MODELS, h: {} }
  for (const H of mode.horizons) {
    const at: number[] = []
    if (crypto) { for (let i = need; i + H < d.n; i++) if (d.t[i] + 300 >= TEST0 && (d.t[i] + 300) % 7200 === 0 && d.t[i + H] - d.t[i - 108] === (H + 108) * 300) at.push(i) }
    else for (let i = need; i + H < d.n; i += H) at.push(i)
    // тест нейросети снят чуть раньше: моменты, которых в нём нет, убираем у всех моделей, чтобы сравнивать на одном и том же
    const ef0 = `research/out/ergo_test_${a.id}.json`
    if (crypto && existsSync(ef0)) { const have = new Set((JSON.parse(readFileSync(ef0, 'utf8')) as number[][]).map((e) => e[0])), both = at.filter((i) => have.has(d.t[i] + 300)); if (at.length - both.length <= 3) { if (both.length < at.length) console.log(a.id, 'без последних моментов:', at.length - both.length); at.splice(0, at.length, ...both) } }
    const kt = new Map(K?.[H] ?? []), R: Record<string, Row> = { rw: empty(), garch: empty(), boot: empty(), ai: empty() }, y: number[] = [], rc = SETUPS.map(() => ({ said: [0, 0, 0], was: [0, 0, 0] }))
    let g: Garch | null = null, fitted = -1e9
    for (const i of at) {
      if (i - fitted >= (crypto ? 2016 : 60)) { g = fitGarch(r.subarray(i - need, i), !crypto); fitted = i }
      const past = r.slice(i - back, i), x = Math.log(d.c[i + H] / d.c[i]); y.push(x)
      for (const m of MODELS) {
        const P = simulate({ model: m, r: past, H, N, seed: hash(a.id + H + m) ^ i, volWin: mode.vol, garch: g!, mu: g!.mu }), T = terminal(P, H), s = summarize(P, H), o = R[m]
        o.p.push(s.pUp); o.ls.push(logScore(T, x)); o.cr.push(crps(T, x)); o.q.push(s.q)
        if (m === 'garch') {
          { const lk = kt.get(d.t[i] + (crypto ? 300 : 0)) ?? 0, A = lk ? stretch(P.slice(), H, Math.exp(lk), g!.mu) : P, At = lk ? terminal(A, H) : T, z = lk ? summarize(A, H) : s, q = R.ai; q.p.push(z.pUp); q.ls.push(logScore(At, x)); q.cr.push(crps(At, x)); q.q.push(z.q) }
          const sd = (s.q[4] - s.q[2]) / 1.349, sv = stepVol(P, H)
          SETUPS.forEach(([ks, kt], j) => {
            const st = ks * sd, tk = kt * sd, w = race(P, H, 1, st, tk, 0, sv), e = rc[j]; e.said[0] += w.stop; e.said[1] += w.take; e.said[2] += w.none
            let k = 2; for (let h = 1; h <= H; h++) { if (d.l[i + h] / d.c[i] - 1 <= -st) { k = 0; break } if (d.h[i + h] / d.c[i] - 1 >= tk) { k = 1; break } } e.was[k]++
          })
        }
      }
    }
    const n = y.length, t = at.map((i) => d.t[i] + (crypto ? 300 : 0)), names: ModelId[] = [...MODELS, ...(kt.size ? ['ai' as const] : [])], ef = `research/out/ergo_test_${a.id}.json`
    if (crypto && existsSync(ef)) { const by = new Map((JSON.parse(readFileSync(ef, 'utf8')) as number[][]).map((e) => [e[0], e])); if (t.every((v) => by.has(v))) { const o = (R.ergo = empty()); for (const v of t) { const e = by.get(v)!; o.p.push(e[1]); o.ls.push(e[2]); o.cr.push(e[3]); o.q.push(e.slice(4).map((z) => z / 1e6)) } names.push('ergo') } else console.log(a.id, 'Ergodic: моменты не совпали', t.filter((v) => !by.has(v)).length) }
    const up = y.map((v) => v > 0), stat: any = {}
    for (const m of names) {
      const o = R[m], cov = [[2, 4], [1, 5], [0, 6]].map(([l, h]) => { const k = y.filter((v, i) => v >= o.q[i][l] && v <= o.q[i][h]).length; return { k: rd(k / n), ci: wilson(k, n).map((z) => rd(z)), w: rd(avg(o.q.map((q) => Math.expm1(q[h]) - Math.expm1(q[l]))), 5) } })
      const k = y.filter((_, i) => o.p[i] > 0.5 === up[i]).length, edge = blockCi(o.p.map((p, i) => 0.25 - (p - +up[i]) ** 2)), vg = m === 'garch' ? null : blockCi(o.ls.map((v, i) => v - R.garch.ls[i]))
      stat[m] = { brier: rd(brier(o.p, up), 5), logloss: rd(logLoss(o.p, up), 5), ls: rd(avg(o.ls), 4), crps: +avg(o.cr).toPrecision(4), cov, hit: rd(k / n), hitCi: wilson(k, n).map((z) => rd(z)), edge: [edge.mean, edge.lo, edge.hi, edge.p].map((z) => rd(z, 6)), vsGarch: vg && [vg.mean, vg.lo, vg.hi, vg.p].map((z) => rd(z, 5)) }
    }
    hs[H] = { n, from: t[0], to: t[n - 1], up: rd(up.filter(Boolean).length / n), m: stat, race: SETUPS.map(([s, k], j) => ({ s, k, said: rc[j].said.map((z) => rd(z / n)), was: rc[j].was.map((z) => rd(z / n)), ci: rc[j].was.map((z) => wilson(z, n).map((q) => rd(q))) })) }
    detail.h[H] = { t, s: at.map((i) => +d.c[i].toPrecision(7)), r: y.map((v) => Math.round(v * 1e6)), m: Object.fromEntries(names.map((m) => [m, { p: R[m].p.map((v) => rd(v, 3)), ...(m === 'garch' || m === 'ergo' || m === 'ai' ? { q: R[m].q.map((q) => q.map((v) => Math.round(v * 1e5))) } : {}) }])) }
  }
  sum.assets[a.id] = { name: a.name, mode: mode.kind, h: hs, garch: fitGarch(r.slice(-need), !crypto), garchTo: d.t[d.n - 1] }
  const v = hs[mode.def].m.ergo?.vsGarch; sum.assets[a.id].def = v && v[1] > 0 ? 'ergo' : 'garch'; const w = hs[mode.def].m.ai?.vsGarch; if (w && w[1] > 0) sum.assets[a.id].def = 'ai'
  writeFileSync(`${OUT}/bt/${a.id}.json`, JSON.stringify(detail))
  console.log(a.id, ((Date.now() - t0) / 1000).toFixed(0) + ' c', mode.horizons.map((H) => `${H}: n ${hs[H].n} ` + Object.entries(hs[H].m).map(([m, s]: any) => `${m} brier ${s.brier} ls ${s.ls} cov80 ${s.cov[1].k}`).join(' | ')).join('\n    '))
}
// поправка на множественную проверку: все активы и горизонты вместе
const keys: [string, string, string][] = []; for (const [id, x] of Object.entries<any>(sum.assets)) for (const H in x.h ?? {}) for (const m in x.h[H].m) keys.push([id, H, m])
const ps = holm(keys.map(([i, H, m]) => { const e = sum.assets[i].h[H].m[m].edge; return e[0] > 0 ? e[3] / 2 : 1 })); keys.forEach(([i, H, m], k) => { sum.assets[i].h[H].m[m].pHolm = rd(ps[k]) })
sum.made = new Date().toISOString(); sum.paths = N
writeFileSync(OUT + '/summary.json', JSON.stringify(sum))
