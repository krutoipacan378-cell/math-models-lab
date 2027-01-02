import { readdirSync, readFileSync } from 'node:fs'
// Проверка математики прогноза.  Запуск: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitGarch, logReturns, race, simulate, summarize, touch, cells, raster, terminal } from '../src/quant/engine.ts'
import { blockCi, money, ncdf, holm } from '../src/quant/score.ts'
import { corr, onDates, riskRow } from '../src/pages/riskcalc.ts'
import { benford, chi2Sf, digit, fake, law } from '../src/models/stats/benfordCalc.ts'
import { acf, ahead, gain, halfLife, params, path } from '../src/models/finance/garchCalc.ts'
import { LESSONS } from '../src/models/path.ts'
import { makeRng } from '../src/lib/rng.ts'
import { gaps, parse } from '../src/quant/journal.ts'
import { fix, look, stretch, type Net } from '../src/quant/corrector.ts'
import { clean, numbers } from '../src/ai/guard.ts'
const g0 = makeRng(1), noise = (n: number, s: number) => Float64Array.from({ length: n }, () => s * g0.normal())

test('случайное блуждание совпадает с точной формулой', () => {
  const r = noise(96, 0.001), p = simulate({ model: 'rw', r, H: 24, N: 40000, seed: 3, volWin: 12 }), s = summarize(p, 24)
  let v = 0; for (let i = 84; i < 96; i++) v += r[i] ** 2 / 12
  const sd = Math.sqrt(v * 24)
  assert.ok(Math.abs(s.pUp - 0.5) < 0.01); assert.ok(Math.abs(s.q[6] / (1.95996 * sd) - 1) < 0.03); assert.ok(Math.abs(s.q[4] / (0.67449 * sd) - 1) < 0.03)
  // касание уровня: принцип отражения даёт верхнюю границу, дискретный шаг её недобирает
  const exact = 2 * (1 - ncdf(1)), got = touch(p, 24, sd) / 40000
  assert.ok(got < exact && got > exact * 0.75, `${got} ${exact}`)
  // с поправкой на касания внутри шага ответ совпадает с непрерывной формулой
  const br = touch(p, 24, sd, new Array(24).fill(Math.sqrt(v))) / 40000
  assert.ok(Math.abs(br - exact) < 0.01, `${br} ${exact}`)
})
test('вероятности складываются в 1', () => {
  const r = noise(1000, 0.002), g = fitGarch(r)
  for (const model of ['rw', 'garch', 'boot'] as const) {
    const p = simulate({ model, r, H: 24, N: 4000, seed: 2, volWin: 12, garch: g }), x = race(p, 24, 1, 0.005, 0.008, 0.001), s = summarize(p, 24)
    assert.ok(Math.abs(x.stop + x.take + x.none - 1) < 1e-9); assert.ok(s.up + terminal(p, 24).filter((v) => v <= 0).length === 4000)
    const c = cells(p, 24, 24, 20, -1, 1); for (let k = 0; k < 24; k++) { let q = 0; for (let y = 0; y < 20; y++) q += c[y * 24 + k]; assert.ok(Math.abs(q - 1) < 1e-4) }
    const d = raster(p, 24, 50, 40, -1, 1); let q = 0; for (let y = 0; y < 40; y++) q += d[y * 50 + 49]; assert.ok(Math.abs(q - 4000) < 1)
  }
})
test('GARCH восстанавливает заданные параметры', () => {
  const g = { mu: 0, omega: 1e-6 * 0.05, alpha: 0.1, beta: 0.85, nu: 6, n: 0 }, r = new Float64Array(20000), p = simulate({ model: 'garch', r: new Float64Array(10).fill(0.001), H: 20000, N: 1, seed: 9, volWin: 12, garch: g })
  for (let i = 0; i < 20000; i++) r[i] = p[i] - (i ? p[i - 1] : 0)
  const f = fitGarch(r)
  assert.ok(Math.abs(f.alpha - 0.1) < 0.025 && Math.abs(f.beta - 0.85) < 0.04 && Math.abs(f.nu - 6) < 1.2, JSON.stringify(f))
})
test('на чистом шуме преимущества нет', () => {
  const r = noise(4000, 0.01), side = Array.from(r, (_, i) => (i && r[i - 1] > 0 ? 1 : -1)), m = Array.from(r, (x, i) => side[i] * x)
  const c = blockCi(m); assert.ok(c.lo < 0 && c.hi > 0, JSON.stringify(c)); assert.ok(money(side, r, 0.001).sum < money(side, r, 0).sum)
})
test('один seed даёт один результат', () => { const r = noise(200, 0.01), a = { model: 'boot' as const, r, H: 5, N: 100, seed: 4, volWin: 20 }; assert.deepEqual(simulate(a), simulate(a)) })
test('поправка Холма не уменьшает p', () => { const p = [0.01, 0.04, 0.03]; holm(p).forEach((v, i) => assert.ok(v >= p[i])); assert.equal(holm(p)[0], 0.03) })
test('лог-доходности', () => assert.ok(Math.abs(logReturns([100, 110])[0] - Math.log(1.1)) < 1e-12))
test('журнал: пропущенные сроки видны, опоздание до получаса не пропуск', () => {
  const f = (t0: number) => JSON.stringify({ k: 'f', id: 'btc-24-' + t0 + '-garch-1', a: 'btc', H: 24, m: 'garch-1', at: '', t0, s0: 1, p: 0.5, q: [], src: 'Binance' })
  const b = parse([f(0), f(7500), f(7500 + 4 * 7200), JSON.stringify({ k: 'x', a: 'btc', H: 24, at: '', why: 'нет ответа' })].join('\n'))
  assert.deepEqual(gaps(b, 'btc', 24, 300), { miss: 3, last: 36300, errors: 1 })
})
test('карта связей: корреляция, бета и пропуски дат', () => {
  const t = Array.from({ length: 101 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)), g = makeRng(3), x = noise(100, 0.01), c = [100], c2 = [50]
  for (let i = 0; i < 100; i++) { c.push(c[i] * (1 + x[i])); c2.push(c2[i] * (1 + 2 * x[i] + 0 * g())) }
  const a = { t, c }, b = { t, c: c2 }, ra = onDates(a, t), rb = onDates(b, t), k = corr(rb, ra)!
  assert.ok(Math.abs(k.r - 1) < 1e-9 && Math.abs(k.beta - 2) < 1e-9)
  const cut = onDates({ t: t.filter((_, i) => i !== 50), c: c.filter((_, i) => i !== 50) }, t); assert.equal(cut.filter((v) => v !== v).length, 2)
  assert.equal(corr(ra.slice(0, 40), rb.slice(0, 40)), null)
  const r = riskRow('a', a, t, ra)!; assert.ok(r.dd <= 0 && r.va < 0 && r.worst <= r.va && Math.abs(r.beta! - 1) < 1e-9)
})
test('Бенфорд: закон, цифры, χ² и подмешанная выдумка', () => {
  for (const k of [1, 2] as const) assert.ok(Math.abs(law(k).reduce((a, b) => a + b, 0) - 1) < 1e-12)
  assert.deepEqual([digit(4720, 1), digit(4720, 2), digit(0.0391, 1), digit(0.0391, 2), digit(1e9, 1), digit(9999999, 1)], [4, 7, 3, 9, 1, 9])
  assert.ok(Math.abs(chi2Sf(15.507, 8) - 0.05) < 1e-4 && Math.abs(chi2Sf(16.919, 9) - 0.05) < 1e-4 && Math.abs(chi2Sf(2, 8) - 0.98101) < 1e-4)
  const g = makeRng(5), x = Array.from({ length: 20000 }, () => 10 ** (6 * g())), a = benford(x, 1)!, b = benford(fake(x, 1), 1)!
  assert.ok(a.p > 0.001 && a.grade === 0, `χ² ${a.chi2}`); assert.ok(b.grade === 3 && b.p < 1e-6)
})
test('GARCH: срочная структура, память и правдоподобие', () => {
  const g = makeRng(9), q = { mu: 0, omega: 2e-6, alpha: 0.1, beta: 0.88, nu: 6, n: 0 }, r = new Float64Array(6000); let v = 1e-4
  for (let i = 0; i < r.length; i++) { const t = Math.sqrt(6 * ((g() || 1e-12) ** (-2 / 6) - 1)) * Math.cos(2 * Math.PI * g()); r[i] = Math.sqrt(v) * t * Math.sqrt(4 / 6); v = q.omega + q.alpha * r[i] ** 2 + q.beta * v }
  const f = params(r), p = path(r, f); assert.ok(Math.abs(f.alpha - 0.1) < 0.04 && Math.abs(f.beta - 0.88) < 0.05, `${f.alpha} ${f.beta}`)
  assert.ok(Math.abs(ahead(f, p, 1) - p.next) < 1e-15 && Math.abs(ahead(f, p, 5000) / p.long - 1) < 1e-6)
  const h = halfLife(f); assert.ok(Math.abs((ahead(f, p, 1 + h) - p.long) / (p.next - p.long) - 0.5) < 1e-9)
  assert.ok(gain(r, f) > 50); const a = acf(r.map(Math.abs), 10), b = acf(p.z.map(Math.abs), 10); assert.ok(a[0] > 0.08 && Math.abs(b[0]) < 0.05, `${a[0]} ${b[0]}`)
  assert.ok(gain(r, params(r, { alpha: 0, beta: 0, nu: 6 })) < 0.5) // без памяти модель не может обойти постоянную волатильность
})
test('путь «С нуля до кванта»: каждая видимая модель стоит ровно один раз', () => {
  const files = readdirSync('src/models', { recursive: true }).map(String).filter((f) => f.endsWith('.model.tsx')), ids = files.map((f) => readFileSync('src/models/' + f, 'utf8').match(/^ {2}id: '([^']+)'/m)![1])
  const hidden = new Set([...readFileSync('src/models/registry.ts', 'utf8').match(/HIDDEN = new Set\(\[(.*?)\]/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]))
  assert.deepEqual(LESSONS.filter((l) => !l.href).map((l) => l.id).sort(), ids.filter((i) => !hidden.has(i)).sort())
})

/* ───────── ИИ-корректор и помощник ───────── */
test('корректор: поправка растягивает разброс вокруг дрейфа и не трогает середину', () => {
  const g = { mu: 0.001, omega: 1e-6, alpha: 0.05, beta: 0.9, nu: 6, n: 1000 }, p = simulate({ model: 'garch', r: noise(800, 0.005), H: 5, N: 4000, seed: 3, volWin: 20, garch: g }), a = summarize(p, 5), b = summarize(stretch(p.slice(), 5, 1.3, g.mu), 5)
  assert.ok(Math.abs((b.q[5] - b.q[1]) / (a.q[5] - a.q[1]) - 1.3) < 1e-3); assert.ok(Math.abs(b.q[3] - 0.005 - 1.3 * (a.q[3] - 0.005)) < 1e-6)
})
test('корректор: на обученных сетях поправка конечна, без истории не вмешивается, будущее не видно', () => {
  const ai = JSON.parse(readFileSync('public/data/quant/ai.json', 'utf8')) as { nets: Record<string, Net[]> }, r = noise(1000, 0.002), g = fitGarch(r), t = Date.UTC(2026, 5, 3, 14)
  for (const [H, kind, group] of [[24, 'crypto', 'crypto'], [1, 'daily', 'stock'], [5, 'daily', 'index'], [20, 'daily', 'commodity']] as const) {
    const x = fix(ai.nets[H], r, t, g, H, kind, group); assert.equal(look(r, t, g, H, kind, group)!.x.length, ai.nets[H][0].d); assert.ok(x.seen && x.k > Math.exp(-1) && x.k < Math.E && x.miss.length > 10 && x.parts.every((p) => Number.isFinite(p.d)))
    assert.deepEqual(look(r.slice(200), t, g, H, kind, group), look(r, t, g, H, kind, group)) // нужны только последние 700 шагов
  }
  assert.deepEqual(fix(ai.nets[24], r.slice(0, 300), t, g, 24, 'crypto', 'crypto'), { k: 1, seen: false, parts: [], miss: [] })
})
test('помощник: чужие числа и советы убираются, факты остаются', () => {
  const f = 'Биткоин 47 212 $, −4,53 % за сутки. Интервал от 46 930 до 47 480 $.'
  assert.equal(clean('Биткоин стоит 47 212 $ и упал на 4,53 %. К вечеру будет 52 000 $.', f, true).text, 'Биткоин стоит 47 212 $ и упал на 4,53 %.')
  assert.equal(clean('Цена около 47 200 $. Стоит купить прямо сейчас.', f, true).text, 'Цена около 47 200 $.')
  assert.equal(clean('Он потерял четверть стоимости. Это много.', f, true).text, 'Это много.')
  assert.equal(clean('Я не советую покупать или продавать, решать тебе.', f, true).cut, 0)
  assert.deepEqual(numbers('S&P 500 вырос на 1,5 % до 7 234,10'), [1.5, 7234.1])
})
