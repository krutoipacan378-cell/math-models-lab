// Десять сигналов на всех активах и три совета инвесторов.  Запуск: node scripts/signals.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { blockCi, holm, wilson } from '../src/quant/score.ts'
import { combos, HOLD, SIGNALS, trades, type Bars } from '../src/quant/signals.ts'
const ASSETS = JSON.parse(readFileSync('src/lib/assets.config.json', 'utf8')).assets as { id: string; name: string; group: string }[], OUT = 'public/data/quant/'
const rd = (x: number, d = 6) => (Number.isFinite(x) ? +x.toFixed(d) : null), load = (f: string) => { const b = readFileSync(f), x = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), n = x.length / 6, c = (k: number) => Float64Array.from({ length: n }, (_, i) => x[i * 6 + k]); return { t: c(0), o: c(1), h: c(2), l: c(3), c: c(4), v: c(5), n } }
const FEE = 0.001 // 0,05 % за сторону, рыночные заявки
const out: any = { made: new Date().toISOString(), fee: FEE, signals: SIGNALS.map((s) => ({ id: s.id, name: s.name, rule: s.rule, n: combos(s.grid).length * 6 })), assets: {} }
for (const a of ASSETS) {
  const crypto = a.group === 'crypto', f = `research/data/${a.id}.${crypto ? '5m' : '1d'}.bin`; if (!existsSync(f)) { out.assets[a.id] = { skip: 'нет истории цен' }; continue }
  const b = load(f), step = crypto ? 300 : 0; if (b.n < 500) { out.assets[a.id] = { skip: `мало истории: ${b.n} дней` }; continue }
  const gap = (hold: number) => (crypto ? (i: number) => b.t[i + hold] - b.t[i] === hold * step : undefined), rows: any = {}, t0 = Date.now()
  let volOk = 0; for (let i = 0; i < b.n; i++) if (b.v[i] > 0) volOk++
  for (const s of SIGNALS) {
    if (s.vol && volOk < b.n * 0.9) { rows[s.id] = { skip: 'нет объёма' }; continue }
    const list: any[] = []
    for (const p of combos(s.grid)) { const sig = s.f(b as Bars, p); for (const hold of HOLD[crypto ? 'crypto' : 'daily']) { const { side, r } = trades(b as Bars, sig, hold, gap(hold)), g = side.map((d, i) => d * r[i]), n = g.length; if (n < 30) { list.push({ p, hold, n }); continue } const ci = blockCi(g, 8, 400), w = g.filter((x) => x > 0).length; list.push({ p, hold, n, hit: w / n, hc: wilson(w, n), m: ci.mean, lo: ci.lo, hi: ci.hi, pv: ci.mean > FEE ? blockCi(g.map((x) => x - FEE), 8, 400).p / 2 : 1 }) } }
    rows[s.id] = list
  }
  out.assets[a.id] = { from: b.t[0], to: b.t[b.n - 1], rows }; console.log(a.id, b.n, ((Date.now() - t0) / 1000).toFixed(0) + ' c')
}
// поправка Холма сразу на все варианты всех активов: «заработал после комиссии» засчитывается только с ней
const all: any[] = []; for (const a of Object.values<any>(out.assets)) for (const l of Object.values<any>(a.rows ?? {})) if (Array.isArray(l)) all.push(...l.filter((x) => x.pv !== undefined))
holm(all.map((x) => x.pv)).forEach((p, i) => { all[i].ph = p })
out.tested = all.length; out.raw = all.filter((x) => x.pv < 0.05).length; out.pass = all.filter((x) => x.ph < 0.05).length; out.plus = all.filter((x) => x.m > FEE).length
for (const a of Object.values<any>(out.assets)) for (const k in a.rows ?? {}) { const l = a.rows[k]; if (!Array.isArray(l)) continue
  const e = l.filter((x: any) => x.m !== undefined); if (!e.length) { a.rows[k] = { skip: 'меньше 30 сделок' }; continue }
  // показываем средний по всем вариантам сигнала и его первый, заранее назначенный вариант, а не лучший
  const mid = e.reduce((s: number, x: any) => s + x.m, 0) / e.length, x = l.find((y: any) => y.m !== undefined)!
  a.rows[k] = { k: e.length, mid: rd(mid), plus: e.filter((y: any) => y.m > FEE).length, pass: e.filter((y: any) => y.ph < 0.05).length, base: { p: x.p, hold: x.hold, n: x.n, hit: rd(x.hit, 4), hc: x.hc.map((z: number) => rd(z, 4)), m: rd(x.m), lo: rd(x.lo), hi: rd(x.hi), ph: rd(x.ph, 4) } } }
writeFileSync(OUT + 'signals.json', JSON.stringify(out)); console.log('вариантов', out.tested, 'плюс после комиссии', out.plus, 'p<0,05 без поправки', out.raw, 'с поправкой', out.pass)

/* ───────── Советы инвесторов: дневные данные, правила записаны до прогона ───────── */
const CRISES = [['2008', '2007-10-09', '2009-03-09'], ['2020', '2020-02-19', '2020-03-23'], ['2022', '2022-01-03', '2022-10-12']], adv: any = { made: out.made, assets: {} }, day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
for (const a of ASSETS) {
  const crypto = a.group === 'crypto', f = `research/data/${a.id}.${crypto ? '5m' : '1d'}.bin`; if (!existsSync(f)) { adv.assets[a.id] = { skip: 'нет истории цен' }; continue }
  let b = load(f); if (crypto) { const i: number[] = []; for (let k = 0; k < b.n; k++) if (k === b.n - 1 || Math.floor(b.t[k + 1] / 86400) > Math.floor(b.t[k] / 86400)) i.push(k); b = { ...b, t: Float64Array.from(i, (k) => Math.floor(b.t[k] / 86400) * 86400), c: Float64Array.from(i, (k) => b.c[k]), n: i.length } }
  if (b.n < 600) { adv.assets[a.id] = { skip: `мало истории: ${b.n} дней` }; continue }
  const c = b.c, n = b.n, yr = (b.t[n - 1] - b.t[0]) / 31557600, D = crypto ? 365 : 252, r = Float64Array.from({ length: n }, (_, i) => (i ? c[i] / c[i - 1] - 1 : 0))
  const peak = new Float64Array(n); for (let i = 0, m = 0; i < n; i++) { m = Math.max(m, c[i]); peak[i] = c[i] / m - 1 }
  // позиция на день i решается по закрытию i−1; смена позиции стоит 0,05 %
  const run = (pos: (i: number) => number) => { let e = 1, m = 1, dd = 0, was = 0, k = 0, inn = 0; const eq = new Float64Array(n); eq[0] = 1; for (let i = 1; i < n; i++) { const p = pos(i - 1); if (p !== was) { e *= 1 - 0.0005 * Math.abs(p - was); k++; was = p } e *= 1 + p * r[i]; inn += p; m = Math.max(m, e); dd = Math.min(dd, e / m - 1); eq[i] = e } return { total: e - 1, cagr: e ** (1 / yr) - 1, dd, trades: k, time: inn / (n - 1), eq } }
  const hold = run(() => 1)
  // 1. «Покупай, когда другие боятся»: держим деньги, покупаем при просадке 20 % от максимума, продаём на новом максимуме
  let inF = false; const fear = run((i) => { if (peak[i] <= -0.2) inF = true; else if (peak[i] >= 0) inF = false; return inF ? 1 : 0 })
  const fwd = (d: number, sel: (i: number) => boolean) => { const x: number[] = []; for (let i = D; i + d < n; i++) if (sel(i)) x.push(c[i + d] / c[i] - 1); return x }, yAll = fwd(D, () => true), yFear = fwd(D, (i) => peak[i] <= -0.2), m1 = (x: number[]) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : null)
  // 2. «Время в рынке важнее выбора момента»: без лучших дней и докупка раз в месяц против покупки ровно на месячном минимуме
  const best = [...r.keys()].sort((x, y) => r[y] - r[x]), miss = (k: number) => { const s = new Set(best.slice(0, k)); let e = 1; for (let i = 1; i < n; i++) if (!s.has(i)) e *= 1 + r[i]; return e ** (1 / yr) - 1 }
  let shF = 0, shB = 0, mo = 0; for (let i = 0, s = 0; i < n; i++) if (i === n - 1 || day(b.t[i + 1]).slice(0, 7) !== day(b.t[i]).slice(0, 7)) { let lo = Infinity; for (let k = s; k <= i; k++) lo = Math.min(lo, c[k]); shF += 1 / c[s]; shB += 1 / lo; mo++; s = i + 1 }
  // 3. «Режь убытки, дай прибыли расти»: выход при −10 % от максимума с покупки, возврат через 20 дней
  let on = true, top = c[0], out3 = -1; const cutl = run((i) => { if (on) { top = Math.max(top, c[i]); if (c[i] <= top * 0.9) { on = false; out3 = i } } else if (i - out3 >= 20) { on = true; top = c[i] } return on ? 1 : 0 })
  const pack = (x: ReturnType<typeof run>) => ({ cagr: rd(x.cagr, 4), dd: rd(x.dd, 4), trades: x.trades, time: rd(x.time, 3), total: rd(x.total, 3) })
  const cr = CRISES.map(([y, s, e]) => { const i = b.t.findIndex((t) => day(t) >= s), j = b.t.findLastIndex((t) => day(t) <= e); if (day(b.t[0]) > s || i < 1) return { y, skip: 'актива ещё не было' }; const g = (x: Float64Array) => rd(x[j] / x[i] - 1, 4); return { y, s, e, hold: g(hold.eq), fear: g(fear.eq), cut: g(cutl.eq) } })
  const K = 260, idx = Array.from({ length: K }, (_, k) => Math.round((k * (n - 1)) / (K - 1)))
  adv.assets[a.id] = { from: day(b.t[0]), to: day(b.t[n - 1]), hold: pack(hold), fear: { ...pack(fear), yFear: rd(m1(yFear)!, 4), yAll: rd(m1(yAll)!, 4), nFear: yFear.length, now: rd(peak[n - 1], 4) }, time: { m10: rd(miss(10), 4), m30: rd(miss(30), 4), first: rd(shF * c[n - 1] / mo, 3), best: rd(shB * c[n - 1] / mo, 3), months: mo }, cut: pack(cutl), crises: cr, t: idx.map((i) => day(b.t[i])), eq: [hold, fear, cutl].map((x) => idx.map((i) => +x.eq[i].toPrecision(4))) }
}
writeFileSync(OUT + 'advice.json', JSON.stringify(adv)); const s = adv.assets.spy; console.log('spy', JSON.stringify({ hold: s.hold, fear: s.fear, time: s.time, cut: s.cut, crises: s.crises }))
